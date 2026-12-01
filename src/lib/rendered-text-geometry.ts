export interface RenderedTextBoundary {
  node: Text;
  offset: number;
}

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  height: number;
}

export interface RenderedTextBoundaryIndex {
  getBoundary(offset: number, preferNextTextNode?: boolean): RenderedTextBoundary | null;
}

interface TextNodeEntry {
  node: Text;
  start: number;
  end: number;
}

function clampOffset(offset: number, maximum: number): number {
  return Math.max(0, Math.min(offset, maximum));
}

export function getNativeCaretTextOffsetAtPoint(
  root: HTMLElement,
  maximum: number,
  clientX: number,
  clientY: number,
  inputOverlay?: HTMLElement | null
): number | null {
  const documentWithCaret = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };

  // 입력창이 렌더 텍스트를 가려도 브라우저의 실제 글리프 배치를 조회한다.
  const previousRootPointerEvents = root.style.pointerEvents;
  const previousOverlayPointerEvents = inputOverlay?.style.pointerEvents;
  let caretPosition: { offsetNode: Node; offset: number } | null | undefined;
  let caretRange: Range | null | undefined;
  try {
    root.style.pointerEvents = 'auto';
    if (inputOverlay) inputOverlay.style.pointerEvents = 'none';
    caretPosition = documentWithCaret.caretPositionFromPoint?.(clientX, clientY);
    caretRange = caretPosition ? null : documentWithCaret.caretRangeFromPoint?.(clientX, clientY);
  } finally {
    root.style.pointerEvents = previousRootPointerEvents;
    if (inputOverlay) inputOverlay.style.pointerEvents = previousOverlayPointerEvents ?? '';
  }
  const node = caretPosition?.offsetNode ?? caretRange?.startContainer;
  const offset = caretPosition?.offset ?? caretRange?.startOffset;
  if (!node || offset === undefined || (node !== root && !root.contains(node))) return null;

  try {
    const prefix = document.createRange();
    prefix.selectNodeContents(root);
    prefix.setEnd(node, offset);
    return clampOffset(prefix.toString().length, maximum);
  } catch {
    return null;
  }
}

export function createRenderedTextBoundaryIndex(
  root: HTMLElement,
  maximum: number,
  skipHiddenSyntax = false
): RenderedTextBoundaryIndex {
  const entries: TextNodeEntry[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let consumed = 0;
  let node = walker.nextNode() as Text | null;

  while (node && consumed < maximum) {
    const length = Math.min(node.data.length, maximum - consumed);
    if (length > 0) {
      const hidden = skipHiddenSyntax && Boolean(node.parentElement?.closest('.hl-syntax-hidden'));
      if (!hidden) {
        entries.push({ node, start: consumed, end: consumed + length });
      }
      consumed += length;
    }
    node = walker.nextNode() as Text | null;
  }

  return {
    getBoundary(offset: number, preferNextTextNode = false): RenderedTextBoundary | null {
      if (entries.length === 0) return null;
      const target = clampOffset(offset, Math.min(maximum, consumed));
      let low = 0;
      let high = entries.length;

      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if ((entries[middle]?.end ?? 0) <= target) low = middle + 1;
        else high = middle;
      }

      const next = entries[low] ?? null;
      if (next && target > next.start) {
        return {
          node: next.node,
          offset: clampOffset(target - next.start, next.node.data.length)
        };
      }

      const previous = entries[low - 1] ?? null;
      if (next && next.start === target && (preferNextTextNode || !previous || previous.end < target)) {
        return { node: next.node, offset: 0 };
      }
      if (previous && previous.end === target) {
        return { node: previous.node, offset: previous.node.data.length };
      }
      if (preferNextTextNode && next) {
        return { node: next.node, offset: 0 };
      }
      if (previous) {
        return { node: previous.node, offset: previous.node.data.length };
      }
      if (next) {
        return { node: next.node, offset: 0 };
      }
      return null;
    }
  };
}

export function findClosestRenderedTextOffset(
  maximum: number,
  clientX: number,
  clientY: number,
  verticalWeight: number,
  getRect: (offset: number) => RectLike | null
): number {
  if (maximum <= 0) return 0;

  let low = 0;
  let high = maximum;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const rect = getRect(middle);
    if (!rect) {
      high = middle;
      continue;
    }

    if (rect.bottom < clientY || (rect.top <= clientY && clientY <= rect.bottom && rect.left < clientX)) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  let bestOffset = clampOffset(low, maximum);
  let bestDistance = Number.POSITIVE_INFINITY;
  const start = Math.max(0, bestOffset - 3);
  const end = Math.min(maximum, bestOffset + 3);

  for (let offset = start; offset <= end; offset += 1) {
    const rect = getRect(offset);
    if (!rect) continue;
    const distance = Math.abs(clientY - (rect.top + rect.height / 2)) * verticalWeight
      + Math.abs(clientX - rect.left);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestOffset = offset;
    }
  }

  return bestOffset;
}
