import type { EditorSelection } from './editor-selection';
import type { TextChange } from './text-change';

export interface ListMarker {
  indent: string;
  label: string;
  separator: ListMarkerSeparator;
  spacing: string;
  marker: string;
}

export type ListMarkerSeparator = 'dot' | 'right-parenthesis' | 'parentheses' | 'unordered';
export type ListMarkerKind = 'upper-roman' | 'upper-alpha' | 'decimal' | 'lower-roman' | 'lower-alpha';
export type ListMarkerFamily = 'ordered' | 'unordered';

export interface ConnectedListMarkerMatch {
  marker: ListMarker;
  lineStart: number;
  lineEnd: number;
}

export interface ListEditResult {
  content: string;
  selection: EditorSelection;
}

export interface IndentRenderLinesOptions {
  indentUnit: string;
  tabSize?: number;
  isLineFencedCode?: (lineStart: number) => boolean;
}

export interface SyncOrderedListsAfterEditOptions {
  change: TextChange;
  inputType?: string;
  tabSize?: number;
  isLineFencedCode?: (lineStart: number) => boolean;
  isBeforeLineFencedCode?: (lineStart: number) => boolean;
}

interface ListMarkerStyle {
  kind: ListMarkerKind;
  separator: ListMarkerSeparator;
}

// 첫 공백만 표식의 구조 간격이다. 나머지는 사용자가 입력한 본문 공백이다.
const listMarkerAtStartRegex = /^([ \t]*)(?:\(([A-Za-z]+|\d+)\)|([A-Za-z]+|\d+)([.)]))([ \t])/;
const unorderedListMarkerAtStartRegex = /^([ \t]*)([-*+•])([ \t])/;
const unorderedListMarkerLabels = ['-', '*', '+', '•'] as const;
const romanNumeralRegex = /^(?=[mdclxvi]+$)m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/i;
const romanDigitValues: ReadonlyArray<readonly [number, string]> = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I']
];
const initialListMarkerStyles: ReadonlyArray<ListMarkerStyle> = [
  { kind: 'upper-roman', separator: 'dot' },
  { kind: 'upper-alpha', separator: 'dot' },
  { kind: 'decimal', separator: 'dot' },
  { kind: 'lower-roman', separator: 'dot' },
  { kind: 'lower-alpha', separator: 'dot' },
  { kind: 'decimal', separator: 'right-parenthesis' },
  { kind: 'lower-alpha', separator: 'right-parenthesis' },
  { kind: 'decimal', separator: 'parentheses' },
  { kind: 'lower-alpha', separator: 'parentheses' }
];
const repeatingListMarkerStyles: ReadonlyArray<ListMarkerStyle> = [
  { kind: 'decimal', separator: 'dot' },
  { kind: 'lower-alpha', separator: 'dot' },
  { kind: 'decimal', separator: 'right-parenthesis' },
  { kind: 'lower-alpha', separator: 'right-parenthesis' },
  { kind: 'decimal', separator: 'parentheses' },
  { kind: 'lower-alpha', separator: 'parentheses' }
];

export function isListMarkerLabel(label: string): boolean {
  if (/^\d+$/.test(label)) return true;
  if (/^[A-Za-z]$/.test(label)) return true;
  return romanNumeralRegex.test(label);
}

export function getListMarkerAtStart(text: string): ListMarker | null {
  const unorderedMatch = text.match(unorderedListMarkerAtStartRegex);
  if (unorderedMatch) {
    const label = unorderedMatch[2] || '';
    const spacing = unorderedMatch[3] || '';
    return {
      indent: unorderedMatch[1] || '',
      label,
      separator: 'unordered',
      spacing,
      marker: formatListMarker(label, 'unordered', spacing)
    };
  }

  const match = text.match(listMarkerAtStartRegex);
  if (!match) return null;

  const wrappedLabel = match[2] || '';
  const plainLabel = match[3] || '';
  const label = wrappedLabel || plainLabel;
  if (!isListMarkerLabel(label)) return null;

  const separator: ListMarkerSeparator = wrappedLabel
    ? 'parentheses'
    : match[4] === ')'
      ? 'right-parenthesis'
      : 'dot';
  const spacing = match[5] || '';
  return {
    indent: match[1] || '',
    label,
    separator,
    spacing,
    marker: formatListMarker(label, separator, spacing)
  };
}

export function formatListMarker(
  label: string,
  separator: ListMarkerSeparator,
  spacing = ' '
): string {
  if (separator === 'unordered') return `${label}${spacing}`;
  if (separator === 'parentheses') return `(${label})${spacing}`;
  if (separator === 'right-parenthesis') return `${label})${spacing}`;
  return `${label}.${spacing}`;
}

function getInitialLabel(kind: ListMarkerKind): string {
  if (kind === 'upper-roman') return 'I';
  if (kind === 'upper-alpha') return 'A';
  if (kind === 'lower-roman') return 'i';
  if (kind === 'lower-alpha') return 'a';
  return '1';
}

function getListMarkerStyleForIndentLevel(indentLevel: number): ListMarkerStyle {
  const safeIndentLevel = Math.max(0, Math.floor(indentLevel));
  if (safeIndentLevel < initialListMarkerStyles.length) {
    return initialListMarkerStyles[safeIndentLevel];
  }

  return repeatingListMarkerStyles[
    (safeIndentLevel - initialListMarkerStyles.length) % repeatingListMarkerStyles.length
  ];
}

export function getListMarkerForIndentLevel(
  indentLevel: number,
  spacing = ' ',
  family: ListMarkerFamily = 'ordered'
): string {
  if (family === 'unordered') {
    const safeIndentLevel = Math.max(0, Math.floor(indentLevel));
    return formatListMarker(
      unorderedListMarkerLabels[safeIndentLevel % unorderedListMarkerLabels.length],
      'unordered',
      spacing
    );
  }

  const style = getListMarkerStyleForIndentLevel(indentLevel);
  return formatListMarker(getInitialLabel(style.kind), style.separator, spacing);
}

export function getTextColumns(text: string, startColumn = 0, tabSize = 4): number {
  const safeTabSize = Math.max(1, Math.floor(tabSize));
  let columns = Math.max(0, Math.floor(startColumn));

  for (const char of text) {
    if (char === '\t') {
      columns += safeTabSize - (columns % safeTabSize);
    } else {
      columns += 1;
    }
  }

  return columns;
}

export function getListContinuationIndent(marker: ListMarker, tabSize = 4): string {
  const indentColumns = getTextColumns(marker.indent, 0, tabSize);
  const bodyStartColumns = getTextColumns(marker.marker, indentColumns, tabSize);
  return `${marker.indent}${' '.repeat(bodyStartColumns - indentColumns)}`;
}

function incrementDecimalLabel(label: string): string {
  const digits = label.split('');
  let carry = 1;

  for (let index = digits.length - 1; index >= 0 && carry > 0; index--) {
    const nextDigit = Number(digits[index]) + carry;
    digits[index] = String(nextDigit % 10);
    carry = nextDigit >= 10 ? 1 : 0;
  }

  if (carry > 0) digits.unshift('1');
  return digits.join('');
}

function incrementAlphabeticLabel(label: string): string | null {
  if (!/^[A-Za-z]$/.test(label)) return null;

  const code = label.charCodeAt(0);
  const lastCode = label === label.toUpperCase()
    ? 'Z'.charCodeAt(0)
    : 'z'.charCodeAt(0);
  if (code >= lastCode) return null;

  return String.fromCharCode(code + 1);
}

function romanLabelToNumber(label: string): number | null {
  if (!romanNumeralRegex.test(label)) return null;

  const normalized = label.toUpperCase();
  let value = 0;
  let index = 0;

  for (const [digitValue, digitLabel] of romanDigitValues) {
    while (normalized.startsWith(digitLabel, index)) {
      value += digitValue;
      index += digitLabel.length;
    }
  }

  return index === normalized.length ? value : null;
}

function numberToRomanLabel(value: number, lowercase: boolean): string | null {
  if (!Number.isInteger(value) || value < 1 || value > 3999) return null;

  let remainder = value;
  let result = '';
  for (const [digitValue, digitLabel] of romanDigitValues) {
    while (remainder >= digitValue) {
      result += digitLabel;
      remainder -= digitValue;
    }
  }

  return lowercase ? result.toLowerCase() : result;
}

function isAlphabeticSequenceStep(previousLabel: string, currentLabel: string): boolean {
  return incrementAlphabeticLabel(previousLabel) === currentLabel;
}

function isRomanSequenceStep(previousLabel: string, currentLabel: string): boolean {
  const previousValue = romanLabelToNumber(previousLabel);
  const currentValue = romanLabelToNumber(currentLabel);
  return previousValue !== null && currentValue === previousValue + 1;
}

function isLabelSameCase(label: string, lowercase: boolean): boolean {
  return /^[A-Za-z]+$/.test(label)
    && label === (lowercase ? label.toLowerCase() : label.toUpperCase());
}

export function getInitialLabelForKind(kind: ListMarkerKind): string {
  return getInitialLabel(kind);
}

export function isLabelCompatibleWithKind(label: string, kind: ListMarkerKind): boolean {
  switch (kind) {
    case 'decimal':
      return /^\d+$/.test(label);
    case 'upper-alpha':
      return /^[A-Z]$/.test(label);
    case 'lower-alpha':
      return /^[a-z]$/.test(label);
    case 'upper-roman':
      return /^[MDCLXVI]+$/.test(label) && romanLabelToNumber(label) !== null;
    case 'lower-roman':
      return /^[mdclxvi]+$/.test(label) && romanLabelToNumber(label) !== null;
  }
}

export function getNextLabelForKind(label: string, kind: ListMarkerKind): string | null {
  switch (kind) {
    case 'decimal':
      return /^\d+$/.test(label) ? incrementDecimalLabel(label) : null;
    case 'upper-alpha':
      return /^[A-Z]$/.test(label) ? incrementAlphabeticLabel(label) : null;
    case 'lower-alpha':
      return /^[a-z]$/.test(label) ? incrementAlphabeticLabel(label) : null;
    case 'upper-roman': {
      if (!/^[MDCLXVI]+$/.test(label)) return null;
      const value = romanLabelToNumber(label);
      return value === null ? null : numberToRomanLabel(value + 1, false);
    }
    case 'lower-roman': {
      if (!/^[mdclxvi]+$/.test(label)) return null;
      const value = romanLabelToNumber(label);
      return value === null ? null : numberToRomanLabel(value + 1, true);
    }
  }
}

export function inferOrderedListMarkerKind(
  label: string,
  previousLabel: string | null = null,
  nextLabel: string | null = null
): ListMarkerKind | null {
  if (/^\d+$/.test(label)) return 'decimal';
  if (!isListMarkerLabel(label)) return null;

  const isLower = label === label.toLowerCase();
  if (label.length > 1) {
    return romanLabelToNumber(label) !== null
      ? (isLower ? 'lower-roman' : 'upper-roman')
      : null;
  }

  const alphaKind: ListMarkerKind = isLower ? 'lower-alpha' : 'upper-alpha';
  const romanKind: ListMarkerKind = isLower ? 'lower-roman' : 'upper-roman';

  if (previousLabel && isLabelSameCase(previousLabel, isLower)) {
    if (isAlphabeticSequenceStep(previousLabel, label)) return alphaKind;
    if (isRomanSequenceStep(previousLabel, label)) return romanKind;
    if (previousLabel.length > 1 && romanLabelToNumber(previousLabel) !== null && romanLabelToNumber(label) !== null) {
      return romanKind;
    }
    if (/^[A-Za-z]$/.test(previousLabel) && romanLabelToNumber(previousLabel) === null) {
      return alphaKind;
    }
  }

  if (nextLabel && isLabelSameCase(nextLabel, isLower)) {
    if (isAlphabeticSequenceStep(label, nextLabel)) return alphaKind;
    if (isRomanSequenceStep(label, nextLabel)) return romanKind;
    if (nextLabel.length > 1 && romanLabelToNumber(nextLabel) !== null && romanLabelToNumber(label) !== null) {
      return romanKind;
    }
    if (/^[A-Za-z]$/.test(nextLabel) && romanLabelToNumber(nextLabel) === null) {
      return alphaKind;
    }
  }

  if (label === 'I') return 'upper-roman';
  if (label === 'i') return 'lower-roman';
  return alphaKind;
}

export function getNextListMarkerLabel(label: string, previousLabel: string | null = null): string | null {
  if (unorderedListMarkerLabels.some((candidate) => candidate === label)) return label;
  const kind = inferOrderedListMarkerKind(label, previousLabel);
  return kind ? getNextLabelForKind(label, kind) : null;
}

interface TextLineSlice {
  start: number;
  end: number;
  ending: string;
  originalText: string;
  text: string;
  isFencedCode: boolean;
  mapRelativeOffset?: (offset: number) => number;
}

interface LocalLineBlock {
  blockStart: number;
  blockEnd: number;
  lines: TextLineSlice[];
}

function getLeadingWhitespace(text: string): string {
  return text.match(/^[ \t]*/)?.[0] ?? '';
}

// 공백만 있는 줄도 들여쓰기가 더 깊으면 앞 항목의 내용이다.
// 같은 깊이 또는 더 얕은 일반 줄은 각 순번 탐색에서 깊이를 비교할 때 끝낸다.
function isListBoundary(text: string, fenced = false): boolean {
  return text.length === 0 || fenced;
}

export interface ListOwner {
  marker: ListMarker;
  lineIndex: number;
  columns: number;
  parent: ListOwner | null;
}

/** 줄의 첫 표식을 우선하고, 연속 줄은 본문 위치가 맞는 가장 가까운 상위 항목으로 돌아간다. */
export function resolveListLine(
  text: string,
  lineIndex: number,
  previous: ListOwner | null,
  tabSize: number,
  continuationIndent: (marker: ListMarker) => string
): { owner: ListOwner; prefixLength: number } | null {
  if (isListBoundary(text)) return null;
  const marker = getListMarkerAtStart(text);
  if (!marker && !previous) return null;
  const leading = marker?.indent ?? getLeadingWhitespace(text);
  const columns = getTextColumns(leading, 0, tabSize);
  let owner = previous;
  while (owner && owner.columns >= columns) {
    // 같은 폭이어도 탭과 공백이 서로 다른 줄은 기존 항목의 구조 공백을 이어받지 않는다.
    if (!marker && owner.columns === columns && leading !== owner.marker.indent) return null;
    owner = owner.parent;
  }
  if (marker) {
    return { owner: { marker, lineIndex, columns, parent: owner }, prefixLength: getListMarkerBodyStart(marker) };
  }
  while (owner) {
    const indent = continuationIndent(owner.marker);
    if (indent && (leading === indent || owner === previous && leading.startsWith(indent))) {
      return { owner, prefixLength: indent.length };
    }
    // 다른 글꼴에서 저장한 표준 공백 들여쓰기도 같은 본문으로 읽는다.
    const sourceIndent = getListContinuationIndent(owner.marker, tabSize);
    if (leading === sourceIndent) return { owner, prefixLength: sourceIndent.length };
    owner = owner.parent;
  }
  return null;
}

/** 빈 하위 표식 뒤에 다른 계열을 명시적으로 완성한 경우에만 표식을 바꾼다. */
export function getNestedMarkerReplacement(line: string, marker: ListMarker): string | null {
  const body = line.slice(getListMarkerBodyStart(marker));
  const typed = getListMarkerAtStart(body + ' ');
  if (!typed || typed.indent || typed.marker.length !== body.length + 1) return null;
  if ((typed.separator === 'unordered') === (marker.separator === 'unordered')) return null;
  return marker.indent + typed.marker;
}

function getLineStartOffset(text: string, offset: number): number {
  if (offset <= 0) return 0;
  return text.lastIndexOf('\n', offset - 1) + 1;
}

function getLineEndOffset(text: string, offset: number): number {
  const nextLineBreak = text.indexOf('\n', offset);
  if (nextLineBreak === -1) return text.length;
  return nextLineBreak > 0 && text[nextLineBreak - 1] === '\r' ? nextLineBreak - 1 : nextLineBreak;
}

function getNextLineStartOffset(text: string, lineEnd: number): number | null {
  if (lineEnd >= text.length) return null;
  if (text.startsWith('\r\n', lineEnd)) return lineEnd + 2;
  if (text[lineEnd] === '\n' || text[lineEnd] === '\r') return lineEnd + 1;
  return null;
}

function getPreviousLineBounds(text: string, lineStart: number): { start: number; end: number } | null {
  if (lineStart <= 0 || text[lineStart - 1] !== '\n') return null;
  const end = lineStart > 1 && text[lineStart - 2] === '\r' ? lineStart - 2 : lineStart - 1;
  const start = end <= 0 ? 0 : text.lastIndexOf('\n', end - 1) + 1;
  return { start, end };
}

function extractLocalLineBlock(
  text: string,
  rangeStart: number,
  rangeEnd: number,
  isLineFencedCode?: (lineStart: number) => boolean
): LocalLineBlock {
  const safeStart = Math.max(0, Math.min(rangeStart, text.length));
  const safeEnd = Math.max(safeStart, Math.min(rangeEnd, text.length));
  let blockStart = getLineStartOffset(text, safeStart);
  let blockEnd = getLineEndOffset(text, safeEnd);

  while (blockStart > 0) {
    const previous = getPreviousLineBounds(text, blockStart);
    if (!previous || previous.start === previous.end) break;
    blockStart = previous.start;
  }

  let nextStart = getNextLineStartOffset(text, blockEnd);
  while (nextStart !== null) {
    const nextEnd = getLineEndOffset(text, nextStart);
    if (nextStart === nextEnd) break;
    blockEnd = nextEnd;
    nextStart = getNextLineStartOffset(text, blockEnd);
  }

  const lines: TextLineSlice[] = [];
  let cursor = blockStart;
  while (true) {
    const lineEnd = getLineEndOffset(text, cursor);
    const boundedEnd = Math.min(lineEnd, blockEnd);
    const lineNextStart = boundedEnd < blockEnd ? getNextLineStartOffset(text, boundedEnd) : null;
    const ending = lineNextStart !== null ? text.slice(boundedEnd, lineNextStart) : '';
    const lineText = text.slice(cursor, boundedEnd);
    lines.push({
      start: cursor,
      end: boundedEnd,
      ending,
      originalText: lineText,
      text: lineText,
      isFencedCode: isLineFencedCode?.(cursor) ?? false
    });
    if (lineNextStart === null || lineNextStart > blockEnd) break;
    cursor = lineNextStart;
  }

  return { blockStart, blockEnd, lines };
}

function getLineMarker(line: TextLineSlice): ListMarker | null {
  return line.isFencedCode ? null : getListMarkerAtStart(line.text);
}

function getLineIndentColumns(lineText: string, marker: ListMarker | null, tabSize: number): number {
  return getTextColumns(marker?.indent ?? getLeadingWhitespace(lineText), 0, tabSize);
}

function findPreviousOrderedSiblingInBlock(
  lines: TextLineSlice[],
  fromIndex: number,
  targetIndentColumns: number,
  tabSize: number,
  requiredSeparator?: ListMarkerSeparator
): { index: number; marker: ListMarker } | null {
  for (let i = fromIndex; i >= 0; i -= 1) {
    const line = lines[i];
    if (isListBoundary(line.text, line.isFencedCode)) return null;
    const marker = getLineMarker(line);
    const indentColumns = getLineIndentColumns(line.text, marker, tabSize);
    if (indentColumns < targetIndentColumns) return null;
    if (indentColumns > targetIndentColumns) continue;

    if (!marker || marker.separator === 'unordered') return null;
    if (requiredSeparator && marker.separator !== requiredSeparator) return null;
    return { index: i, marker };
  }
  return null;
}

function findNextOrderedSiblingInBlock(
  lines: TextLineSlice[],
  fromIndex: number,
  targetIndentColumns: number,
  tabSize: number,
  requiredSeparator?: ListMarkerSeparator
): { index: number; marker: ListMarker } | null {
  for (let i = fromIndex; i < lines.length; i += 1) {
    const line = lines[i];
    if (isListBoundary(line.text, line.isFencedCode)) return null;
    const marker = getLineMarker(line);
    const indentColumns = getLineIndentColumns(line.text, marker, tabSize);
    if (indentColumns < targetIndentColumns) return null;
    if (indentColumns > targetIndentColumns) continue;

    if (!marker || marker.separator === 'unordered') return null;
    if (requiredSeparator && marker.separator !== requiredSeparator) return null;
    return { index: i, marker };
  }
  return null;
}

function inferOrderedKindInBlock(
  lines: TextLineSlice[],
  lineIndex: number,
  marker: ListMarker,
  tabSize: number
): ListMarkerKind | null {
  if (marker.separator === 'unordered') return null;
  const targetIndentColumns = getTextColumns(marker.indent, 0, tabSize);
  const previous = findPreviousOrderedSiblingInBlock(lines, lineIndex - 1, targetIndentColumns, tabSize, marker.separator);
  const next = findNextOrderedSiblingInBlock(lines, lineIndex + 1, targetIndentColumns, tabSize, marker.separator);
  return inferOrderedListMarkerKind(marker.label, previous?.marker.label ?? null, next?.marker.label ?? null);
}

function setLineMarkerLabel(line: TextLineSlice, marker: ListMarker, nextLabel: string): boolean {
  const oldPrefixLength = marker.indent.length + marker.marker.length;
  const nextMarkerText = formatListMarker(nextLabel, marker.separator, marker.spacing);
  const nextLineText = `${marker.indent}${nextMarkerText}${line.text.slice(oldPrefixLength)}`;
  if (nextLineText === line.text) return false;

  const indentLength = marker.indent.length;
  const nextPrefixLength = indentLength + nextMarkerText.length;
  const prevMapper = line.mapRelativeOffset;
  const mapThisChange = (offset: number): number => {
    if (offset <= indentLength) return offset;
    if (offset < oldPrefixLength) {
      return indentLength + Math.min(offset - indentLength, nextMarkerText.length);
    }
    return nextPrefixLength + (offset - oldPrefixLength);
  };
  line.mapRelativeOffset = prevMapper
    ? (offset: number) => mapThisChange(prevMapper(offset))
    : mapThisChange;
  line.text = nextLineText;
  return true;
}

interface RenumberBlockSequenceOptions {
  startIndex: number;
  targetIndentColumns: number;
  separator: ListMarkerSeparator;
  kind: ListMarkerKind;
  firstNewLabel: string;
  expectedFirstOriginalLabel: string | null;
  tabSize: number;
}

function renumberSequenceInBlock(lines: TextLineSlice[], options: RenumberBlockSequenceOptions): boolean {
  let expectedOriginalLabel = options.expectedFirstOriginalLabel;
  let nextNewLabel: string | null = options.firstNewLabel;
  let changed = false;

  for (let i = options.startIndex; i < lines.length; i += 1) {
    const line = lines[i];
    if (isListBoundary(line.text, line.isFencedCode)) break;

    const marker = getLineMarker(line);
    const indentColumns = getLineIndentColumns(line.text, marker, options.tabSize);
    if (indentColumns < options.targetIndentColumns) break;
    if (indentColumns > options.targetIndentColumns) continue;

    if (!marker || marker.separator !== options.separator) break;
    if (!isLabelCompatibleWithKind(marker.label, options.kind)) break;
    if (expectedOriginalLabel !== null && marker.label !== expectedOriginalLabel) break;
    if (!nextNewLabel) break;

    changed = setLineMarkerLabel(line, marker, nextNewLabel) || changed;
    expectedOriginalLabel = getNextLabelForKind(marker.label, options.kind);
    nextNewLabel = getNextLabelForKind(nextNewLabel, options.kind);
  }

  return changed;
}

function computeLineOffsetDelta(
  offset: number,
  line: TextLineSlice,
  moveFromLineStart: boolean
): number {
  if (offset < line.start) return 0;
  if (offset === line.start && !moveFromLineStart) return 0;

  const totalDelta = line.text.length - line.originalText.length;
  if (offset >= line.end) return totalDelta;

  const relativeOffset = offset - line.start;
  if (!line.mapRelativeOffset) return 0;
  return line.mapRelativeOffset(relativeOffset) - relativeOffset;
}

function buildBlockEditResult(
  originalText: string,
  block: LocalLineBlock,
  selection: EditorSelection,
  moveFromLineStart = false
): ListEditResult | null {
  let changed = false;
  let startDelta = 0;
  let endDelta = 0;
  let blockText = '';

  for (const line of block.lines) {
    if (line.text !== line.originalText) {
      changed = true;
      startDelta += computeLineOffsetDelta(selection.start, line, moveFromLineStart);
      endDelta += computeLineOffsetDelta(selection.end, line, moveFromLineStart);
    }
    blockText += line.text + line.ending;
  }

  if (!changed) return null;

  return {
    content: `${originalText.slice(0, block.blockStart)}${blockText}${originalText.slice(block.blockEnd)}`,
    selection: {
      start: selection.start + startDelta,
      end: selection.end + endDelta,
      ...(selection.direction ? { direction: selection.direction } : {})
    }
  };
}

export function findPreviousConnectedListMarker(
  text: string,
  lineStart: number,
  targetIndentColumns: number,
  options: {
    tabSize?: number;
    separator?: ListMarkerSeparator;
    orderedOnly?: boolean;
    isLineFencedCode?: (lineStart: number) => boolean;
  } = {}
): ConnectedListMarkerMatch | null {
  const tabSize = options.tabSize ?? 4;
  let previous = getPreviousLineBounds(text, lineStart);
  while (previous) {
    const lineText = text.slice(previous.start, previous.end);
    if (isListBoundary(lineText, options.isLineFencedCode?.(previous.start))) return null;
    const marker = getListMarkerAtStart(lineText);
    const indentColumns = getLineIndentColumns(lineText, marker, tabSize);
    if (indentColumns < targetIndentColumns) return null;
    if (indentColumns > targetIndentColumns) {
      previous = getPreviousLineBounds(text, previous.start);
      continue;
    }

    if (!marker) return null;
    if (options.orderedOnly && marker.separator === 'unordered') return null;
    if (options.separator && marker.separator !== options.separator) return null;
    return { marker, lineStart: previous.start, lineEnd: previous.end };
  }
  return null;
}

export function renumberFollowingListMarkerSequence(
  text: string,
  firstLineStart: number,
  currentMarker: ListMarker,
  previousLabel: string | null,
  insertedLabel: string,
  options: {
    tabSize: number;
    isLineFencedCode: (lineStart: number) => boolean;
    operation?: 'insert' | 'remove';
    firstNewLabelOverride?: string;
  }
): string {
  const { tabSize, isLineFencedCode, operation, firstNewLabelOverride } = options;
  if (firstLineStart < 0 || firstLineStart >= text.length) return text;
  if (currentMarker.separator === 'unordered') return text;

  const targetIndentColumns = getTextColumns(currentMarker.indent, 0, tabSize);
  const block = extractLocalLineBlock(text, firstLineStart, firstLineStart, isLineFencedCode);
  const startIndex = block.lines.findIndex((line) => line.start === firstLineStart);
  if (startIndex === -1) return text;

  const nextCandidate = findNextOrderedSiblingInBlock(
    block.lines,
    startIndex,
    targetIndentColumns,
    tabSize,
    currentMarker.separator
  );
  const kind = inferOrderedListMarkerKind(
    currentMarker.label,
    previousLabel,
    nextCandidate?.marker.label ?? null
  );
  if (!kind) return text;

  const expectedFirstOriginalLabel = getNextLabelForKind(currentMarker.label, kind);
  if (!expectedFirstOriginalLabel) return text;

  const firstNewLabel = firstNewLabelOverride
    ?? (operation === 'remove'
      ? currentMarker.label
      : getNextLabelForKind(insertedLabel, kind));
  if (!firstNewLabel) return text;

  const changed = renumberSequenceInBlock(block.lines, {
    startIndex,
    targetIndentColumns,
    separator: currentMarker.separator,
    kind,
    firstNewLabel,
    expectedFirstOriginalLabel,
    tabSize
  });
  if (!changed) return text;

  const blockText = block.lines.map((line) => line.text + line.ending).join('');
  return `${text.slice(0, block.blockStart)}${blockText}${text.slice(block.blockEnd)}`;
}

export function alignFollowingOrderedListSequence(
  text: string,
  anchorLineStart: number,
  tabSize = 4,
  isLineFencedCode?: (lineStart: number) => boolean
): string {
  const lineEnd = getLineEndOffset(text, anchorLineStart);
  const marker = isLineFencedCode?.(anchorLineStart)
    ? null
    : getListMarkerAtStart(text.slice(anchorLineStart, lineEnd));
  if (!marker || marker.separator === 'unordered') return text;

  const block = extractLocalLineBlock(text, anchorLineStart, lineEnd, isLineFencedCode);
  const anchorIndex = block.lines.findIndex((line) => line.start === anchorLineStart);
  if (anchorIndex === -1) return text;

  const targetIndentColumns = getTextColumns(marker.indent, 0, tabSize);
  const kind = inferOrderedKindInBlock(block.lines, anchorIndex, marker, tabSize);
  const firstNewLabel = kind ? getNextLabelForKind(marker.label, kind) : null;
  if (!kind || !firstNewLabel) return text;

  const changed = renumberSequenceInBlock(block.lines, {
    startIndex: anchorIndex + 1,
    targetIndentColumns,
    separator: marker.separator,
    kind,
    firstNewLabel,
    expectedFirstOriginalLabel: null,
    tabSize
  });
  if (!changed) return text;

  const blockText = block.lines.map((line) => line.text + line.ending).join('');
  return `${text.slice(0, block.blockStart)}${blockText}${text.slice(block.blockEnd)}`;
}

function getOutdentCount(indent: string, indentWidth: number): number {
  if (indent.startsWith('\t')) return 1;
  const leadingSpaces = indent.match(/^ +/)?.[0].length ?? 0;
  return Math.min(leadingSpaces, indentWidth);
}

interface MovedLineRecord {
  index: number;
  oldMarker: ListMarker;
  oldIndentColumns: number;
  nextIndentColumns: number;
}

export function indentRenderLines(
  text: string,
  selection: EditorSelection,
  outdent: boolean,
  options: IndentRenderLinesOptions
): ListEditResult | null {
  const indentUnit = options.indentUnit;
  const indentWidth = Math.max(1, indentUnit.length);
  const tabSize = options.tabSize ?? indentWidth;

  const selLineStart = getLineStartOffset(text, selection.start);
  const adjustedEnd = selection.end > selection.start && text[selection.end - 1] === '\n'
    ? selection.end - 1
    : selection.end;
  const selLineEnd = getLineEndOffset(text, adjustedEnd);

  const block = extractLocalLineBlock(text, selLineStart, selLineEnd, options.isLineFencedCode);
  const selStartIdx = block.lines.findIndex((line) => line.start === selLineStart);
  const selEndIdx = block.lines.findIndex((line) => line.end === selLineEnd);
  if (selStartIdx === -1 || selEndIdx === -1 || selEndIdx < selStartIdx) return null;

  const movedOrderedLines: MovedLineRecord[] = [];
  const touchedColumns = new Set<number>();

  for (let i = selStartIdx; i <= selEndIdx; i += 1) {
    const line = block.lines[i];
    const oldMarker = getLineMarker(line);
    const oldIndent = oldMarker?.indent ?? getLeadingWhitespace(line.text);
    const removeCount = outdent ? getOutdentCount(oldIndent, indentWidth) : 0;
    if (outdent && removeCount === 0) continue;

    const nextIndent = outdent ? oldIndent.slice(removeCount) : `${indentUnit}${oldIndent}`;
    const oldBodyStart = oldMarker ? oldIndent.length + oldMarker.marker.length : oldIndent.length;
    const oldIndentColumns = getTextColumns(oldIndent, 0, tabSize);
    const nextIndentColumns = getTextColumns(nextIndent, 0, tabSize);
    const nextIndentLevel = Math.floor(nextIndentColumns / indentWidth);

    let nextMarkerText = '';
    if (oldMarker) {
      if (oldMarker.separator === 'unordered') {
        nextMarkerText = getListMarkerForIndentLevel(nextIndentLevel, oldMarker.spacing, 'unordered');
      } else {
        const previousSibling = findPreviousOrderedSiblingInBlock(block.lines, i - 1, nextIndentColumns, tabSize);
        if (previousSibling) {
          const prevKind = inferOrderedKindInBlock(block.lines, previousSibling.index, previousSibling.marker, tabSize);
          const nextLabel = prevKind ? getNextLabelForKind(previousSibling.marker.label, prevKind) : null;
          nextMarkerText = nextLabel
            ? formatListMarker(nextLabel, previousSibling.marker.separator, oldMarker.spacing)
            : getListMarkerForIndentLevel(nextIndentLevel, oldMarker.spacing, 'ordered');
        } else {
          let canSearchAfterSelection = true;
          for (let j = i + 1; j <= selEndIdx; j += 1) {
            const pendingLine = block.lines[j];
            if (isListBoundary(pendingLine.text, pendingLine.isFencedCode)) {
              canSearchAfterSelection = false;
              break;
            }
            const pendingMarker = getLineMarker(pendingLine);
            const pendingOldIndent = pendingMarker?.indent ?? getLeadingWhitespace(pendingLine.text);
            const pendingRemove = outdent ? getOutdentCount(pendingOldIndent, indentWidth) : 0;
            const pendingNextIndent = outdent
              ? pendingOldIndent.slice(pendingRemove)
              : `${indentUnit}${pendingOldIndent}`;
            if (getTextColumns(pendingNextIndent, 0, tabSize) < nextIndentColumns) {
              canSearchAfterSelection = false;
              break;
            }
          }

          const followingSibling = canSearchAfterSelection
            ? findNextOrderedSiblingInBlock(block.lines, selEndIdx + 1, nextIndentColumns, tabSize)
            : null;
          if (followingSibling) {
            const followKind = inferOrderedKindInBlock(block.lines, followingSibling.index, followingSibling.marker, tabSize);
            nextMarkerText = followKind
              ? formatListMarker(getInitialLabelForKind(followKind), followingSibling.marker.separator, oldMarker.spacing)
              : getListMarkerForIndentLevel(nextIndentLevel, oldMarker.spacing, 'ordered');
          } else {
            nextMarkerText = getListMarkerForIndentLevel(nextIndentLevel, oldMarker.spacing, 'ordered');
          }
        }

        movedOrderedLines.push({
          index: i,
          oldMarker,
          oldIndentColumns,
          nextIndentColumns
        });
        touchedColumns.add(oldIndentColumns);
        touchedColumns.add(nextIndentColumns);
      }
    }

    const nextBodyStart = nextIndent.length + nextMarkerText.length;
    line.text = `${nextIndent}${nextMarkerText}${line.text.slice(oldBodyStart)}`;
    line.mapRelativeOffset = (offset: number) => {
      if (offset <= oldIndent.length) {
        return outdent ? Math.max(0, offset - removeCount) : offset + indentUnit.length;
      }
      if (oldMarker && offset < oldBodyStart) {
        return nextIndent.length + Math.min(offset - oldIndent.length, nextMarkerText.length);
      }
      return nextBodyStart + (offset - oldBodyStart);
    };
  }

  for (const targetColumns of touchedColumns) {
    let lastMovedAtOrAboveEnd = -1;
    for (const record of movedOrderedLines) {
      if (record.oldIndentColumns === targetColumns || record.nextIndentColumns === targetColumns) {
        lastMovedAtOrAboveEnd = Math.max(lastMovedAtOrAboveEnd, record.index);
      }
    }
    if (lastMovedAtOrAboveEnd === -1) continue;

    // 선택 안에서도 들여쓰기 변화가 없던 줄(예: 이미 깊이 0인 줄)은 바로 뒤 순번 맞춤 대상에 포함한다.
    const movedIndices = new Set(movedOrderedLines.map((record) => record.index));
    let scanStart = lastMovedAtOrAboveEnd + 1;
    while (scanStart <= selEndIdx && movedIndices.has(scanStart)) {
      scanStart += 1;
    }

    const firstFollow = findNextOrderedSiblingInBlock(block.lines, scanStart, targetColumns, tabSize);
    if (!firstFollow) continue;

    const anchor = findPreviousOrderedSiblingInBlock(
      block.lines,
      firstFollow.index - 1,
      targetColumns,
      tabSize
    );

    if (anchor) {
      if (anchor.marker.separator !== firstFollow.marker.separator) continue;
      const anchorKind = inferOrderedKindInBlock(block.lines, anchor.index, anchor.marker, tabSize);
      if (!anchorKind || !isLabelCompatibleWithKind(firstFollow.marker.label, anchorKind)) continue;

      const enteredSegment = movedOrderedLines.some((record) => (
        record.nextIndentColumns === targetColumns
        && record.index >= anchor.index
        && record.index < firstFollow.index
      ));
      const initialLabel = getInitialLabelForKind(anchorKind);
      if (!enteredSegment && firstFollow.marker.label === initialLabel) {
        const lastVacated = [...movedOrderedLines]
          .reverse()
          .find((record) => (
            record.oldIndentColumns === targetColumns
            && record.index > anchor.index
            && record.index < firstFollow.index
          ));
        const expectedAfterVacated = lastVacated
          ? getNextLabelForKind(lastVacated.oldMarker.label, anchorKind)
          : null;
        if (firstFollow.marker.label !== expectedAfterVacated) continue;
      }

      const firstNewLabel = getNextLabelForKind(anchor.marker.label, anchorKind);
      if (!firstNewLabel) continue;
      renumberSequenceInBlock(block.lines, {
        startIndex: firstFollow.index,
        targetIndentColumns: targetColumns,
        separator: anchor.marker.separator,
        kind: anchorKind,
        firstNewLabel,
        expectedFirstOriginalLabel: null,
        tabSize
      });
      continue;
    }

    // 위쪽 같은 깊이에 연결된 선행 항목이 없는 경우:
    // 1) 이동한 항목이 더 얕은 부모가 되어 하위 목록이 새로 시작됐거나,
    // 2) 최상단 첫 항목이 더 깊게 이동해 그 자리가 비었는지 확인한다.
    let boundaryIndex = -1;
    for (let i = firstFollow.index - 1; i >= 0; i -= 1) {
      const line = block.lines[i];
      if (isListBoundary(line.text, line.isFencedCode)) {
        boundaryIndex = i;
        break;
      }
      const marker = getLineMarker(line);
      const indentColumns = getLineIndentColumns(line.text, marker, tabSize);
      if (indentColumns < targetColumns) {
        boundaryIndex = i;
        break;
      }
    }

    const boundaryMovedShallower = boundaryIndex >= 0
      ? movedOrderedLines.find((record) => (
          record.index === boundaryIndex
          && record.oldIndentColumns === targetColumns
          && record.nextIndentColumns < targetColumns
        ))
      : undefined;

    if (boundaryMovedShallower) {
      if (boundaryMovedShallower.oldMarker.separator !== firstFollow.marker.separator) continue;
      const followKind = inferOrderedKindInBlock(block.lines, firstFollow.index, firstFollow.marker, tabSize);
      if (!followKind || !isLabelCompatibleWithKind(boundaryMovedShallower.oldMarker.label, followKind)) continue;

      renumberSequenceInBlock(block.lines, {
        startIndex: firstFollow.index,
        targetIndentColumns: targetColumns,
        separator: firstFollow.marker.separator,
        kind: followKind,
        firstNewLabel: getInitialLabelForKind(followKind),
        expectedFirstOriginalLabel: null,
        tabSize
      });
      continue;
    }

    const earliestVacatedDeeper = movedOrderedLines.find((record) => (
      record.index > boundaryIndex
      && record.index < firstFollow.index
      && record.oldIndentColumns === targetColumns
      && record.nextIndentColumns > targetColumns
    ));
    if (earliestVacatedDeeper) {
      if (earliestVacatedDeeper.oldMarker.separator !== firstFollow.marker.separator) continue;
      const followKind = inferOrderedKindInBlock(block.lines, firstFollow.index, firstFollow.marker, tabSize);
      if (!followKind || !isLabelCompatibleWithKind(earliestVacatedDeeper.oldMarker.label, followKind)) continue;
      if (firstFollow.marker.label === getInitialLabelForKind(followKind)) continue;

      renumberSequenceInBlock(block.lines, {
        startIndex: firstFollow.index,
        targetIndentColumns: targetColumns,
        separator: firstFollow.marker.separator,
        kind: followKind,
        firstNewLabel: earliestVacatedDeeper.oldMarker.label,
        expectedFirstOriginalLabel: null,
        tabSize
      });
    }
  }

  return buildBlockEditResult(text, block, selection, selection.start === selection.end);
}

interface BeforeSpanLine {
  start: number;
  end: number;
  text: string;
  marker: ListMarker | null;
}

function collectLinesInRange(text: string, start: number, end: number): BeforeSpanLine[] {
  const lines: BeforeSpanLine[] = [];
  const firstStart = getLineStartOffset(text, start);
  const adjustedEnd = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const lastEnd = getLineEndOffset(text, adjustedEnd);

  let cursor = firstStart;
  while (cursor <= lastEnd) {
    const lineEnd = getLineEndOffset(text, cursor);
    const lineText = text.slice(cursor, lineEnd);
    lines.push({
      start: cursor,
      end: lineEnd,
      text: lineText,
      marker: getListMarkerAtStart(lineText)
    });
    const nextStart = getNextLineStartOffset(text, lineEnd);
    if (nextStart === null || nextStart > lastEnd) break;
    cursor = nextStart;
  }

  return lines;
}

export function syncOrderedListsAfterEdit(
  beforeContent: string,
  afterContent: string,
  afterSelection: EditorSelection,
  options: SyncOrderedListsAfterEditOptions
): ListEditResult | null {
  if (options.inputType === 'insertFromPaste') return null;

  const { change } = options;
  const tabSize = options.tabSize ?? 4;
  const beforeHasNewline = change.beforeText.includes('\n') || change.beforeText.includes('\r');
  const afterHasNewline = change.afterText.includes('\n') || change.afterText.includes('\r');

  // 1. 한 줄 안에서의 입력·수정·삭제
  if (!beforeHasNewline && !afterHasNewline) {
    const lineStart = getLineStartOffset(afterContent, change.rangeStart);
    if (options.isLineFencedCode?.(lineStart)) return null;

    const beforeLineEnd = getLineEndOffset(beforeContent, change.rangeStart);
    const afterLineEnd = getLineEndOffset(afterContent, change.rangeStart);
    const beforeLine = beforeContent.slice(lineStart, beforeLineEnd);
    const afterLine = afterContent.slice(lineStart, afterLineEnd);

    const beforeMarker = getListMarkerAtStart(beforeLine);
    const afterMarker = getListMarkerAtStart(afterLine);

    const orderedBefore = beforeMarker && beforeMarker.separator !== 'unordered' ? beforeMarker : null;
    const orderedAfter = afterMarker && afterMarker.separator !== 'unordered' ? afterMarker : null;

    if (!orderedBefore && !orderedAfter) return null;
    if (orderedBefore && orderedAfter && orderedBefore.indent === orderedAfter.indent
      && orderedBefore.label === orderedAfter.label && orderedBefore.separator === orderedAfter.separator) return null;
    const block = extractLocalLineBlock(afterContent, lineStart, afterLineEnd, options.isLineFencedCode);
    const editedIdx = block.lines.findIndex((line) => line.start === lineStart);
    if (editedIdx === -1) return null;

    let changed = false;

    // 순서 있는 글머리가 새로 완성되었거나 번호·구분자·들여쓰기가 바뀐 경우
    if (orderedAfter) {
      const targetIndentColumns = getTextColumns(orderedAfter.indent, 0, tabSize);
      const kind = inferOrderedKindInBlock(block.lines, editedIdx, orderedAfter, tabSize);
      const firstNewLabel = kind ? getNextLabelForKind(orderedAfter.label, kind) : null;
      if (kind && firstNewLabel) {
        changed = renumberSequenceInBlock(block.lines, {
          startIndex: editedIdx + 1,
          targetIndentColumns,
          separator: orderedAfter.separator,
          kind,
          firstNewLabel,
          expectedFirstOriginalLabel: null,
          tabSize
        }) || changed;
      }
    }

    // 기존 순서 있는 글머리가 해제되었거나 다른 들여쓰기로 이동한 경우
    if (
      orderedBefore
      && (!orderedAfter || orderedBefore.indent !== orderedAfter.indent || orderedBefore.separator !== orderedAfter.separator)
    ) {
      const oldIndentColumns = getTextColumns(orderedBefore.indent, 0, tabSize);
      const prevBefore = findPreviousConnectedListMarker(beforeContent, lineStart, oldIndentColumns, {
        tabSize,
        separator: orderedBefore.separator,
        orderedOnly: true,
        isLineFencedCode: options.isBeforeLineFencedCode ?? options.isLineFencedCode
      });
      const firstFollowAfter = findNextOrderedSiblingInBlock(
        block.lines,
        editedIdx + 1,
        oldIndentColumns,
        tabSize,
        orderedBefore.separator
      );
      const oldKind = inferOrderedListMarkerKind(
        orderedBefore.label,
        prevBefore?.marker.label ?? null,
        firstFollowAfter?.marker.label ?? null
      );
      if (oldKind) {
        const expectedBefore = prevBefore ? getNextLabelForKind(prevBefore.marker.label, oldKind) : null;
        if (!prevBefore || expectedBefore === orderedBefore.label) {
          const expectedFirstOriginalLabel = getNextLabelForKind(orderedBefore.label, oldKind);
          if (expectedFirstOriginalLabel) {
            changed = renumberSequenceInBlock(block.lines, {
              startIndex: editedIdx + 1,
              targetIndentColumns: oldIndentColumns,
              separator: orderedBefore.separator,
              kind: oldKind,
              firstNewLabel: orderedBefore.label,
              expectedFirstOriginalLabel,
              tabSize
            }) || changed;
          }
        }
      }
    }

    return changed ? buildBlockEditResult(afterContent, block, afterSelection) : null;
  }

  // 2. 줄바꿈을 포함한 삭제(한 줄/여러 줄 삭제, 빈 줄 삭제로 목록 병합, 줄 합치기)
  if (beforeHasNewline && !afterHasNewline && (!options.inputType || options.inputType.startsWith('delete'))) {
    const beforeRangeEnd = change.rangeStart + change.beforeText.length;
    const beforeFirstLineStart = getLineStartOffset(beforeContent, change.rangeStart);
    const afterLineStart = getLineStartOffset(afterContent, change.rangeStart);
    const afterLineEnd = getLineEndOffset(afterContent, change.rangeStart);
    const deletedFromLineStart = change.rangeStart === beforeFirstLineStart;

    const removedLines = collectLinesInRange(beforeContent, change.rangeStart, beforeRangeEnd);
    // 줄 중간·끝에서 줄바꿈을 지워 아랫줄을 윗줄로 흡수한 경우, 흡수된 아랫줄의 글머리도 제거된 것으로 본다.
    if (!deletedFromLineStart && change.beforeText.endsWith('\n') && beforeRangeEnd < beforeContent.length) {
      const absorbedLineEnd = getLineEndOffset(beforeContent, beforeRangeEnd);
      const absorbedText = beforeContent.slice(beforeRangeEnd, absorbedLineEnd);
      removedLines.push({
        start: beforeRangeEnd,
        end: absorbedLineEnd,
        text: absorbedText,
        marker: getListMarkerAtStart(absorbedText)
      });
    }

    const block = extractLocalLineBlock(afterContent, afterLineStart, afterLineEnd, options.isLineFencedCode);
    const junctionIdx = block.lines.findIndex((line) => line.start === afterLineStart);
    if (junctionIdx === -1) return null;

    let changed = false;

    // 2-a. 삭제된 구간에 순서 있는 글머리가 있었으면 해당 깊이의 뒤 항목 순번을 맞춘다.
    const removedOrderedByColumn = new Map<number, { earliest: BeforeSpanLine; latest: BeforeSpanLine }>();
    for (let idx = 0; idx < removedLines.length; idx += 1) {
      const removed = removedLines[idx];
      // 삭제가 줄 중간에서 시작해 첫 줄의 글머리가 그대로 유지된 경우는 제외한다.
      if (idx === 0 && !deletedFromLineStart) {
        const survivingMarker = getLineMarker(block.lines[junctionIdx]);
        if (
          removed.marker
          && survivingMarker
          && removed.marker.indent === survivingMarker.indent
          && removed.marker.label === survivingMarker.label
          && removed.marker.separator === survivingMarker.separator
        ) {
          continue;
        }
      }
      if (!removed.marker || removed.marker.separator === 'unordered') continue;
      const col = getTextColumns(removed.marker.indent, 0, tabSize);
      const existing = removedOrderedByColumn.get(col);
      if (!existing) {
        removedOrderedByColumn.set(col, { earliest: removed, latest: removed });
      } else {
        existing.latest = removed;
      }
    }

    const scanStart = deletedFromLineStart ? junctionIdx : junctionIdx + 1;

    for (const [targetColumns, removedGroup] of removedOrderedByColumn) {
      const firstFollow = findNextOrderedSiblingInBlock(block.lines, scanStart, targetColumns, tabSize);
      if (!firstFollow) continue;

      const anchor = findPreviousOrderedSiblingInBlock(block.lines, firstFollow.index - 1, targetColumns, tabSize);
      if (anchor) {
        if (anchor.marker.separator !== firstFollow.marker.separator) continue;
        const anchorKind = inferOrderedKindInBlock(block.lines, anchor.index, anchor.marker, tabSize);
        if (!anchorKind || !isLabelCompatibleWithKind(firstFollow.marker.label, anchorKind)) continue;

        const latestMarker = removedGroup.latest.marker;
        const expectedAfterRemoved = latestMarker && latestMarker.separator === anchor.marker.separator
          ? getNextLabelForKind(latestMarker.label, anchorKind)
          : null;
        if (
          firstFollow.marker.label === getInitialLabelForKind(anchorKind)
          && firstFollow.marker.label !== expectedAfterRemoved
        ) {
          continue;
        }

        const firstNewLabel = getNextLabelForKind(anchor.marker.label, anchorKind);
        if (!firstNewLabel) continue;
        changed = renumberSequenceInBlock(block.lines, {
          startIndex: firstFollow.index,
          targetIndentColumns: targetColumns,
          separator: anchor.marker.separator,
          kind: anchorKind,
          firstNewLabel,
          expectedFirstOriginalLabel: null,
          tabSize
        }) || changed;
      } else {
        const earliestMarker = removedGroup.earliest.marker;
        const latestMarker = removedGroup.latest.marker;
        if (!earliestMarker || !latestMarker) continue;
        if (earliestMarker.separator !== firstFollow.marker.separator) continue;

        const prevBeforeEarliest = findPreviousConnectedListMarker(
          beforeContent,
          removedGroup.earliest.start,
          targetColumns,
          {
            tabSize,
            separator: earliestMarker.separator,
            orderedOnly: true,
            isLineFencedCode: options.isBeforeLineFencedCode
          }
        );
        if (prevBeforeEarliest) continue;

        const kind = inferOrderedListMarkerKind(
          latestMarker.label,
          earliestMarker !== latestMarker ? earliestMarker.label : null,
          firstFollow.marker.label
        );
        if (!kind || !isLabelCompatibleWithKind(firstFollow.marker.label, kind)) continue;

        const expectedFirstOriginalLabel = getNextLabelForKind(latestMarker.label, kind);
        if (!expectedFirstOriginalLabel) continue;
        changed = renumberSequenceInBlock(block.lines, {
          startIndex: firstFollow.index,
          targetIndentColumns: targetColumns,
          separator: earliestMarker.separator,
          kind,
          firstNewLabel: earliestMarker.label,
          expectedFirstOriginalLabel,
          tabSize
        }) || changed;
      }
    }

    // 2-b. 빈 줄이나 일반 문단이 삭제되어 분리되어 있던 두 순서 목록이 이어진 경우
    const lowerIdx = deletedFromLineStart ? junctionIdx : junctionIdx + 1;
    if (lowerIdx >= 1 && lowerIdx < block.lines.length) {
      const lowerLine = block.lines[lowerIdx];
      const lowerMarker = getLineMarker(lowerLine);
      if (lowerMarker && lowerMarker.separator !== 'unordered') {
        const lowerColumns = getTextColumns(lowerMarker.indent, 0, tabSize);
        const hadSeparatorLine = removedLines.some((line) => {
          if (isListBoundary(line.text)) return true;
          const col = getLineIndentColumns(line.text, line.marker, tabSize);
          return col < lowerColumns || (col === lowerColumns && (!line.marker || line.marker.separator !== lowerMarker.separator));
        });
        if (hadSeparatorLine) {
          const upperSibling = findPreviousOrderedSiblingInBlock(
            block.lines,
            lowerIdx - 1,
            lowerColumns,
            tabSize,
            lowerMarker.separator
          );
          if (upperSibling) {
            const upperKind = inferOrderedKindInBlock(block.lines, upperSibling.index, upperSibling.marker, tabSize);
            if (upperKind && isLabelCompatibleWithKind(lowerMarker.label, upperKind)) {
              const firstNewLabel = getNextLabelForKind(upperSibling.marker.label, upperKind);
              if (firstNewLabel) {
                changed = renumberSequenceInBlock(block.lines, {
                  startIndex: lowerIdx,
                  targetIndentColumns: lowerColumns,
                  separator: upperSibling.marker.separator,
                  kind: upperKind,
                  firstNewLabel,
                  expectedFirstOriginalLabel: null,
                  tabSize
                }) || changed;
              }
            }
          }
        }
      }
    }

    return changed ? buildBlockEditResult(afterContent, block, afterSelection) : null;
  }

  return null;
}

export interface ListMarkerBackspaceEdit {
  text: string;
  caret: number;
}

export function getListMarkerBodyStart(marker: ListMarker): number {
  return marker.indent.length + marker.marker.length;
}

export interface EmptyListExit {
  replacement: string;
  promoted: { marker: ListMarker; previousLabel: string | null; nextLabel: string } | null;
}

/** 본문에 공백과 탭만 남았으면 자식의 기호와 관계없이 바로 위 단계의 형식을 복원한다. */
export function getEmptyListExit(
  line: string,
  owner: ListOwner,
  indentWidth: number,
  previousLabelFor: (parent: ListOwner) => string | null
): EmptyListExit | null {
  if (!/^[ \t]*$/u.test(line.slice(getListMarkerBodyStart(owner.marker)))) return null;
  const { parent } = owner;
  if (parent) {
    const marker = parent.marker;
    const previousLabel = marker.separator === 'unordered' ? null : previousLabelFor(parent);
    const nextLabel = getNextListMarkerLabel(marker.label, previousLabel);
    if (nextLabel) return {
      replacement: marker.indent + formatListMarker(nextLabel, marker.separator, marker.spacing),
      promoted: { marker, previousLabel, nextLabel }
    };
  }
  const indent = owner.marker.indent;
  return { replacement: indent.slice(getOutdentCount(indent, indentWidth)), promoted: null };
}

export function getListMarkerBackspaceEdit(
  lineText: string,
  caret: number
): ListMarkerBackspaceEdit | null {
  const marker = getListMarkerAtStart(lineText);
  if (!marker || caret !== getListMarkerBodyStart(marker)) return null;

  const markerSyntaxLength = marker.marker.length - marker.spacing.length;
  if (markerSyntaxLength <= 0) return null;

  const removeStart = marker.indent.length + markerSyntaxLength - 1;
  return {
    text: `${lineText.slice(0, removeStart)}${lineText.slice(caret)}`,
    caret: removeStart
  };
}
