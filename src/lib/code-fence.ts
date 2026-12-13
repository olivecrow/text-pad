/** 표시와 편집이 같은 백틱 묶음을 여닫는 울타리로 해석한다. */
export function getCodeFenceLengthAtLineStart(line: string): number | null {
  return line.match(/^[ \t]*(`{3,})[^`]*$/u)?.[1].length ?? null;
}

export function isClosingCodeFence(line: string, openingFenceLength: number): boolean {
  const run = line.match(/^[ \t]*(`{3,})[ \t]*$/u)?.[1];
  return !!run && run.length >= openingFenceLength;
}
