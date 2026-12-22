export interface MarkdownHeadingSpaceEdit {
  content: string;
  selection: { start: number; end: number };
}

export interface MarkdownHeadingSpaceEditOptions {
  leadingHiddenSyntaxEnd?: number;
}

function getLineBounds(content: string, offset: number): { start: number; end: number } {
  const start = content.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  const lineBreak = content.indexOf('\n', offset);
  const end = lineBreak === -1
    ? content.length
    : lineBreak > 0 && content[lineBreak - 1] === '\r'
      ? lineBreak - 1
      : lineBreak;
  return { start, end };
}

export function canInsertMarkdownHeadingReplacementMarker(content: string, caret: number): boolean {
  if (caret < 0 || caret > content.length) return false;

  const line = getLineBounds(content, caret);
  return /^[ \t]{0,3}#{0,5}$/u.test(content.slice(line.start, caret))
    && /^[ \t]{0,3}#{1,6}[ \t]+/u.test(content.slice(caret, line.end));
}

export function getMarkdownHeadingSpaceEdit(
  content: string,
  caret: number,
  options?: MarkdownHeadingSpaceEditOptions
): MarkdownHeadingSpaceEdit | null {
  if (caret <= 0 || caret > content.length) return null;

  const line = getLineBounds(content, caret);
  const beforeCaret = content.slice(line.start, caret);
  const newMarker = beforeCaret.match(/^([ \t]{0,3})(#{1,6})$/u);
  if (newMarker) {
    const existingMarker = content.slice(caret, line.end).match(/^[ \t]{0,3}#{1,6}[ \t]+/u);
    const replacementEnd = caret + (existingMarker?.[0].length ?? 0);
    const replacement = `${newMarker[1] ?? ''}${newMarker[2] ?? ''} `;
    const nextCaret = line.start + replacement.length;

    return {
      content: `${content.slice(0, line.start)}${replacement}${content.slice(replacementEnd)}`,
      selection: { start: nextCaret, end: nextCaret }
    };
  }

  const afterExistingMarker = beforeCaret.match(/^([ \t]{0,3})#{1,6}[ \t]+(#{1,6})$/u);
  if (afterExistingMarker) {
    const replacement = `${afterExistingMarker[1] ?? ''}${afterExistingMarker[2] ?? ''} `;
    const nextCaret = line.start + replacement.length;

    return {
      content: `${content.slice(0, line.start)}${replacement}${content.slice(caret)}`,
      selection: { start: nextCaret, end: nextCaret }
    };
  }

  const leadingHiddenSyntaxEnd = options?.leadingHiddenSyntaxEnd;
  if (
    leadingHiddenSyntaxEnd !== undefined
    && leadingHiddenSyntaxEnd > line.start
    && leadingHiddenSyntaxEnd < caret
  ) {
    const existingPrefix = beforeCaret.match(/^([ \t]{0,3})#{1,6}[ \t]+/u);
    const trailingHashes = beforeCaret.match(/(#{1,6})$/u);
    if (existingPrefix && trailingHashes) {
      const markerEnd = line.start + existingPrefix[0].length;
      const hashesStart = caret - trailingHashes[1].length;
      if (hashesStart === leadingHiddenSyntaxEnd && hashesStart > markerEnd) {
        const middleSyntax = content.slice(markerEnd, hashesStart);
        if (!middleSyntax.includes('`')) {
          const replacement = `${existingPrefix[1] ?? ''}${trailingHashes[1]} ${middleSyntax}`;
          const nextCaret = line.start + replacement.length;

          return {
            content: `${content.slice(0, line.start)}${replacement}${content.slice(caret)}`,
            selection: { start: nextCaret, end: nextCaret }
          };
        }
      }
    }
  }

  return null;
}
