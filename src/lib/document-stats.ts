import { BoundedLruCache } from './bounded-collections';
import type { TextChange } from './text-change';

const TAB_CACHE_CAPACITY = 64;

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function splitsSurrogatePair(text: string, offset: number): boolean {
  return (
    offset > 0
    && offset < text.length
    && isHighSurrogate(text.charCodeAt(offset - 1))
    && isLowSurrogate(text.charCodeAt(offset))
  );
}

/**
 * Counts inline characters in a string slice, excluding `\r` and `\n`
 * and treating valid UTF-16 surrogate pairs as single characters.
 */
export function countDocumentCharacters(
  text: string,
  start = 0,
  end = text.length
): number {
  const safeStart = Math.max(0, Math.min(start, text.length));
  const safeEnd = Math.max(safeStart, Math.min(end, text.length));
  let count = 0;

  for (let index = safeStart; index < safeEnd; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 10 || code === 13) continue;
    count += 1;
    if (
      isHighSurrogate(code)
      && index + 1 < safeEnd
      && isLowSurrogate(text.charCodeAt(index + 1))
    ) {
      index += 1;
    }
  }

  return count;
}

/**
 * Maintains per-tab character counts with O(|beforeText| + |afterText|)
 * incremental updates on localized edits and O(1) cache hits on tab switches.
 */
export class DocumentCharacterCountCache {
  private activeTabId: string | null = null;
  private activeContent: string | null = null;
  private activeCount = 0;
  private readonly tabCache = new BoundedLruCache<string, { content: string; count: number }>(
    TAB_CACHE_CAPACITY
  );
  inspectedCharacters = 0;

  private setActive(tabId: string, content: string, count: number) {
    this.activeTabId = tabId;
    this.activeContent = content;
    this.activeCount = count;
    this.tabCache.set(tabId, { content, count });
  }

  private getCachedCount(tabId: string, content: string): number | null {
    if (this.activeTabId === tabId && this.activeContent === content) {
      return this.activeCount;
    }
    const cached = this.tabCache.get(tabId);
    if (cached && cached.content === content) {
      return cached.count;
    }
    return null;
  }

  get(tabId: string, content: string): number {
    if (this.activeTabId === tabId && this.activeContent === content) {
      this.inspectedCharacters = 0;
      return this.activeCount;
    }

    const cached = this.tabCache.get(tabId);
    if (cached && cached.content === content) {
      this.activeTabId = tabId;
      this.activeContent = content;
      this.activeCount = cached.count;
      this.inspectedCharacters = 0;
      return cached.count;
    }

    const count = countDocumentCharacters(content);
    this.setActive(tabId, content, count);
    this.inspectedCharacters = content.length;
    return count;
  }

  applyChange(
    tabId: string,
    previousContent: string,
    nextContent: string,
    change: TextChange | null
  ): number {
    if (previousContent === nextContent) {
      return this.get(tabId, nextContent);
    }

    const previousCount = this.getCachedCount(tabId, previousContent);
    if (previousCount !== null && change !== null) {
      const rangeStart = change.rangeStart;
      const beforeEnd = rangeStart + change.beforeText.length;
      const afterEnd = rangeStart + change.afterText.length;
      const expectedNextLength =
        previousContent.length - change.beforeText.length + change.afterText.length;

      if (
        rangeStart >= 0
        && beforeEnd <= previousContent.length
        && nextContent.length === expectedNextLength
        && change.beforeText.length + change.afterText.length < nextContent.length
        && previousContent.startsWith(change.beforeText, rangeStart)
        && nextContent.startsWith(change.afterText, rangeStart)
      ) {
        const leftStart =
          rangeStart > 0 && isHighSurrogate(previousContent.charCodeAt(rangeStart - 1))
            ? rangeStart - 1
            : rangeStart;
        const rightPad =
          beforeEnd < previousContent.length
          && isLowSurrogate(previousContent.charCodeAt(beforeEnd))
            ? 1
            : 0;
        const beforeSpanEnd = beforeEnd + rightPad;
        const afterSpanEnd = afterEnd + rightPad;
        const removedCount = countDocumentCharacters(previousContent, leftStart, beforeSpanEnd);
        const addedCount = countDocumentCharacters(nextContent, leftStart, afterSpanEnd);
        const nextCount = previousCount - removedCount + addedCount;

        this.setActive(tabId, nextContent, nextCount);
        this.inspectedCharacters =
          (beforeSpanEnd - leftStart) + (afterSpanEnd - leftStart);
        return nextCount;
      }
    }

    const count = countDocumentCharacters(nextContent);
    this.setActive(tabId, nextContent, count);
    this.inspectedCharacters = nextContent.length;
    return count;
  }

  deleteTab(tabId: string): void {
    this.tabCache.delete(tabId);
    if (this.activeTabId === tabId) {
      this.activeTabId = null;
      this.activeContent = null;
      this.activeCount = 0;
    }
  }

  clear(): void {
    this.tabCache.clear();
    this.activeTabId = null;
    this.activeContent = null;
    this.activeCount = 0;
    this.inspectedCharacters = 0;
  }
}

/**
 * Caches the active single-range selection character count and chooses the
 * cheapest exact strategy across O(1) full-selection, O(|Δstart| + |Δend|)
 * endpoint adjustments, O(complement) subtraction, and direct slice counting.
 */
export class DocumentSelectionCharacterCountCache {
  private content: string | null = null;
  private start = 0;
  private end = 0;
  private count = 0;
  inspectedCharacters = 0;

  getSingleRange(
    content: string,
    rawStart: number,
    rawEnd: number,
    totalCount: number
  ): number {
    const start = Math.max(0, Math.min(rawStart, rawEnd, content.length));
    const end = Math.max(start, Math.min(Math.max(rawStart, rawEnd), content.length));

    if (start === end) {
      this.clear();
      return 0;
    }

    if (start === 0 && end === content.length) {
      this.content = content;
      this.start = start;
      this.end = end;
      this.count = totalCount;
      this.inspectedCharacters = 0;
      return totalCount;
    }

    if (this.content === content && this.start === start && this.end === end) {
      this.inspectedCharacters = 0;
      return this.count;
    }

    const directCost = end - start;
    const newBoundarySafe =
      !splitsSurrogatePair(content, start) && !splitsSurrogatePair(content, end);
    const incrementalCost =
      this.content === content
      && newBoundarySafe
      && !splitsSurrogatePair(content, this.start)
      && !splitsSurrogatePair(content, this.end)
        ? Math.abs(start - this.start) + Math.abs(end - this.end)
        : Number.POSITIVE_INFINITY;
    const complementCost = newBoundarySafe
      ? start + (content.length - end)
      : Number.POSITIVE_INFINITY;

    let nextCount: number;
    let inspected: number;

    if (incrementalCost < directCost && incrementalCost <= complementCost) {
      nextCount = this.count;
      if (start > this.start) {
        nextCount -= countDocumentCharacters(content, this.start, start);
      } else if (start < this.start) {
        nextCount += countDocumentCharacters(content, start, this.start);
      }
      if (end > this.end) {
        nextCount += countDocumentCharacters(content, this.end, end);
      } else if (end < this.end) {
        nextCount -= countDocumentCharacters(content, end, this.end);
      }
      inspected = incrementalCost;
    } else if (complementCost < directCost) {
      const prefixCount = start > 0 ? countDocumentCharacters(content, 0, start) : 0;
      const suffixCount =
        end < content.length ? countDocumentCharacters(content, end, content.length) : 0;
      nextCount = totalCount - prefixCount - suffixCount;
      inspected = complementCost;
    } else {
      nextCount = countDocumentCharacters(content, start, end);
      inspected = directCost;
    }

    this.content = content;
    this.start = start;
    this.end = end;
    this.count = nextCount;
    this.inspectedCharacters = inspected;
    return nextCount;
  }

  clear(): void {
    this.content = null;
    this.start = 0;
    this.end = 0;
    this.count = 0;
    this.inspectedCharacters = 0;
  }
}

/**
 * Counts selected inline characters across normalized multi-caret ranges.
 */
export function countMultiCaretSelectedCharacters(
  content: string,
  ranges: readonly { anchor: number; head: number }[],
  totalCount: number
): { hasSelection: boolean; count: number; inspectedCharacters: number } {
  let hasSelection = false;
  let count = 0;
  let inspectedCharacters = 0;

  for (const range of ranges) {
    const start = Math.max(0, Math.min(range.anchor, range.head, content.length));
    const end = Math.max(start, Math.min(Math.max(range.anchor, range.head), content.length));
    if (start === end) continue;

    hasSelection = true;
    if (start === 0 && end === content.length) {
      return { hasSelection: true, count: totalCount, inspectedCharacters: 0 };
    }
    count += countDocumentCharacters(content, start, end);
    inspectedCharacters += end - start;
  }

  return { hasSelection, count, inspectedCharacters };
}
