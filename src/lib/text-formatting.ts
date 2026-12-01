import type { DocumentFormatId } from './document-formats';
import type { CommentSyntax } from './render-tokenizer';
import type { EditorSelection } from './editor-selection';
import { getTextChange } from './text-change';
import { getCheckboxMarkerAtStart } from './checkbox-markers';
import {
  alignFollowingOrderedListSequence,
  findPreviousConnectedListMarker,
  formatListMarker,
  getListMarkerAtStart,
  getNextListMarkerLabel,
  syncOrderedListsAfterEdit
} from './list-markers';

export type HeadingFormattingCommand =
  | 'heading-1'
  | 'heading-2'
  | 'heading-3'
  | 'heading-4'
  | 'heading-5'
  | 'heading-6'
  | 'heading-clear';

export type InlineFormattingCommand =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strikethrough'
  | 'inline-code'
  | 'link';

export type BlockFormattingCommand =
  | HeadingFormattingCommand
  | 'blockquote'
  | 'ordered-list'
  | 'unordered-list'
  | 'checkbox-list'
  | 'comment';

export type TextFormattingCommand = InlineFormattingCommand | BlockFormattingCommand;

export interface TextFormattingEdit {
  content: string;
  selection: EditorSelection;
}

export interface TextFormattingOptions {
  formatId: DocumentFormatId;
  commentSyntax?: CommentSyntax | null;
  isLineFencedCode?: (lineStart: number) => boolean;
  tabSize?: number;
}

interface WrapperPair {
  open: string;
  close: string;
  caseInsensitive?: boolean;
}

interface LineSlice {
  start: number;
  end: number;
  ending: string;
  text: string;
}

const wordCharRegex = /[\p{L}\p{N}]/u;
const urlCharRegex = /[^\s<>()[\]{}"'`]/u;
const urlPatternRegex = /^(?:https?:\/\/|mailto:)\S+$/iu;

const markupTagFormats = new Set<DocumentFormatId>(['xml', 'srt', 'webvtt']);
const listSupportedFormats = new Set<DocumentFormatId>(['markdown', 'plain']);

export function getTextFormattingCommandFromEvent(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>
): TextFormattingCommand | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;

  const key = event.key.toLowerCase();
  const code = event.code;

  if (!event.shiftKey) {
    if (key === 'b' || code === 'KeyB') return 'bold';
    if (key === 'i' || code === 'KeyI') return 'italic';
    if (key === 'u' || code === 'KeyU') return 'underline';
    if (key === 'e' || code === 'KeyE' || key === '`' || code === 'Backquote') return 'inline-code';
    if (key === 'k' || code === 'KeyK') return 'link';
    if (key === '/' || code === 'Slash') return 'comment';
    if (key === '0' || code === 'Digit0') return 'heading-clear';
    if (key === '1' || code === 'Digit1') return 'heading-1';
    if (key === '2' || code === 'Digit2') return 'heading-2';
    if (key === '3' || code === 'Digit3') return 'heading-3';
    if (key === '4' || code === 'Digit4') return 'heading-4';
    if (key === '5' || code === 'Digit5') return 'heading-5';
    if (key === '6' || code === 'Digit6') return 'heading-6';
    return null;
  }

  if (key === 'x' || code === 'KeyX') return 'strikethrough';
  if (key === 'q' || code === 'KeyQ' || key === '.' || key === '>' || code === 'Period') return 'blockquote';
  if (key === '7' || key === '&' || code === 'Digit7') return 'ordered-list';
  if (key === '8' || key === '*' || code === 'Digit8') return 'unordered-list';
  if (key === '9' || key === '(' || code === 'Digit9') return 'checkbox-list';
  return null;
}

export function isFormattingCommandSupportedForFormat(
  command: TextFormattingCommand,
  formatId: DocumentFormatId,
  commentSyntax?: CommentSyntax | null
): boolean {
  switch (command) {
    case 'bold':
    case 'italic':
    case 'underline':
      return formatId === 'markdown' || markupTagFormats.has(formatId);
    case 'strikethrough':
      return formatId === 'markdown' || formatId === 'xml' || formatId === 'srt';
    case 'inline-code':
      return formatId === 'markdown' || formatId === 'plain' || formatId === 'xml';
    case 'link':
    case 'blockquote':
    case 'heading-1':
    case 'heading-2':
    case 'heading-3':
    case 'heading-4':
    case 'heading-5':
    case 'heading-6':
    case 'heading-clear':
      return formatId === 'markdown';
    case 'ordered-list':
    case 'unordered-list':
    case 'checkbox-list':
      return listSupportedFormats.has(formatId);
    case 'comment':
      return Boolean(commentSyntax?.line?.length || commentSyntax?.block?.length);
  }
}

function getLineStartOffset(text: string, offset: number): number {
  if (offset <= 0) return 0;
  return text.lastIndexOf('\n', offset - 1) + 1;
}

function getLineEndOffset(text: string, offset: number): number {
  const nextBreak = text.indexOf('\n', offset);
  if (nextBreak === -1) return text.length;
  return nextBreak > 0 && text[nextBreak - 1] === '\r' ? nextBreak - 1 : nextBreak;
}

function getNextLineStartOffset(text: string, lineEnd: number): number | null {
  if (lineEnd >= text.length) return null;
  if (text.startsWith('\r\n', lineEnd)) return lineEnd + 2;
  if (text[lineEnd] === '\n' || text[lineEnd] === '\r') return lineEnd + 1;
  return null;
}

function withDirection(start: number, end: number, direction?: EditorSelection['direction']): EditorSelection {
  return start < end && direction ? { start, end, direction } : { start, end };
}

function isSubtitleMetadataLine(lineText: string, formatId: DocumentFormatId): boolean {
  if (formatId === 'srt') {
    return /^\s*\d+\s*$/u.test(lineText) || /-->/u.test(lineText);
  }
  if (formatId === 'webvtt') {
    return /^\s*(?:WEBVTT|NOTE|STYLE|REGION)\b/u.test(lineText) || /-->/u.test(lineText);
  }
  return false;
}

function selectionTouchesBlockedLines(
  content: string,
  start: number,
  end: number,
  options: TextFormattingOptions,
  checkSubtitleMetadata: boolean
): boolean {
  const firstStart = getLineStartOffset(content, start);
  const adjustedEnd = end > start && content[end - 1] === '\n' ? end - 1 : end;
  const lastEnd = getLineEndOffset(content, adjustedEnd);

  let cursor = firstStart;
  while (cursor <= lastEnd) {
    if (options.isLineFencedCode?.(cursor)) return true;
    const lineEnd = getLineEndOffset(content, cursor);
    if (checkSubtitleMetadata && isSubtitleMetadataLine(content.slice(cursor, lineEnd), options.formatId)) {
      return true;
    }
    const next = getNextLineStartOffset(content, lineEnd);
    if (next === null || next > lastEnd) break;
    cursor = next;
  }
  return false;
}

function countCharsLeft(text: string, offset: number, char: string): number {
  let count = 0;
  while (offset - count - 1 >= 0 && text[offset - count - 1] === char) {
    count += 1;
  }
  return count;
}

function countCharsRight(text: string, offset: number, char: string): number {
  let count = 0;
  while (offset + count < text.length && text[offset + count] === char) {
    count += 1;
  }
  return count;
}

function matchesAt(text: string, offset: number, needle: string, caseInsensitive = false): boolean {
  if (offset < 0 || offset + needle.length > text.length) return false;
  const slice = text.slice(offset, offset + needle.length);
  return caseInsensitive ? slice.toLowerCase() === needle.toLowerCase() : slice === needle;
}

function findEnclosingBalancedPairOnLine(
  content: string,
  caret: number,
  open: string,
  close: string,
  caseInsensitive = false
): { openStart: number; openEnd: number; closeStart: number; closeEnd: number } | null {
  const lineStart = getLineStartOffset(content, caret);
  const lineEnd = getLineEndOffset(content, caret);
  const line = content.slice(lineStart, lineEnd);
  const localCaret = caret - lineStart;
  const haystack = caseInsensitive ? line.toLowerCase() : line;
  const openNeedle = caseInsensitive ? open.toLowerCase() : open;
  const closeNeedle = caseInsensitive ? close.toLowerCase() : close;

  if (openNeedle === closeNeedle) {
    const markerLen = openNeedle.length;
    let activeOpen: number | null = null;
    for (let i = 0; i <= haystack.length - markerLen; ) {
      if (haystack.startsWith(openNeedle, i)) {
        // 같은 문자가 더 길게 이어지는 경우(예: * 검사 시 **, ** 검사 시 ***)를 정확히 구분한다.
        const markerChar = openNeedle[0];
        if (markerChar && openNeedle.split('').every((ch) => ch === markerChar)) {
          let runEnd = i;
          while (runEnd < haystack.length && haystack[runEnd] === markerChar) runEnd += 1;
          const runLen = runEnd - i;
          const matchesRun = markerLen === 1
            ? runLen === 1 || runLen >= 3
            : markerLen === 2
              ? runLen >= 2
              : runLen === markerLen;
          if (!matchesRun) {
            i = runEnd;
            continue;
          }
          if (activeOpen === null) {
            activeOpen = i;
          } else {
            const openEnd = activeOpen + markerLen;
            const closeStart = i;
            if (localCaret >= openEnd && localCaret <= closeStart) {
              return {
                openStart: lineStart + activeOpen,
                openEnd: lineStart + openEnd,
                closeStart: lineStart + closeStart,
                closeEnd: lineStart + closeStart + markerLen
              };
            }
            activeOpen = null;
          }
          i = runEnd;
          continue;
        }

        if (activeOpen === null) {
          activeOpen = i;
        } else {
          const openEnd = activeOpen + markerLen;
          if (localCaret >= openEnd && localCaret <= i) {
            return {
              openStart: lineStart + activeOpen,
              openEnd: lineStart + openEnd,
              closeStart: lineStart + i,
              closeEnd: lineStart + i + markerLen
            };
          }
          activeOpen = null;
        }
        i += markerLen;
      } else {
        i += 1;
      }
    }
    return null;
  }

  const stack: number[] = [];
  for (let i = 0; i < haystack.length; ) {
    if (haystack.startsWith(openNeedle, i)) {
      stack.push(i);
      i += openNeedle.length;
    } else if (haystack.startsWith(closeNeedle, i)) {
      const openIdx = stack.pop();
      if (openIdx !== undefined) {
        const openEnd = openIdx + openNeedle.length;
        if (localCaret >= openEnd && localCaret <= i) {
          return {
            openStart: lineStart + openIdx,
            openEnd: lineStart + openEnd,
            closeStart: lineStart + i,
            closeEnd: lineStart + i + closeNeedle.length
          };
        }
      }
      i += closeNeedle.length;
    } else {
      i += 1;
    }
  }
  return null;
}

function getWordRangeAtCaret(content: string, caret: number, matcher: RegExp = wordCharRegex): { start: number; end: number } | null {
  const lineStart = getLineStartOffset(content, caret);
  const lineEnd = getLineEndOffset(content, caret);
  const leftIsWord = caret > lineStart && matcher.test(content[caret - 1] ?? '');
  const rightIsWord = caret < lineEnd && matcher.test(content[caret] ?? '');
  if (!leftIsWord && !rightIsWord) return null;

  let start = caret;
  while (start > lineStart && matcher.test(content[start - 1] ?? '')) start -= 1;
  let end = caret;
  while (end < lineEnd && matcher.test(content[end] ?? '')) end += 1;
  return end > start ? { start, end } : null;
}

function trimSelectionHorizontalWhitespace(
  content: string,
  start: number,
  end: number
): { start: number; end: number } {
  let trimStart = start;
  let trimEnd = end;
  while (trimStart < trimEnd && (content[trimStart] === ' ' || content[trimStart] === '\t')) {
    trimStart += 1;
  }
  while (trimEnd > trimStart && (content[trimEnd - 1] === ' ' || content[trimEnd - 1] === '\t')) {
    trimEnd -= 1;
  }
  return { start: trimStart, end: trimEnd };
}

function findOuterMatchingPair(
  content: string,
  innerStart: number,
  innerEnd: number,
  targets: WrapperPair[],
  peelableWrappers: WrapperPair[]
): { openStart: number; openEnd: number; closeStart: number; closeEnd: number } | null {
  let left = innerStart;
  let right = innerEnd;

  // 안쪽에 중첩된 다른 서식(예: ~~**text**~~ 안의 **text**)을 한 겹씩 벗겨 바깥 대상 표식을 찾는다.
  for (let depth = 0; depth < 6; depth += 1) {
    for (const target of targets) {
      const openStart = left - target.open.length;
      if (
        matchesAt(content, openStart, target.open, target.caseInsensitive)
        && matchesAt(content, right, target.close, target.caseInsensitive)
      ) {
        return {
          openStart,
          openEnd: left,
          closeStart: right,
          closeEnd: right + target.close.length
        };
      }
    }

    let peeled = false;
    for (const wrapper of peelableWrappers) {
      const openStart = left - wrapper.open.length;
      if (
        matchesAt(content, openStart, wrapper.open, wrapper.caseInsensitive)
        && matchesAt(content, right, wrapper.close, wrapper.caseInsensitive)
      ) {
        left = openStart;
        right += wrapper.close.length;
        peeled = true;
        break;
      }
    }
    if (!peeled) break;
  }

  return null;
}

function hasSingleOuterWrappedPair(text: string, pair: WrapperPair): boolean {
  if (text.length < pair.open.length + pair.close.length) return false;
  if (
    !matchesAt(text, 0, pair.open, pair.caseInsensitive)
    || !matchesAt(text, text.length - pair.close.length, pair.close, pair.caseInsensitive)
  ) {
    return false;
  }

  const inner = text.slice(pair.open.length, text.length - pair.close.length);
  const haystack = pair.caseInsensitive ? inner.toLowerCase() : inner;
  const openNeedle = pair.caseInsensitive ? pair.open.toLowerCase() : pair.open;
  const closeNeedle = pair.caseInsensitive ? pair.close.toLowerCase() : pair.close;

  if (openNeedle === closeNeedle) {
    return !haystack.includes(openNeedle);
  }

  let depth = 1;
  for (let i = 0; i < haystack.length; ) {
    if (haystack.startsWith(openNeedle, i)) {
      depth += 1;
      i += openNeedle.length;
    } else if (haystack.startsWith(closeNeedle, i)) {
      depth -= 1;
      if (depth === 0) return false;
      i += closeNeedle.length;
    } else {
      i += 1;
    }
  }
  return depth === 1;
}

const commonPeelableWrappers: WrapperPair[] = [
  { open: '**', close: '**' },
  { open: '__', close: '__' },
  { open: '~~', close: '~~' },
  { open: '*', close: '*' },
  { open: '_', close: '_' },
  { open: '<u>', close: '</u>', caseInsensitive: true },
  { open: '<b>', close: '</b>', caseInsensitive: true },
  { open: '<strong>', close: '</strong>', caseInsensitive: true },
  { open: '<i>', close: '</i>', caseInsensitive: true },
  { open: '<em>', close: '</em>', caseInsensitive: true },
  { open: '<s>', close: '</s>', caseInsensitive: true },
  { open: '<del>', close: '</del>', caseInsensitive: true }
];

function unwrapSpan(
  content: string,
  span: { openStart: number; openEnd: number; closeStart: number; closeEnd: number },
  selection: EditorSelection
): TextFormattingEdit {
  const openLen = span.openEnd - span.openStart;
  const closeLen = span.closeEnd - span.closeStart;
  const nextContent =
    content.slice(0, span.openStart)
    + content.slice(span.openEnd, span.closeStart)
    + content.slice(span.closeEnd);

  const mapOffset = (offset: number): number => {
    if (offset <= span.openStart) return offset;
    if (offset < span.openEnd) return span.openStart;
    if (offset <= span.closeStart) return offset - openLen;
    if (offset < span.closeEnd) return span.closeStart - openLen;
    return offset - openLen - closeLen;
  };

  return {
    content: nextContent,
    selection: withDirection(mapOffset(selection.start), mapOffset(selection.end), selection.direction)
  };
}

function toggleMarkdownStarEmphasis(
  content: string,
  selection: EditorSelection,
  kind: 'bold' | 'italic'
): TextFormattingEdit | null {
  const marker = kind === 'bold' ? '**' : '*';
  const markerLen = marker.length;
  const htmlAlts: WrapperPair[] = kind === 'bold'
    ? [
        { open: '<b>', close: '</b>', caseInsensitive: true },
        { open: '<strong>', close: '</strong>', caseInsensitive: true }
      ]
    : [
        { open: '<i>', close: '</i>', caseInsensitive: true },
        { open: '<em>', close: '</em>', caseInsensitive: true }
      ];

  const isTargetPresentByCount = (count: number): boolean =>
    kind === 'bold' ? count >= 2 : count % 2 === 1;

  // 접힌 캐럿
  if (selection.start === selection.end) {
    const caret = selection.start;
    const starLeft = countCharsLeft(content, caret, '*');
    const starRight = countCharsRight(content, caret, '*');
    const sharedStars = Math.min(starLeft, starRight);
    if (sharedStars > 0 && isTargetPresentByCount(sharedStars)) {
      return {
        content: content.slice(0, caret - markerLen) + content.slice(caret + markerLen),
        selection: { start: caret - markerLen, end: caret - markerLen }
      };
    }

    const underscoreLeft = countCharsLeft(content, caret, '_');
    const underscoreRight = countCharsRight(content, caret, '_');
    const sharedUnderscores = Math.min(underscoreLeft, underscoreRight);
    if (sharedUnderscores > 0 && isTargetPresentByCount(sharedUnderscores)) {
      return {
        content: content.slice(0, caret - markerLen) + content.slice(caret + markerLen),
        selection: { start: caret - markerLen, end: caret - markerLen }
      };
    }

    const emptyHtml = findOuterMatchingPair(content, caret, caret, htmlAlts, []);
    if (emptyHtml) return unwrapSpan(content, emptyHtml, selection);

    // 이미 같은 강조 범위 내부에 캐럿이 있으면 전체 강조를 해제한다.
    const enclosingStar = findEnclosingBalancedPairOnLine(content, caret, marker, marker);
    if (enclosingStar) return unwrapSpan(content, enclosingStar, selection);
    const altMarker = kind === 'bold' ? '__' : '_';
    const enclosingUnderscore = findEnclosingBalancedPairOnLine(content, caret, altMarker, altMarker);
    if (enclosingUnderscore) return unwrapSpan(content, enclosingUnderscore, selection);
    for (const alt of htmlAlts) {
      const enclosingHtml = findEnclosingBalancedPairOnLine(content, caret, alt.open, alt.close, alt.caseInsensitive);
      if (enclosingHtml) return unwrapSpan(content, enclosingHtml, selection);
    }

    // 단어 위에 캐럿이 있으면 단어 전체에 적용하고 커서 상대 위치를 유지한다.
    const word = getWordRangeAtCaret(content, caret);
    if (word && sharedStars === 0 && sharedUnderscores === 0) {
      const wordEdit = toggleMarkdownStarEmphasis(content, { start: word.start, end: word.end }, kind);
      if (wordEdit) {
        const delta = wordEdit.selection.start - word.start;
        return {
          content: wordEdit.content,
          selection: { start: caret + delta, end: caret + delta }
        };
      }
    }

    // 빈 위치나 공백 뒤에서는 빈 표식을 넣고 캐럿을 가운데에 둔다.
    return {
      content: `${content.slice(0, caret)}${marker}${marker}${content.slice(caret)}`,
      selection: { start: caret + markerLen, end: caret + markerLen }
    };
  }

  // 여러 문단(빈 줄 포함) 선택은 각 비어 있지 않은 문단마다 따로 적용/해제한다.
  const rawSelected = content.slice(selection.start, selection.end);
  if (/\r?\n[ \t]*\r?\n/u.test(rawSelected)) {
    return toggleMultiParagraphInline(content, selection, (part, partSel) =>
      toggleMarkdownStarEmphasis(part, partSel, kind)
    );
  }

  const trimmed = trimSelectionHorizontalWhitespace(content, selection.start, selection.end);
  if (trimmed.start === trimmed.end) return null;

  // 1. 선택 바깥에 직접 감싼 별표/밑줄 검사(*** 굵게+기울임 독립 토글 포함)
  for (const delim of ['*', '_'] as const) {
    const leftCount = countCharsLeft(content, trimmed.start, delim);
    const rightCount = countCharsRight(content, trimmed.end, delim);
    const shared = Math.min(leftCount, rightCount);
    if (shared > 0 && isTargetPresentByCount(shared)) {
      return unwrapSpan(
        content,
        {
          openStart: trimmed.start - markerLen,
          openEnd: trimmed.start,
          closeStart: trimmed.end,
          closeEnd: trimmed.end + markerLen
        },
        withDirection(trimmed.start, trimmed.end, selection.direction)
      );
    }
  }

  // 2. 다른 서식 바깥에 감싸져 있는 경우(예: ~~**text**~~ 또는 <u>**text**</u>)
  const outerHtml = findOuterMatchingPair(content, trimmed.start, trimmed.end, htmlAlts, commonPeelableWrappers);
  if (outerHtml) return unwrapSpan(content, outerHtml, withDirection(trimmed.start, trimmed.end, selection.direction));

  // 다른 비-별표 래퍼(~~, <u> 등)를 벗긴 바깥에 별표/밑줄이 감싸져 있는지도 확인한다.
  let peelLeft = trimmed.start;
  let peelRight = trimmed.end;
  const nonStarWrappers = commonPeelableWrappers.filter((w) => w.open[0] !== '*' && w.open[0] !== '_');
  for (let depth = 0; depth < 6; depth += 1) {
    let peeled = false;
    for (const wrapper of nonStarWrappers) {
      const openStart = peelLeft - wrapper.open.length;
      if (
        matchesAt(content, openStart, wrapper.open, wrapper.caseInsensitive)
        && matchesAt(content, peelRight, wrapper.close, wrapper.caseInsensitive)
      ) {
        peelLeft = openStart;
        peelRight += wrapper.close.length;
        peeled = true;
        break;
      }
    }
    if (!peeled) break;
    for (const delim of ['*', '_'] as const) {
      const shared = Math.min(countCharsLeft(content, peelLeft, delim), countCharsRight(content, peelRight, delim));
      if (shared > 0 && isTargetPresentByCount(shared)) {
        return unwrapSpan(
          content,
          {
            openStart: peelLeft - markerLen,
            openEnd: peelLeft,
            closeStart: peelRight,
            closeEnd: peelRight + markerLen
          },
          withDirection(trimmed.start, trimmed.end, selection.direction)
        );
      }
    }
  }

  // 3. 선택 문자열 자체가 표식을 포함하고 있는 경우(예: 원문 모드에서 **hello** 전체 선택)
  const trimmedText = content.slice(trimmed.start, trimmed.end);
  for (const delim of ['*', '_'] as const) {
    const innerLeft = countCharsRight(trimmedText, 0, delim);
    const innerRight = countCharsLeft(trimmedText, trimmedText.length, delim);
    const shared = Math.min(innerLeft, innerRight);
    if (shared > 0 && isTargetPresentByCount(shared) && trimmedText.length > shared * 2) {
      const body = trimmedText.slice(shared, trimmedText.length - shared);
      if (!body.includes(delim.repeat(markerLen))) {
        const nextText =
          trimmedText.slice(markerLen, trimmedText.length - markerLen);
        return {
          content: content.slice(0, trimmed.start) + nextText + content.slice(trimmed.end),
          selection: withDirection(trimmed.start, trimmed.start + nextText.length, selection.direction)
        };
      }
    }
  }
  for (const alt of htmlAlts) {
    if (hasSingleOuterWrappedPair(trimmedText, alt)) {
      const inner = trimmedText.slice(alt.open.length, trimmedText.length - alt.close.length);
      return {
        content: content.slice(0, trimmed.start) + inner + content.slice(trimmed.end),
        selection: withDirection(trimmed.start, trimmed.start + inner.length, selection.direction)
      };
    }
  }

  // 4. 새로 감싸기
  return {
    content: `${content.slice(0, trimmed.start)}${marker}${trimmedText}${marker}${content.slice(trimmed.end)}`,
    selection: withDirection(
      trimmed.start + markerLen,
      trimmed.end + markerLen,
      selection.direction
    )
  };
}

function togglePairedWrapper(
  content: string,
  selection: EditorSelection,
  primary: WrapperPair,
  alternates: WrapperPair[] = [],
  trimHorizontalWhitespace = true
): TextFormattingEdit | null {
  const allTargets = [primary, ...alternates];

  if (selection.start === selection.end) {
    const caret = selection.start;
    const emptyOuter = findOuterMatchingPair(content, caret, caret, allTargets, []);
    if (emptyOuter) return unwrapSpan(content, emptyOuter, selection);

    for (const target of allTargets) {
      const enclosing = findEnclosingBalancedPairOnLine(content, caret, target.open, target.close, target.caseInsensitive);
      if (enclosing) return unwrapSpan(content, enclosing, selection);
    }

    const word = getWordRangeAtCaret(content, caret);
    if (word) {
      const wordEdit = togglePairedWrapper(
        content,
        { start: word.start, end: word.end },
        primary,
        alternates,
        trimHorizontalWhitespace
      );
      if (wordEdit) {
        const delta = wordEdit.selection.start - word.start;
        return {
          content: wordEdit.content,
          selection: { start: caret + delta, end: caret + delta }
        };
      }
    }

    return {
      content: `${content.slice(0, caret)}${primary.open}${primary.close}${content.slice(caret)}`,
      selection: { start: caret + primary.open.length, end: caret + primary.open.length }
    };
  }

  const rawSelected = content.slice(selection.start, selection.end);
  if (trimHorizontalWhitespace && /\r?\n[ \t]*\r?\n/u.test(rawSelected)) {
    return toggleMultiParagraphInline(content, selection, (part, partSel) =>
      togglePairedWrapper(part, partSel, primary, alternates, trimHorizontalWhitespace)
    );
  }

  const bounds = trimHorizontalWhitespace
    ? trimSelectionHorizontalWhitespace(content, selection.start, selection.end)
    : { start: selection.start, end: selection.end };
  if (bounds.start === bounds.end) return null;

  const outer = findOuterMatchingPair(content, bounds.start, bounds.end, allTargets, commonPeelableWrappers);
  if (outer) {
    return unwrapSpan(content, outer, withDirection(bounds.start, bounds.end, selection.direction));
  }

  const innerText = content.slice(bounds.start, bounds.end);
  for (const target of allTargets) {
    if (hasSingleOuterWrappedPair(innerText, target)) {
      const unwrapped = innerText.slice(target.open.length, innerText.length - target.close.length);
      return {
        content: content.slice(0, bounds.start) + unwrapped + content.slice(bounds.end),
        selection: withDirection(bounds.start, bounds.start + unwrapped.length, selection.direction)
      };
    }
  }

  return {
    content: `${content.slice(0, bounds.start)}${primary.open}${innerText}${primary.close}${content.slice(bounds.end)}`,
    selection: withDirection(
      bounds.start + primary.open.length,
      bounds.end + primary.open.length,
      selection.direction
    )
  };
}

function toggleMultiParagraphInline(
  content: string,
  selection: EditorSelection,
  transformPart: (part: string, partSel: EditorSelection) => TextFormattingEdit | null
): TextFormattingEdit | null {
  const raw = content.slice(selection.start, selection.end);
  const segments = raw.split(/(\r?\n[ \t]*\r?\n)/u);
  let rebuilt = '';
  let changed = false;

  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i] ?? '';
    if (i % 2 === 1 || !segment.trim()) {
      rebuilt += segment;
      continue;
    }
    const edited = transformPart(segment, { start: 0, end: segment.length });
    if (edited && edited.content !== segment) {
      rebuilt += edited.content;
      changed = true;
    } else {
      rebuilt += segment;
    }
  }

  if (!changed) return null;
  return {
    content: content.slice(0, selection.start) + rebuilt + content.slice(selection.end),
    selection: withDirection(selection.start, selection.start + rebuilt.length, selection.direction)
  };
}

function findEnclosingBacktickCodeOnLine(
  content: string,
  caret: number
): { openStart: number; openEnd: number; closeStart: number; closeEnd: number } | null {
  const lineStart = getLineStartOffset(content, caret);
  const lineEnd = getLineEndOffset(content, caret);
  const line = content.slice(lineStart, lineEnd);
  const localCaret = caret - lineStart;

  let i = 0;
  while (i < line.length) {
    if (line[i] !== '`') {
      i += 1;
      continue;
    }
    let openEnd = i;
    while (openEnd < line.length && line[openEnd] === '`') openEnd += 1;
    const fenceLen = openEnd - i;

    let j = openEnd;
    let closeStart = -1;
    while (j < line.length) {
      if (line[j] !== '`') {
        j += 1;
        continue;
      }
      let runEnd = j;
      while (runEnd < line.length && line[runEnd] === '`') runEnd += 1;
      if (runEnd - j === fenceLen) {
        closeStart = j;
        break;
      }
      j = runEnd;
    }
    if (closeStart === -1) {
      i = openEnd;
      continue;
    }
    if (localCaret >= openEnd && localCaret <= closeStart) {
      return {
        openStart: lineStart + i,
        openEnd: lineStart + openEnd,
        closeStart: lineStart + closeStart,
        closeEnd: lineStart + closeStart + fenceLen
      };
    }
    i = closeStart + fenceLen;
  }
  return null;
}

function toggleBacktickInlineCode(content: string, selection: EditorSelection): TextFormattingEdit | null {
  if (selection.start === selection.end) {
    const caret = selection.start;
    const leftTicks = countCharsLeft(content, caret, '`');
    const rightTicks = countCharsRight(content, caret, '`');
    if (leftTicks > 0 && leftTicks === rightTicks) {
      return {
        content: content.slice(0, caret - leftTicks) + content.slice(caret + rightTicks),
        selection: { start: caret - leftTicks, end: caret - leftTicks }
      };
    }

    const enclosing = findEnclosingBacktickCodeOnLine(content, caret);
    if (enclosing) return unwrapBacktickSpan(content, enclosing, selection);

    const word = getWordRangeAtCaret(content, caret);
    if (word) {
      const wordEdit = toggleBacktickInlineCode(content, { start: word.start, end: word.end });
      if (wordEdit) {
        const delta = wordEdit.selection.start - word.start;
        return {
          content: wordEdit.content,
          selection: { start: caret + delta, end: caret + delta }
        };
      }
    }

    return {
      content: `${content.slice(0, caret)}\`\`${content.slice(caret)}`,
      selection: { start: caret + 1, end: caret + 1 }
    };
  }

  const start = selection.start;
  const end = selection.end;
  const leftTicks = countCharsLeft(content, start, '`');
  const rightTicks = countCharsRight(content, end, '`');
  if (leftTicks > 0 && rightTicks > 0 && leftTicks === rightTicks) {
    return unwrapBacktickSpan(
      content,
      { openStart: start - leftTicks, openEnd: start, closeStart: end, closeEnd: end + rightTicks },
      selection
    );
  }

  // 공백 패딩 포함 바깥 백틱 확인 (예: `` `code` ``에서 `code` 선택)
  if (content[start - 1] === ' ' && content[end] === ' ') {
    const paddedLeft = countCharsLeft(content, start - 1, '`');
    const paddedRight = countCharsRight(content, end + 1, '`');
    if (paddedLeft > 0 && paddedLeft === paddedRight) {
      return unwrapSpan(
        content,
        { openStart: start - 1 - paddedLeft, openEnd: start, closeStart: end, closeEnd: end + 1 + paddedRight },
        selection
      );
    }
  }

  const selectedText = content.slice(start, end);
  const innerTicksLeft = countCharsRight(selectedText, 0, '`');
  const innerTicksRight = countCharsLeft(selectedText, selectedText.length, '`');
  if (innerTicksLeft > 0 && innerTicksLeft === innerTicksRight && selectedText.length > innerTicksLeft * 2) {
    const inside = selectedText.slice(innerTicksLeft, selectedText.length - innerTicksRight);
    const hasSameRun = new RegExp(`(?<!\`)\`{${innerTicksLeft}}(?!\`)`, 'u').test(inside);
    if (!hasSameRun) {
      const stripped = inside.length >= 2 && inside.startsWith(' ') && inside.endsWith(' ') && inside.trim().length > 0
        ? inside.slice(1, -1)
        : inside;
      return {
        content: content.slice(0, start) + stripped + content.slice(end),
        selection: withDirection(start, start + stripped.length, selection.direction)
      };
    }
  }

  const tickRuns = selectedText.match(/`+/gu) ?? [];
  const maxRun = tickRuns.reduce((max, run) => Math.max(max, run.length), 0);
  const fence = '`'.repeat(maxRun + 1);
  const needsPadding = selectedText.startsWith('`')
    || selectedText.endsWith('`')
    || (selectedText.startsWith(' ') && selectedText.endsWith(' ') && selectedText.trim().length > 0);
  const pad = needsPadding ? ' ' : '';
  const open = `${fence}${pad}`;
  const close = `${pad}${fence}`;
  return {
    content: `${content.slice(0, start)}${open}${selectedText}${close}${content.slice(end)}`,
    selection: withDirection(start + open.length, end + open.length, selection.direction)
  };
}

function unwrapBacktickSpan(
  content: string,
  span: { openStart: number; openEnd: number; closeStart: number; closeEnd: number },
  selection: EditorSelection
): TextFormattingEdit {
  const inside = content.slice(span.openEnd, span.closeStart);
  const stripPadding = inside.length >= 2 && inside.startsWith(' ') && inside.endsWith(' ') && inside.trim().length > 0;
  return unwrapSpan(
    content,
    stripPadding
      ? {
          openStart: span.openStart,
          openEnd: span.openEnd + 1,
          closeStart: span.closeStart - 1,
          closeEnd: span.closeEnd
        }
      : span,
    selection
  );
}

function applyMarkdownLink(content: string, selection: EditorSelection): TextFormattingEdit {
  if (selection.start === selection.end) {
    const caret = selection.start;
    if (content.slice(caret - 1, caret + 6) === '[](url)') {
      return {
        content: content.slice(0, caret - 1) + content.slice(caret + 6),
        selection: { start: caret - 1, end: caret - 1 }
      };
    }

    const urlRange = getWordRangeAtCaret(content, caret, urlCharRegex);
    if (urlRange && urlPatternRegex.test(content.slice(urlRange.start, urlRange.end))) {
      const url = content.slice(urlRange.start, urlRange.end);
      return {
        content: `${content.slice(0, urlRange.start)}[](${url})${content.slice(urlRange.end)}`,
        selection: { start: urlRange.start + 1, end: urlRange.start + 1 }
      };
    }

    const word = getWordRangeAtCaret(content, caret);
    if (word) {
      const label = content.slice(word.start, word.end);
      const urlStart = word.start + label.length + 3;
      return {
        content: `${content.slice(0, word.start)}[${label}](url)${content.slice(word.end)}`,
        selection: { start: urlStart, end: urlStart + 3 }
      };
    }

    return {
      content: `${content.slice(0, caret)}[](url)${content.slice(caret)}`,
      selection: { start: caret + 1, end: caret + 1 }
    };
  }

  const bounds = trimSelectionHorizontalWhitespace(content, selection.start, selection.end);
  const text = content.slice(bounds.start, bounds.end);
  if (!text) {
    return {
      content: `${content.slice(0, selection.start)}[](url)${content.slice(selection.end)}`,
      selection: { start: selection.start + 1, end: selection.start + 1 }
    };
  }

  if (urlPatternRegex.test(text)) {
    return {
      content: `${content.slice(0, bounds.start)}[](${text})${content.slice(bounds.end)}`,
      selection: { start: bounds.start + 1, end: bounds.start + 1 }
    };
  }

  const urlStart = bounds.start + text.length + 3;
  return {
    content: `${content.slice(0, bounds.start)}[${text}](url)${content.slice(bounds.end)}`,
    selection: { start: urlStart, end: urlStart + 3 }
  };
}

function getSelectedLineSlices(content: string, selection: EditorSelection): {
  blockStart: number;
  blockEnd: number;
  lines: LineSlice[];
} {
  const blockStart = getLineStartOffset(content, selection.start);
  const adjustedEnd = selection.end > selection.start && content[selection.end - 1] === '\n'
    ? selection.end - 1
    : selection.end;
  const blockEnd = getLineEndOffset(content, adjustedEnd);

  const lines: LineSlice[] = [];
  let cursor = blockStart;
  while (true) {
    const lineEnd = getLineEndOffset(content, cursor);
    const boundedEnd = Math.min(lineEnd, blockEnd);
    const nextStart = boundedEnd < blockEnd ? getNextLineStartOffset(content, boundedEnd) : null;
    lines.push({
      start: cursor,
      end: boundedEnd,
      ending: nextStart !== null ? content.slice(boundedEnd, nextStart) : '',
      text: content.slice(cursor, boundedEnd)
    });
    if (nextStart === null || nextStart > blockEnd) break;
    cursor = nextStart;
  }
  return { blockStart, blockEnd, lines };
}

function applyPerLineTransform(
  content: string,
  selection: EditorSelection,
  transform: (lines: LineSlice[]) => Array<{ text: string; mapRelativeOffset: (offset: number) => number }> | null
): TextFormattingEdit | null {
  const { blockStart, blockEnd, lines } = getSelectedLineSlices(content, selection);
  const results = transform(lines);
  if (!results || results.length !== lines.length) return null;

  const moveFromLineStart = selection.start === selection.end;
  let startDelta = 0;
  let endDelta = 0;
  let changed = false;
  let rebuilt = '';

  const offsetDelta = (offset: number, line: LineSlice, nextText: string, mapRelative: (rel: number) => number) => {
    if (offset < line.start) return 0;
    if (offset === line.start && !moveFromLineStart) return 0;
    const totalDelta = nextText.length - line.text.length;
    if (offset >= line.end) return totalDelta;
    const rel = offset - line.start;
    return mapRelative(rel) - rel;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const result = results[i];
    if (result.text !== line.text) {
      changed = true;
      startDelta += offsetDelta(selection.start, line, result.text, result.mapRelativeOffset);
      endDelta += offsetDelta(selection.end, line, result.text, result.mapRelativeOffset);
    }
    rebuilt += result.text + line.ending;
  }

  if (!changed) return null;
  return {
    content: `${content.slice(0, blockStart)}${rebuilt}${content.slice(blockEnd)}`,
    selection: withDirection(selection.start + startDelta, selection.end + endDelta, selection.direction)
  };
}

function mapPrefixReplacement(oldPrefixLen: number, newPrefixLen: number, preserveBefore = 0) {
  return (offset: number): number => {
    if (offset <= preserveBefore) return offset;
    if (offset < oldPrefixLen) return preserveBefore + Math.min(offset - preserveBefore, newPrefixLen - preserveBefore);
    return newPrefixLen + (offset - oldPrefixLen);
  };
}

function toggleMarkdownHeading(
  content: string,
  selection: EditorSelection,
  targetLevel: number,
  options: TextFormattingOptions
): TextFormattingEdit | null {
  return applyPerLineTransform(content, selection, (lines) => {
    const singleLine = lines.length === 1;
    const candidates = lines.filter((line) =>
      !(options.isLineFencedCode?.(line.start)) && (singleLine || line.text.trim().length > 0)
    );
    if (candidates.length === 0) return null;

    const headingRegex = /^([ \t]{0,3})(#{1,6})([ \t]+)(.*)$/u;
    const allMatchTarget = targetLevel > 0 && candidates.every((line) => {
      const match = line.text.match(headingRegex);
      return match && match[2]?.length === targetLevel;
    });
    const effectiveLevel = allMatchTarget ? 0 : targetLevel;

    return lines.map((line) => {
      if (options.isLineFencedCode?.(line.start) || (!singleLine && line.text.trim().length === 0)) {
        return { text: line.text, mapRelativeOffset: (offset) => offset };
      }

      const match = line.text.match(headingRegex);
      if (effectiveLevel === 0) {
        if (!match) return { text: line.text, mapRelativeOffset: (offset) => offset };
        const indent = match[1] ?? '';
        const oldPrefixLen = indent.length + (match[2]?.length ?? 0) + (match[3]?.length ?? 0);
        return {
          text: `${indent}${match[4] ?? ''}`,
          mapRelativeOffset: mapPrefixReplacement(oldPrefixLen, indent.length, indent.length)
        };
      }

      const hashes = '#'.repeat(effectiveLevel);
      if (match) {
        const indent = match[1] ?? '';
        const oldPrefixLen = indent.length + (match[2]?.length ?? 0) + (match[3]?.length ?? 0);
        const newPrefix = `${indent}${hashes} `;
        return {
          text: `${newPrefix}${match[4] ?? ''}`,
          mapRelativeOffset: mapPrefixReplacement(oldPrefixLen, newPrefix.length, indent.length)
        };
      }

      const leading = line.text.match(/^[ \t]*/u)?.[0] ?? '';
      const keptIndent = leading.length <= 3 && !leading.includes('\t') ? leading : '';
      const newPrefix = `${keptIndent}${hashes} `;
      return {
        text: `${newPrefix}${line.text.slice(leading.length)}`,
        mapRelativeOffset: mapPrefixReplacement(leading.length, newPrefix.length, keptIndent.length)
      };
    });
  });
}

function toggleMarkdownBlockquote(
  content: string,
  selection: EditorSelection,
  options: TextFormattingOptions
): TextFormattingEdit | null {
  return applyPerLineTransform(content, selection, (lines) => {
    const singleLine = lines.length === 1;
    const candidates = lines.filter((line) => !(options.isLineFencedCode?.(line.start)));
    if (candidates.length === 0) return null;

    const quoteRegex = /^([ \t]{0,3})(>[ \t]?)/u;
    const activeLines = singleLine ? candidates : candidates.filter((line) => line.text.trim().length > 0);
    const shouldUnquote = activeLines.length > 0 && activeLines.every((line) => quoteRegex.test(line.text));

    return lines.map((line) => {
      if (options.isLineFencedCode?.(line.start)) {
        return { text: line.text, mapRelativeOffset: (offset) => offset };
      }

      const match = line.text.match(quoteRegex);
      if (shouldUnquote) {
        if (!match) return { text: line.text, mapRelativeOffset: (offset) => offset };
        const indent = match[1] ?? '';
        const markerLen = match[2]?.length ?? 0;
        return {
          text: `${indent}${line.text.slice(indent.length + markerLen)}`,
          mapRelativeOffset: mapPrefixReplacement(indent.length + markerLen, indent.length, indent.length)
        };
      }

      if (!singleLine && line.text.trim().length === 0) {
        return {
          text: '>',
          mapRelativeOffset: mapPrefixReplacement(line.text.length, 1, 0)
        };
      }

      return {
        text: `> ${line.text}`,
        mapRelativeOffset: mapPrefixReplacement(0, 2, 0)
      };
    });
  });
}

function toggleListPrefix(
  content: string,
  selection: EditorSelection,
  mode: 'ordered-list' | 'unordered-list' | 'checkbox-list',
  options: TextFormattingOptions
): TextFormattingEdit | null {
  const tabSize = options.tabSize ?? 4;
  const firstLineStart = getLineStartOffset(content, selection.start);

  const edit = applyPerLineTransform(content, selection, (lines) => {
    const singleLine = lines.length === 1;
    const candidates = lines.filter((line) =>
      !(options.isLineFencedCode?.(line.start)) && (singleLine || line.text.trim().length > 0)
    );
    if (candidates.length === 0) return null;

    const classify = (lineText: string) => {
      const checkbox = getCheckboxMarkerAtStart(lineText);
      if (checkbox) {
        return {
          kind: 'checkbox-list' as const,
          indent: checkbox.indent,
          prefixLen: checkbox.indent.length + checkbox.prefix.length
        };
      }
      const list = getListMarkerAtStart(lineText);
      if (list) {
        return {
          kind: list.separator === 'unordered' ? ('unordered-list' as const) : ('ordered-list' as const),
          indent: list.indent,
          prefixLen: list.indent.length + list.marker.length
        };
      }
      const indent = lineText.match(/^[ \t]*/u)?.[0] ?? '';
      return { kind: 'plain' as const, indent, prefixLen: indent.length };
    };

    const shouldRemove = candidates.every((line) => classify(line.text).kind === mode);

    // 순서 목록 적용 시 바로 위 같은 들여쓰기에 이어지는 순서 목록이 있으면 번호를 이어받는다.
    let nextOrderedLabel = '1';
    let orderedSeparator: 'dot' | 'right-parenthesis' | 'parentheses' = 'dot';
    if (!shouldRemove && mode === 'ordered-list') {
      const firstInfo = classify(candidates[0].text);
      let indentCols = 0;
      for (const ch of firstInfo.indent) {
        indentCols += ch === '\t' ? tabSize - (indentCols % tabSize) : 1;
      }
      const prev = findPreviousConnectedListMarker(content, firstLineStart, indentCols, {
        tabSize,
        orderedOnly: true,
        isLineFencedCode: options.isLineFencedCode
      });
      if (prev && prev.marker.separator !== 'unordered') {
        const prevPrev = findPreviousConnectedListMarker(content, prev.lineStart, indentCols, {
          tabSize,
          separator: prev.marker.separator,
          orderedOnly: true,
          isLineFencedCode: options.isLineFencedCode
        });
        const continued = getNextListMarkerLabel(prev.marker.label, prevPrev?.marker.label ?? null);
        if (continued) {
          nextOrderedLabel = continued;
          orderedSeparator = prev.marker.separator;
        }
      }
    }

    let prevAssignedLabel: string | null = null;
    return lines.map((line) => {
      if (options.isLineFencedCode?.(line.start) || (!singleLine && line.text.trim().length === 0)) {
        return { text: line.text, mapRelativeOffset: (offset) => offset };
      }

      const info = classify(line.text);
      if (shouldRemove) {
        return {
          text: `${info.indent}${line.text.slice(info.prefixLen)}`,
          mapRelativeOffset: mapPrefixReplacement(info.prefixLen, info.indent.length, info.indent.length)
        };
      }

      if (mode === 'checkbox-list' && info.kind === 'checkbox-list') {
        return { text: line.text, mapRelativeOffset: (offset) => offset };
      }

      let markerText: string;
      if (mode === 'unordered-list') {
        markerText = '- ';
      } else if (mode === 'checkbox-list') {
        markerText = '[] ';
      } else {
        markerText = formatListMarker(nextOrderedLabel, orderedSeparator, ' ');
        const computedNext = getNextListMarkerLabel(nextOrderedLabel, prevAssignedLabel);
        prevAssignedLabel = nextOrderedLabel;
        if (computedNext) nextOrderedLabel = computedNext;
      }

      const newPrefix = `${info.indent}${markerText}`;
      return {
        text: `${newPrefix}${line.text.slice(info.prefixLen)}`,
        mapRelativeOffset: mapPrefixReplacement(info.prefixLen, newPrefix.length, info.indent.length)
      };
    });
  });

  if (!edit) return null;

  if (mode === 'ordered-list') {
    const adjustedEnd = edit.selection.end > edit.selection.start && edit.content[edit.selection.end - 1] === '\n'
      ? edit.selection.end - 1
      : edit.selection.end;
    const lastLineStart = getLineStartOffset(edit.content, adjustedEnd);
    const aligned = alignFollowingOrderedListSequence(
      edit.content,
      lastLineStart,
      tabSize,
      options.isLineFencedCode
    );
    if (aligned !== edit.content) {
      return { content: aligned, selection: edit.selection };
    }
  }

  const change = getTextChange(content, edit.content);
  if (!change) return edit;
  return syncOrderedListsAfterEdit(content, edit.content, edit.selection, {
    change,
    tabSize,
    isLineFencedCode: options.isLineFencedCode,
    isBeforeLineFencedCode: options.isLineFencedCode
  }) ?? edit;
}

function toggleComment(
  content: string,
  selection: EditorSelection,
  options: TextFormattingOptions
): TextFormattingEdit | null {
  const syntax = options.commentSyntax;
  if (!syntax) return null;

  if (syntax.line && syntax.line.length > 0) {
    const primaryMarker = syntax.line[0].marker;
    const allMarkers = syntax.line.map((rule) => rule.marker);

    return applyPerLineTransform(content, selection, (lines) => {
      const singleLine = lines.length === 1;
      const targets = lines.filter((line) =>
        !(options.isLineFencedCode?.(line.start)) && (singleLine || line.text.trim().length > 0)
      );
      if (targets.length === 0) return null;

      const findLineMarker = (lineText: string): { indentLen: number; markerLen: number; spaceLen: number } | null => {
        const leading = lineText.match(/^[ \t]*/u)?.[0] ?? '';
        const rest = lineText.slice(leading.length);
        for (const marker of allMarkers) {
          if (rest.startsWith(marker)) {
            const spaceLen = rest[marker.length] === ' ' ? 1 : 0;
            return { indentLen: leading.length, markerLen: marker.length, spaceLen };
          }
        }
        return null;
      };

      const shouldUncomment = targets.every((line) => findLineMarker(line.text) !== null);
      let minIndent = Number.POSITIVE_INFINITY;
      if (!shouldUncomment) {
        for (const line of targets) {
          const leadingLen = (line.text.match(/^[ \t]*/u)?.[0] ?? '').length;
          minIndent = Math.min(minIndent, leadingLen);
        }
        if (!Number.isFinite(minIndent)) minIndent = 0;
      }

      return lines.map((line) => {
        if (options.isLineFencedCode?.(line.start) || (!singleLine && line.text.trim().length === 0)) {
          return { text: line.text, mapRelativeOffset: (offset) => offset };
        }

        if (shouldUncomment) {
          const found = findLineMarker(line.text);
          if (!found) return { text: line.text, mapRelativeOffset: (offset) => offset };
          const removeEnd = found.indentLen + found.markerLen + found.spaceLen;
          return {
            text: `${line.text.slice(0, found.indentLen)}${line.text.slice(removeEnd)}`,
            mapRelativeOffset: mapPrefixReplacement(removeEnd, found.indentLen, found.indentLen)
          };
        }

        const insertAt = Math.min(minIndent, line.text.length);
        const prefix = `${primaryMarker} `;
        return {
          text: `${line.text.slice(0, insertAt)}${prefix}${line.text.slice(insertAt)}`,
          mapRelativeOffset: mapPrefixReplacement(insertAt, insertAt + prefix.length, insertAt)
        };
      });
    });
  }

  if (syntax.block && syntax.block.length > 0) {
    const blockRule = syntax.block[0];
    const spaced: WrapperPair = {
      open: `${blockRule.start} `,
      close: ` ${blockRule.end}`,
      caseInsensitive: blockRule.caseInsensitive
    };
    const tight: WrapperPair = {
      open: blockRule.start,
      close: blockRule.end,
      caseInsensitive: blockRule.caseInsensitive
    };

    if (selection.start === selection.end) {
      const caret = selection.start;
      if (options.isLineFencedCode?.(getLineStartOffset(content, caret))) return null;

      const emptyOuter = findOuterMatchingPair(content, caret, caret, [spaced, tight], []);
      if (emptyOuter) return unwrapSpan(content, emptyOuter, selection);

      const lineStart = getLineStartOffset(content, caret);
      const lineEnd = getLineEndOffset(content, caret);
      const lineText = content.slice(lineStart, lineEnd);
      const leadingLen = (lineText.match(/^[ \t]*/u)?.[0] ?? '').length;
      const bodyStart = lineStart + leadingLen;
      const bodyText = lineText.slice(leadingLen);

      if (!bodyText.trim()) {
        return {
          content: `${content.slice(0, caret)}${spaced.open}${spaced.close}${content.slice(caret)}`,
          selection: { start: caret + spaced.open.length, end: caret + spaced.open.length }
        };
      }

      const trimmedEnd = lineStart + lineText.trimEnd().length;
      const bodySlice = content.slice(bodyStart, trimmedEnd);
      const matchedUnwrap = [spaced, tight].find((pair) => hasSingleOuterWrappedPair(bodySlice, pair));
      if (matchedUnwrap) {
        return unwrapSpan(
          content,
          {
            openStart: bodyStart,
            openEnd: bodyStart + matchedUnwrap.open.length,
            closeStart: trimmedEnd - matchedUnwrap.close.length,
            closeEnd: trimmedEnd
          },
          selection
        );
      }

      const nextContent =
        `${content.slice(0, bodyStart)}${spaced.open}${bodySlice}${spaced.close}${content.slice(trimmedEnd)}`;
      const nextCaret = caret < bodyStart
        ? caret
        : caret <= trimmedEnd
          ? caret + spaced.open.length
          : caret + spaced.open.length + spaced.close.length;
      return {
        content: nextContent,
        selection: { start: nextCaret, end: nextCaret }
      };
    }

    if (selectionTouchesBlockedLines(content, selection.start, selection.end, options, false)) return null;
    return togglePairedWrapper(content, selection, spaced, [tight], false);
  }

  return null;
}

export function applyTextFormattingEdit(
  content: string,
  selection: EditorSelection,
  command: TextFormattingCommand,
  options: TextFormattingOptions
): TextFormattingEdit | null {
  if (!isFormattingCommandSupportedForFormat(command, options.formatId, options.commentSyntax)) {
    return null;
  }

  const start = Math.max(0, Math.min(selection.start, content.length));
  const end = Math.max(start, Math.min(selection.end, content.length));
  const normalizedSelection = withDirection(start, end, selection.direction);

  switch (command) {
    case 'bold': {
      if (selectionTouchesBlockedLines(content, start, end, options, markupTagFormats.has(options.formatId))) {
        return null;
      }
      if (options.formatId === 'markdown') {
        return toggleMarkdownStarEmphasis(content, normalizedSelection, 'bold');
      }
      const alts: WrapperPair[] = options.formatId === 'xml'
        ? [{ open: '<strong>', close: '</strong>', caseInsensitive: true }]
        : [];
      return togglePairedWrapper(
        content,
        normalizedSelection,
        { open: '<b>', close: '</b>', caseInsensitive: true },
        alts
      );
    }

    case 'italic': {
      if (selectionTouchesBlockedLines(content, start, end, options, markupTagFormats.has(options.formatId))) {
        return null;
      }
      if (options.formatId === 'markdown') {
        return toggleMarkdownStarEmphasis(content, normalizedSelection, 'italic');
      }
      const alts: WrapperPair[] = options.formatId === 'xml'
        ? [{ open: '<em>', close: '</em>', caseInsensitive: true }]
        : [];
      return togglePairedWrapper(
        content,
        normalizedSelection,
        { open: '<i>', close: '</i>', caseInsensitive: true },
        alts
      );
    }

    case 'underline': {
      if (selectionTouchesBlockedLines(content, start, end, options, markupTagFormats.has(options.formatId))) {
        return null;
      }
      return togglePairedWrapper(
        content,
        normalizedSelection,
        { open: '<u>', close: '</u>', caseInsensitive: true }
      );
    }

    case 'strikethrough': {
      if (selectionTouchesBlockedLines(content, start, end, options, markupTagFormats.has(options.formatId))) {
        return null;
      }
      if (options.formatId === 'markdown') {
        return togglePairedWrapper(
          content,
          normalizedSelection,
          { open: '~~', close: '~~' },
          [
            { open: '<s>', close: '</s>', caseInsensitive: true },
            { open: '<del>', close: '</del>', caseInsensitive: true }
          ]
        );
      }
      const alts: WrapperPair[] = options.formatId === 'xml'
        ? [{ open: '<del>', close: '</del>', caseInsensitive: true }]
        : [];
      return togglePairedWrapper(
        content,
        normalizedSelection,
        { open: '<s>', close: '</s>', caseInsensitive: true },
        alts
      );
    }

    case 'inline-code': {
      if (selectionTouchesBlockedLines(content, start, end, options, false)) return null;
      if (options.formatId === 'xml') {
        return togglePairedWrapper(
          content,
          normalizedSelection,
          { open: '<code>', close: '</code>', caseInsensitive: true },
          [],
          false
        );
      }
      return toggleBacktickInlineCode(content, normalizedSelection);
    }

    case 'link': {
      if (selectionTouchesBlockedLines(content, start, end, options, false)) return null;
      return applyMarkdownLink(content, normalizedSelection);
    }

    case 'heading-clear':
      return toggleMarkdownHeading(content, normalizedSelection, 0, options);
    case 'heading-1':
      return toggleMarkdownHeading(content, normalizedSelection, 1, options);
    case 'heading-2':
      return toggleMarkdownHeading(content, normalizedSelection, 2, options);
    case 'heading-3':
      return toggleMarkdownHeading(content, normalizedSelection, 3, options);
    case 'heading-4':
      return toggleMarkdownHeading(content, normalizedSelection, 4, options);
    case 'heading-5':
      return toggleMarkdownHeading(content, normalizedSelection, 5, options);
    case 'heading-6':
      return toggleMarkdownHeading(content, normalizedSelection, 6, options);

    case 'blockquote':
      return toggleMarkdownBlockquote(content, normalizedSelection, options);

    case 'ordered-list':
    case 'unordered-list':
    case 'checkbox-list':
      return toggleListPrefix(content, normalizedSelection, command, options);

    case 'comment':
      return toggleComment(content, normalizedSelection, options);
  }
}
