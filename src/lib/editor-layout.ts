import {
  resolveListLine,
  type ListOwner,
  type ListMarker
} from './list-markers';
import { findLineIndexForOffset, getIndentInfo, getLineText } from './structured-rendering';
import { isTextChangeTransition, type TextChange } from './text-change';
import { getCodeFenceLengthAtLineStart, isClosingCodeFence } from './code-fence';

export interface FencedCodeBlockRange {
  openingLineIndex: number;
  openingLineStart: number;
  openingLineEnd: number;
  contentStart: number;
  fenceLength: number;
  closingBoundaryStart?: number;
  closingLineIndex?: number;
  closingLineStart?: number;
  closingLineEnd?: number;
  afterBlockStart?: number;
}

export interface RenderListLineLayout {
  marker: ListMarker;
  ownerLineIndex: number;
  prefixLength: number;
  visualIndentWidth: number;
  prefixWidth: number;
  indentGuideCount: number;
}

export interface RenderedLineHeightMeasurements {
  content: string;
  context: string;
  heights: Record<number, number>;
}

interface CachedLayoutLine {
  text: string;
  isFencedCode: boolean;
  outgoingOwner: ListOwner | null;
  outgoingGuideCount: number;
  listLayout: RenderListLineLayout | null;
  estimatedHeight: number;
  height: number;
}

class LineHeightIndex {
  private heights: number[] = [];
  private tree: number[] = [0];

  reset(heights: number[]) {
    this.heights = [...heights];
    this.tree = new Array(heights.length + 1).fill(0);
    for (let index = 0; index < heights.length; index += 1) {
      let treeIndex = index + 1;
      while (treeIndex < this.tree.length) {
        this.tree[treeIndex] += heights[index] ?? 0;
        treeIndex += treeIndex & -treeIndex;
      }
    }
  }

  update(index: number, height: number) {
    const previous = this.heights[index];
    if (previous === undefined || Math.abs(previous - height) <= 0.001) return;
    this.heights[index] = height;
    const delta = height - previous;
    let treeIndex = index + 1;
    while (treeIndex < this.tree.length) {
      this.tree[treeIndex] += delta;
      treeIndex += treeIndex & -treeIndex;
    }
  }

  getHeight(index: number, fallback: number): number {
    return this.heights[index] ?? fallback;
  }

  getTop(index: number): number {
    let total = 0;
    let treeIndex = Math.max(0, Math.min(index, this.heights.length));
    while (treeIndex > 0) {
      total += this.tree[treeIndex] ?? 0;
      treeIndex -= treeIndex & -treeIndex;
    }
    return total;
  }

  getTotal(): number {
    return this.getTop(this.heights.length);
  }

  findLine(offset: number): number {
    if (this.heights.length === 0) return 0;
    const target = Math.max(0, offset);
    let index = 0;
    let accumulated = 0;
    let bit = 1;
    while ((bit << 1) < this.tree.length) bit <<= 1;

    while (bit > 0) {
      const nextIndex = index + bit;
      const nextValue = accumulated + (this.tree[nextIndex] ?? 0);
      if (nextIndex < this.tree.length && nextValue <= target) {
        index = nextIndex;
        accumulated = nextValue;
      }
      bit >>= 1;
    }

    return Math.max(0, Math.min(index, this.heights.length - 1));
  }
}

export interface EditorLineLayoutCache {
  content: string | null;
  context: string;
  lineStartOffsets: number[];
  lines: CachedLayoutLine[];
  listLayouts: Array<RenderListLineLayout | null>;
  wrapped: boolean;
  heights: LineHeightIndex;
  visitedLineCount: number;
}

export interface FencedCodeBlockCache {
  content: string | null;
  lineStartOffsets: number[];
  ranges: FencedCodeBlockRange[];
  visitedLineCount: number;
}

export interface EditorLineLayout {
  lineCount: number;
  totalHeight: number;
  uniformLineHeight: number | null;
  listLayouts: Array<RenderListLineLayout | null>;
  visitedLineCount: number;
  getListOwner(lineIndex: number): ListOwner | null;
  getLineTop(lineIndex: number): number;
  getLineHeight(lineIndex: number): number;
  findLineIndex(offset: number): number;
}

interface EditorLineLayoutOptions {
  content: string;
  lineStartOffsets: number[];
  contentWidth: number;
  tabSize: number;
  fencedCodeRanges: FencedCodeBlockRange[];
  wrapEnabled: boolean;
  measurements: RenderedLineHeightMeasurements;
  measurementContext: string;
  measuredLineHeight: number;
  fencedCodeHorizontalPadding: number;
  measureTextEndWidth: (text: string, startWidth?: number) => number;
  measureTextWidth: (text: string) => number;
  getListContinuationIndent: (marker: ListMarker) => string;
  change?: TextChange | null;
  /** 복합 표시 블록의 첫 줄 높이와 그 블록에 흡수된 줄의 0 높이. */
  lineHeightOverrides?: ReadonlyMap<number, number>;
}

export function createEditorLineLayoutCache(): EditorLineLayoutCache {
  return {
    content: null,
    context: '',
    lineStartOffsets: [0],
    lines: [],
    listLayouts: [],
    wrapped: false,
    heights: new LineHeightIndex(),
    visitedLineCount: 0
  };
}

export function createFencedCodeBlockCache(): FencedCodeBlockCache {
  return {
    content: null,
    lineStartOffsets: [0],
    ranges: [],
    visitedLineCount: 0
  };
}

function sameListOwner(left: ListOwner | null, right: ListOwner | null): boolean {
  while (left !== right) {
    if (!left || !right || left.lineIndex !== right.lineIndex ||
      left.marker.indent !== right.marker.indent || left.marker.marker !== right.marker.marker) return false;
    left = left.parent;
    right = right.parent;
  }
  return true;
}

function countWrappedVisualLines(
  lineText: string,
  contentWidth: number,
  measureTextEndWidth: (text: string, startWidth?: number) => number
): number {
  if (contentWidth <= 0 || lineText.length === 0) return 1;

  const segments = lineText.match(/\S+\s*|\s+/g) || [lineText];
  let visualLineCount = 1;
  let currentWidth = 0;

  const appendPiece = (piece: string) => {
    const nextWidth = measureTextEndWidth(piece, currentWidth);
    if (currentWidth > 0 && nextWidth > contentWidth) {
      visualLineCount += 1;
      currentWidth = measureTextEndWidth(piece, 0);
    } else {
      currentWidth = nextWidth;
    }
  };

  for (const segment of segments) {
    const segmentWidth = measureTextEndWidth(segment, 0);
    if (segmentWidth <= contentWidth) {
      appendPiece(segment);
      continue;
    }

    for (const char of segment) {
      appendPiece(char);
      if (currentWidth > contentWidth) {
        visualLineCount += 1;
        currentWidth = 0;
      }
    }
  }

  return visualLineCount;
}

function createFencedLineLookup(
  ranges: FencedCodeBlockRange[],
  startOffset: number
): (lineStart: number) => boolean {
  let low = 0;
  let high = ranges.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const range = ranges[middle];
    const end = range.closingLineStart ?? Number.POSITIVE_INFINITY;
    if (end < startOffset) low = middle + 1;
    else high = middle;
  }

  let rangeIndex = low;
  return (lineStart) => {
    let range = ranges[rangeIndex];
    while (range && lineStart > (range.closingLineStart ?? Number.POSITIVE_INFINITY)) {
      rangeIndex += 1;
      range = ranges[rangeIndex];
    }
    return !!range
      && lineStart >= range.openingLineStart
      && lineStart <= (range.closingLineStart ?? Number.POSITIVE_INFINITY);
  };
}

function getLayoutLine(
  options: EditorLineLayoutOptions,
  lineIndex: number,
  activeOwner: ListOwner | null,
  isFencedCode: boolean,
  inheritedGuideCount: number
): CachedLayoutLine {
  const lineText = getLineText(options.content, options.lineStartOffsets, lineIndex);
  // 복합 서식으로 그리는 줄도 편집할 때는 같은 원문 소속을 사용한다.
  const list = isFencedCode ? null
    : resolveListLine(lineText, lineIndex, activeOwner, options.tabSize, options.getListContinuationIndent);
  const outgoingOwner = list?.owner ?? null;
  const blockHeight = options.lineHeightOverrides?.get(lineIndex);
  if (blockHeight !== undefined) {
    const measured = options.measurements.content === options.content
      && options.measurements.context === options.measurementContext
      ? options.measurements.heights[lineIndex] : undefined;
    return {
      text: lineText, isFencedCode, outgoingOwner, outgoingGuideCount: 0, listLayout: null,
      estimatedHeight: blockHeight,
      height: blockHeight === 0 ? 0 : measured ?? blockHeight
    };
  }

  const listLayoutMarker = outgoingOwner?.marker;
  const ownerLineIndex = outgoingOwner?.lineIndex ?? lineIndex;
  const prefixLength = list?.prefixLength ?? 0;

  // 목록은 앞선 일반 줄의 안내선만 이어받으며 중첩 목록 자체의 선은 만들지 않는다.
  const outgoingGuideCount = isFencedCode
    ? 0
    : listLayoutMarker
      ? Math.min(inheritedGuideCount, getIndentInfo(listLayoutMarker.indent, options.tabSize).indentLevel)
      : getIndentInfo(lineText, options.tabSize).indentLevel;
  const listLayout = listLayoutMarker
    ? {
      marker: listLayoutMarker,
      ownerLineIndex,
      prefixLength,
      indentGuideCount: outgoingGuideCount,
      // 원문 접두부와 별개인 표시 여백이다. 연속 줄의 구조 공백에도 더하지 않는다.
      visualIndentWidth: Math.max(0, options.measureTextWidth('    ')),
      prefixWidth: Math.max(1, options.measureTextWidth(`${listLayoutMarker.indent}${listLayoutMarker.marker}`))
    }
    : null;
  const lineContentWidth = isFencedCode
    ? Math.max(1, options.contentWidth - (options.fencedCodeHorizontalPadding * 2))
    : options.contentWidth;
  const wrappedText = listLayoutMarker ? lineText.slice(prefixLength) : lineText;
  const wrappedWidth = listLayout
    ? Math.max(1, lineContentWidth - listLayout.visualIndentWidth - listLayout.prefixWidth)
    : lineContentWidth;
  const visualLineCount = countWrappedVisualLines(
    wrappedText,
    wrappedWidth,
    options.measureTextEndWidth
  );

  const estimatedHeight = Math.max(
    options.measuredLineHeight,
    visualLineCount * options.measuredLineHeight
  );
  const measuredHeight = options.measurements.content === options.content
    && options.measurements.context === options.measurementContext
      ? options.measurements.heights[lineIndex]
      : undefined;

  return {
    text: lineText,
    isFencedCode,
    outgoingOwner,
    outgoingGuideCount,
    listLayout,
    estimatedHeight,
    height: measuredHeight ?? estimatedHeight
  };
}

function layoutLinesEqual(left: CachedLayoutLine | undefined, right: CachedLayoutLine): boolean {
  return !!left
    && left.text === right.text
    && left.isFencedCode === right.isFencedCode
    && sameListOwner(left.outgoingOwner, right.outgoingOwner)
    && left.outgoingGuideCount === right.outgoingGuideCount
    && Math.abs(left.estimatedHeight - right.estimatedHeight) <= 0.001;
}

function createLayoutView(
  cache: EditorLineLayoutCache,
  lineCount: number,
  measuredLineHeight: number,
  uniformLineHeight: number | null
): EditorLineLayout {
  if (uniformLineHeight !== null) {
    return {
      lineCount,
      totalHeight: lineCount * uniformLineHeight,
      uniformLineHeight,
      listLayouts: [],
      visitedLineCount: 0,
      getListOwner: () => null,
      getLineTop: (lineIndex) => Math.max(0, lineIndex) * uniformLineHeight,
      getLineHeight: () => uniformLineHeight,
      findLineIndex: (offset) => Math.max(0, Math.min(Math.floor(Math.max(0, offset) / uniformLineHeight), lineCount - 1))
    };
  }

  return {
    lineCount,
    totalHeight: cache.heights.getTotal(),
    uniformLineHeight: null,
    listLayouts: cache.listLayouts,
    visitedLineCount: cache.visitedLineCount,
    getListOwner: (lineIndex) => cache.lines[lineIndex]?.outgoingOwner ?? null,
    getLineTop: (lineIndex) => cache.heights.getTop(lineIndex),
    getLineHeight: (lineIndex) => cache.heights.getHeight(lineIndex, measuredLineHeight),
    findLineIndex: (offset) => cache.heights.findLine(offset)
  };
}

export function getEditorLineLayout(
  cache: EditorLineLayoutCache,
  options: EditorLineLayoutOptions
): EditorLineLayout {
  const lineCount = options.lineStartOffsets.length;
  cache.visitedLineCount = 0;

  if (!options.wrapEnabled) {
    cache.content = options.content;
    cache.context = options.measurementContext;
    cache.lineStartOffsets = options.lineStartOffsets;
    cache.lines = [];
    cache.listLayouts = [];
    cache.wrapped = false;
    cache.heights.reset([]);
    return createLayoutView(cache, lineCount, options.measuredLineHeight, options.measuredLineHeight);
  }

  if (
    cache.wrapped
    && cache.content === options.content
    && cache.context === options.measurementContext
  ) {
    if (
      options.measurements.content === options.content
      && options.measurements.context === options.measurementContext
    ) {
      for (const [rawLineIndex, rawHeight] of Object.entries(options.measurements.heights)) {
        const lineIndex = Number(rawLineIndex);
        const line = cache.lines[lineIndex];
        if (!line || !Number.isFinite(rawHeight)) continue;
        const height = options.lineHeightOverrides?.get(lineIndex) === 0
          ? 0 : Math.max(options.measuredLineHeight, rawHeight);
        line.height = height;
        cache.heights.update(lineIndex, height);
      }
    }
    return createLayoutView(cache, lineCount, options.measuredLineHeight, null);
  }

  const canIncrement = cache.wrapped
    && cache.content !== null
    && cache.context === options.measurementContext
    && isTextChangeTransition(cache.content, options.content, options.change ?? null);

  if (!canIncrement || !options.change) {
    const lines: CachedLayoutLine[] = [];
    let activeOwner: ListOwner | null = null;
    let inheritedGuideCount = 0;
    const isFencedLine = createFencedLineLookup(options.fencedCodeRanges, 0);
    for (let lineIndex = 0; lineIndex < lineCount; lineIndex += 1) {
      const lineStart = options.lineStartOffsets[lineIndex] ?? 0;
      const line = getLayoutLine(options, lineIndex, activeOwner, isFencedLine(lineStart), inheritedGuideCount);
      lines.push(line);
      activeOwner = line.outgoingOwner;
      inheritedGuideCount = line.outgoingGuideCount;
      cache.visitedLineCount += 1;
    }
    cache.lines = lines;
    cache.listLayouts = lines.map((line) => line.listLayout);
    cache.heights.reset(lines.map((line) => line.height));
  } else {
    const changedLine = findLineIndexForOffset(cache.lineStartOffsets, options.change.rangeStart);
    const newChangedEndLine = findLineIndexForOffset(
      options.lineStartOffsets,
      options.change.rangeStart + options.change.afterText.length
    );
    const sameLineCount = cache.lineStartOffsets.length === lineCount;
    let activeOwner = changedLine > 0 ? cache.lines[changedLine - 1]?.outgoingOwner ?? null : null;
    let inheritedGuideCount = changedLine > 0 ? cache.lines[changedLine - 1]?.outgoingGuideCount ?? 0 : 0;
    const isFencedLine = createFencedLineLookup(
      options.fencedCodeRanges,
      options.lineStartOffsets[changedLine] ?? 0
    );

    if (sameLineCount) {
      for (let lineIndex = changedLine; lineIndex < lineCount; lineIndex += 1) {
        const previous = cache.lines[lineIndex];
        const lineStart = options.lineStartOffsets[lineIndex] ?? 0;
        const next = getLayoutLine(options, lineIndex, activeOwner, isFencedLine(lineStart), inheritedGuideCount);
        cache.visitedLineCount += 1;
        if (lineIndex > newChangedEndLine && layoutLinesEqual(previous, next)) break;
        cache.lines[lineIndex] = next;
        cache.listLayouts[lineIndex] = next.listLayout;
        cache.heights.update(lineIndex, next.height);
        activeOwner = next.outgoingOwner;
        inheritedGuideCount = next.outgoingGuideCount;
      }
    } else {
      const lines = cache.lines.slice(0, changedLine);
      for (let lineIndex = changedLine; lineIndex < lineCount; lineIndex += 1) {
        const lineStart = options.lineStartOffsets[lineIndex] ?? 0;
        const next = getLayoutLine(options, lineIndex, activeOwner, isFencedLine(lineStart), inheritedGuideCount);
        lines.push(next);
        activeOwner = next.outgoingOwner;
        inheritedGuideCount = next.outgoingGuideCount;
        cache.visitedLineCount += 1;
      }
      cache.lines = lines;
      cache.listLayouts = lines.map((line) => line.listLayout);
      cache.heights.reset(lines.map((line) => line.height));
    }
  }

  cache.content = options.content;
  cache.context = options.measurementContext;
  cache.lineStartOffsets = options.lineStartOffsets;
  cache.wrapped = true;
  return createLayoutView(cache, lineCount, options.measuredLineHeight, null);
}

export function getFencedCodeBlockRanges(
  cache: FencedCodeBlockCache,
  content: string,
  lineStartOffsets: number[],
  change?: TextChange | null
): FencedCodeBlockRange[] {
  cache.visitedLineCount = 0;
  if (cache.content === content) return cache.ranges;

  let scanStartLine = 0;
  let preservedRanges: FencedCodeBlockRange[] = [];
  if (
    cache.content !== null
    && change
    && isTextChangeTransition(cache.content, content, change)
  ) {
    scanStartLine = findLineIndexForOffset(cache.lineStartOffsets, change.rangeStart);
    const containingRange = cache.ranges.find((range) => (
      range.openingLineIndex <= scanStartLine
      && (range.closingLineIndex ?? Number.POSITIVE_INFINITY) >= scanStartLine
    ));
    if (containingRange) scanStartLine = containingRange.openingLineIndex;
    preservedRanges = cache.ranges.filter((range) => (
      range.closingLineIndex !== undefined && range.closingLineIndex < scanStartLine
    ));
  }

  const ranges = [...preservedRanges];
  let activeRange: FencedCodeBlockRange | null = null;
  for (let lineIndex = scanStartLine; lineIndex < lineStartOffsets.length; lineIndex += 1) {
    cache.visitedLineCount += 1;
    const lineStart = lineStartOffsets[lineIndex] ?? 0;
    const lineText = getLineText(content, lineStartOffsets, lineIndex);
    const lineEnd = lineStart + lineText.length;

    if (activeRange) {
      if (isClosingCodeFence(lineText, activeRange.fenceLength)) {
        activeRange.closingBoundaryStart = lineStart > 0 && content[lineStart - 1] === '\n'
          ? (lineStart > 1 && content[lineStart - 2] === '\r' ? lineStart - 2 : lineStart - 1)
          : lineStart;
        activeRange.closingLineIndex = lineIndex;
        activeRange.closingLineStart = lineStart;
        activeRange.closingLineEnd = lineEnd;
        activeRange.afterBlockStart = lineStartOffsets[lineIndex + 1] ?? lineEnd;
        activeRange = null;
      }
      continue;
    }

    const fenceLength = getCodeFenceLengthAtLineStart(lineText);
    if (!fenceLength) continue;
    activeRange = {
      openingLineIndex: lineIndex,
      openingLineStart: lineStart,
      openingLineEnd: lineEnd,
      contentStart: lineStartOffsets[lineIndex + 1] ?? lineEnd,
      fenceLength
    };
    ranges.push(activeRange);
  }

  cache.content = content;
  cache.lineStartOffsets = lineStartOffsets;
  cache.ranges = ranges;
  return ranges;
}
