import type { EditorSelection, EditorSnapshot } from './editor-undo';
import type { MarkdownRichBlock } from './markdown-rich-text';
import { getMarkdownEditIndex, type RenderEditRegion } from './render-edit-model';
import type { InlineCodeRange } from './markdown-source-renderer';
import type { TextChange } from './text-change';

/** 화면 밖 블록도 공용 표시 문자 인덱스로 삭제한다. */
export function getMarkdownDeletionRange(region: MarkdownRichBlock, offset: number, direction: -1 | 1,
  showHeadingMarkers = false): EditorSelection | null {
  return getMarkdownEditIndex(region, showHeadingMarkers).deletion(offset, direction);
}

/** 브라우저가 교체한 범위의 숨긴 서식을 복원하되 실제 선택 의도를 유지한다. */
export function repairMarkdownInput(before: EditorSnapshot, after: EditorSnapshot, change: TextChange | null,
  regions: MarkdownRichBlock[], showHeadingMarkers = false): EditorSnapshot {
  if (!change?.beforeText) return after;
  // 최소 차이는 전체 선택 교체의 공통 접두부/접미부를 제외하므로 선택 범위를 우선한다.
  const selection = before.selection.start < before.selection.end
    && before.selection.start <= change.rangeStart
    && before.selection.end >= change.rangeStart + change.beforeText.length
    ? before.selection
    : { start: change.rangeStart, end: change.rangeStart + change.beforeText.length };
  const replacementEnd = selection.end + change.afterText.length - change.beforeText.length;
  const safe = replaceMarkdownSelection(before.content, selection,
    after.content.slice(selection.start, replacementEnd), regions, showHeadingMarkers);
  return safe.content === after.content ? after : safe;
}

/** 코드 전체를 선택해서 지울 때만 양쪽의 숨은 표식까지 삭제 범위로 넓힌다. */
export function deleteRenderedSelection(content: string, selection: EditorSelection,
  regions: MarkdownRichBlock[], showHeadingMarkers: boolean,
  modelAt: (offset: number) => RenderEditRegion | null): EditorSnapshot {
  let { start, end } = selection;
  if (start === 0 && end === content.length) return { content: '', selection: { start: 0, end: 0 } };
  const keep: EditorSelection[] = [];
  const first = modelAt(start);
  const last = first && end <= first.end ? first : modelAt(end);
  for (const model of first === last ? [first] : [first, last]) {
    if (!model) continue;
    for (const code of model.index.mapped.inlineCodeRanges ?? []) {
      const left = model.start + code.start, right = model.start + code.end;
      if (end <= left || start >= right) continue;
      if (coversCodeBody(selection, code, model.start)) {
        start = Math.min(start, left);
        end = Math.max(end, right);
      } else if (!regions.some(region => region.start <= left && region.end >= right)) {
        // 일반 줄에는 문단의 숨은 문법 복원 경로가 없다. 선택이 가로지른 한쪽 표식만 남긴다.
        const bodyStart = model.start + code.bodyStart, bodyEnd = model.start + code.bodyEnd;
        if (start <= left && end >= bodyStart) keep.push({ start: left, end: bodyStart });
        if (start <= bodyEnd && end >= right) keep.push({ start: bodyEnd, end: right });
      }
    }
  }
  return replaceMarkdownSelection(content, { start, end }, '', regions, showHeadingMarkers, keep);
}

function coversCodeBody(selection: EditorSelection, code: InlineCodeRange, base: number): boolean {
  return code.bodyEnd > code.bodyStart && selection.start <= base + code.bodyStart && selection.end >= base + code.bodyEnd;
}

/** 선택한 표시 문자만 교체한다. 선택 밖의 서식과 원문은 그대로 둔다. */
export function replaceMarkdownSelection(content: string, selection: EditorSelection, text: string,
  regions: MarkdownRichBlock[], showHeadingMarkers = false, keep: EditorSelection[] = []): EditorSnapshot {
  const { start, end } = selection;
  for (const region of regions) {
    const blockStart = region.listChunk?.listStart ?? region.start;
    const blockEnd = region.listChunk?.listEnd ?? region.end;
    if (region.end <= start || region.start >= end || start <= blockStart && end >= blockEnd) continue;
    let mapped;
    try { mapped = getMarkdownEditIndex(region, showHeadingMarkers).mapped; }
    catch { continue; } // 원문 대체 표시와 동일하게 편집한다.
    const visible = mapped.maps.flatMap(offsets => offsets.slice(0, -1).flatMap((offset, i) =>
      offsets[i + 1] > offset ? [{ start: region.start + offset, end: region.start + offsets[i + 1] }] : []));
    if (!text) {
      for (const code of mapped.inlineCodeRanges ?? []) {
        if (start <= region.start + code.start && end >= region.start + code.end) {
          visible.push({ start: region.start + code.start, end: region.start + code.end });
        }
      }
    }
    visible.sort((a, b) => a.start - b.start);
    let cursor = Math.max(start, region.start);
    const limit = Math.min(end, region.end);
    for (const range of visible) {
      if (range.end <= cursor || range.start >= limit) continue;
      if (range.start > cursor) keep.push({ start: cursor, end: range.start });
      cursor = Math.max(cursor, Math.min(limit, range.end));
    }
    if (cursor < limit) keep.push({ start: cursor, end: limit });
  }
  let result = content.slice(0, start) + text;
  for (const range of keep.sort((a, b) => a.start - b.start)) {
    const syntax = content.slice(range.start, range.end);
    // Markdown의 일반 줄바꿈/여백은 감싸는 서식이 아니다.
    if (syntax.trim()) result += syntax;
  }
  result += content.slice(end);
  return { content: result, selection: { start: start + text.length, end: start + text.length } };
}
