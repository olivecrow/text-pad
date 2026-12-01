import { expect, test } from '@playwright/test';

/** @param {import('@playwright/test').Locator} line @param {string} targetText */
async function measureVisibleTextRects(line, targetText) {
  return line.evaluate((root, target) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const results = [];
    let current = walker.nextNode();
    while (current) {
      const hidden = Boolean(current.parentElement?.closest('.hl-syntax-hidden'));
      const value = current.textContent ?? '';
      if (!hidden && value === target) {
        const range = document.createRange();
        range.setStart(current, 0);
        range.setEnd(current, value.length);
        const rect = range.getBoundingClientRect();
        results.push({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height });
      }
      current = walker.nextNode();
    }
    return results;
  }, targetText);
}

/** @param {import('@playwright/test').Locator} editor @param {number} offset */
async function setCaret(editor, offset) {
  await editor.focus();
  await editor.evaluate((el, pos) => {
    const input = /** @type {HTMLTextAreaElement} */ (el);
    input.setSelectionRange(pos, pos);
    input.dispatchEvent(new Event('select', { bubbles: true }));
  }, offset);
  await expect.poll(() => editor.evaluate(el => {
    const input = /** @type {HTMLTextAreaElement} */ (el);
    return [input.selectionStart, input.selectionEnd];
  })).toEqual([offset, offset]);
}

test('인라인 서식 숨김 기호는 가로 간격을 남기지 않고 텍스트가 빈틈없이 붙어 표시된다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');
  const line = page.locator('.backdrop-line[data-line-index="0"]');

  for (const { source, selector, inner } of [
    { source: 'aaaaaaaaaaa**bold**aaaaaaaaaaa', selector: '.hl-strong', inner: 'bold' },
    { source: 'aaaaaaaaaaa*italic*aaaaaaaaaaa', selector: '.hl-emphasis', inner: 'italic' },
    { source: 'aaaaaaaaaaa~~strike~~aaaaaaaaaaa', selector: '.hl-strike', inner: 'strike' },
    { source: 'aaaaaaaaaaa***both***aaaaaaaaaaa', selector: '.hl-strong', inner: 'both' },
    { source: 'aaaaaaaaaaa`code`aaaaaaaaaaa', selector: '.hl-code', inner: 'code' }
  ]) {
    await editor.fill(source);
    await expect(line.locator(selector)).toContainText(inner);

    const hiddenWidths = await line.locator('.hl-syntax-hidden').evaluateAll(elements =>
      elements.map(el => el.getBoundingClientRect().width)
    );
    expect(hiddenWidths.length, source).toBeGreaterThanOrEqual(2);
    for (const width of hiddenWidths) {
      expect(width, source).toBeLessThan(0.5);
    }

    const outerRects = await measureVisibleTextRects(line, 'aaaaaaaaaaa');
    const innerRects = await measureVisibleTextRects(line, inner);
    expect(outerRects, source).toHaveLength(2);
    expect(innerRects, source).toHaveLength(1);
    expect(Math.abs(innerRects[0].left - outerRects[0].right), `${source} left gap`).toBeLessThan(1);
    expect(Math.abs(outerRects[1].left - innerRects[0].right), `${source} right gap`).toBeLessThan(1);
  }
});

test('Ctrl+B로 단어 중간에 볼드를 적용해도 양옆 간격 없이 붙고 클릭·캐럿·편집이 정확하다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');
  const line = page.locator('.backdrop-line[data-line-index="0"]');
  const caret = page.locator('.steady-editor-caret');

  await editor.fill('aaaaaaaaaaaboldaaaaaaaaaaa');
  await editor.focus();
  await editor.evaluate(el => {
    const input = /** @type {HTMLTextAreaElement} */ (el);
    input.setSelectionRange(11, 15);
  });
  await editor.press('Control+b');
  await expect(editor).toHaveValue('aaaaaaaaaaa**bold**aaaaaaaaaaa');

  const outerRects = await measureVisibleTextRects(line, 'aaaaaaaaaaa');
  const boldRects = await measureVisibleTextRects(line, 'bold');
  expect(outerRects).toHaveLength(2);
  expect(boldRects).toHaveLength(1);
  expect(Math.abs(boldRects[0].left - outerRects[0].right)).toBeLessThan(1);
  expect(Math.abs(outerRects[1].left - boldRects[0].right)).toBeLessThan(1);

  // 숨김 기호 경계에서도 캐럿이 사라지지 않고 정상 높이와 위치를 유지한다.
  for (const offset of [0, 11, 13, 17, 19, 30]) {
    await setCaret(editor, offset);
    await expect(caret).toBeVisible();
    const box = await caret.boundingBox();
    expect(box, `offset ${offset}`).not.toBeNull();
    expect(box?.height ?? 0, `offset ${offset}`).toBeGreaterThanOrEqual(10);
  }

  // 볼드 뒤쪽 일반 텍스트를 클릭해 입력하면 정확한 원문 위치에 들어간다.
  const trailingPoint = await line.evaluate(root => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let seen = 0;
    let current = walker.nextNode();
    while (current) {
      if (!current.parentElement?.closest('.hl-syntax-hidden') && current.textContent === 'aaaaaaaaaaa') {
        seen += 1;
        if (seen === 2) {
          const range = document.createRange();
          range.setStart(current, 2);
          range.collapse(true);
          const rect = range.getBoundingClientRect();
          return { x: rect.left, y: rect.top + rect.height / 2 };
        }
      }
      current = walker.nextNode();
    }
    throw new Error('Missing trailing text node');
  });
  await page.mouse.click(trailingPoint.x, trailingPoint.y);
  await page.keyboard.insertText('X');
  await expect(editor).toHaveValue('aaaaaaaaaaa**bold**aaXaaaaaaaaa');
  await editor.press('Control+z');
  await expect(editor).toHaveValue('aaaaaaaaaaa**bold**aaaaaaaaaaa');

  // 단독 굵게 줄과 빈 제목 줄에서도 캐럿이 정상 표시된다.
  for (const { source, offset } of [
    { source: '**bold**', offset: 2 },
    { source: '**bold**', offset: 6 },
    { source: '# ', offset: 2 }
  ]) {
    await editor.fill(source);
    await setCaret(editor, offset);
    await expect(caret).toBeVisible();
    const box = await caret.boundingBox();
    expect(box?.height ?? 0, `${source}@${offset}`).toBeGreaterThanOrEqual(10);
  }

  // 숨김 제목 표식도 긴 제목 위쪽에 빈 표시 줄을 만들지 않고 본문 왼쪽에 맞춘다.
  await editor.fill('# Alpha\nAlpha');
  const headingRects = await measureVisibleTextRects(page.locator('.backdrop-line[data-line-index="0"]'), 'Alpha');
  const plainRects = await measureVisibleTextRects(page.locator('.backdrop-line[data-line-index="1"]'), 'Alpha');
  expect(Math.abs(headingRects[0].left - plainRects[0].left)).toBeLessThan(1);

  const longWord = 'A'.repeat(120);
  await editor.fill(`# ${longWord}`);
  const longHeadingLine = page.locator('.backdrop-line[data-line-index="0"]');
  const longHeadingMetrics = await longHeadingLine.evaluate((lineEl, word) => {
    const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT);
    let current = walker.nextNode();
    while (current) {
      if (!current.parentElement?.closest('.hl-syntax-hidden') && current.textContent === word) {
        const range = document.createRange();
        range.setStart(current, 0);
        range.setEnd(current, 1);
        const firstChar = range.getBoundingClientRect();
        const lineBox = lineEl.getBoundingClientRect();
        return { firstTop: firstChar.top, lineTop: lineBox.top, firstHeight: firstChar.height };
      }
      current = walker.nextNode();
    }
    throw new Error('Missing long heading word');
  }, longWord);
  expect(longHeadingMetrics.firstTop - longHeadingMetrics.lineTop).toBeLessThan(longHeadingMetrics.firstHeight);
});

test('연속 체크박스 줄에 볼드·기울임·취소선을 적용해도 체크박스 렌더링과 토글이 유지된다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');
  const checkboxes = page.locator('.hl-checkbox');

  await editor.fill('[] aaaaaaaaaaaboldaaaaaaaaaaa\n[] aaaaaaaaaaaboldaaaaaaaaaaa');
  await expect(checkboxes).toHaveCount(2);

  // 둘째 줄의 bold에 Ctrl+B를 적용해도 두 체크박스가 모두 유지되고 볼드가 빈틈없이 붙는다.
  await editor.focus();
  await editor.evaluate(el => {
    const input = /** @type {HTMLTextAreaElement} */ (el);
    const start = input.value.lastIndexOf('bold');
    input.setSelectionRange(start, start + 4);
  });
  await editor.press('Control+b');
  await expect(editor).toHaveValue('[] aaaaaaaaaaaboldaaaaaaaaaaa\n[] aaaaaaaaaaa**bold**aaaaaaaaaaa');
  await expect(page.locator('[data-markdown-rich]')).toHaveCount(0);
  await expect(checkboxes).toHaveCount(2);

  const secondLine = page.locator('.backdrop-line[data-line-index="1"]');
  const outerRects = await measureVisibleTextRects(secondLine, 'aaaaaaaaaaa');
  const boldRects = await measureVisibleTextRects(secondLine, 'bold');
  expect(boldRects).toHaveLength(1);
  expect(outerRects).toHaveLength(2);
  expect(Math.abs(boldRects[0].left - outerRects[0].right)).toBeLessThan(1);
  expect(Math.abs(outerRects[1].left - boldRects[0].right)).toBeLessThan(1);

  const secondBox = await checkboxes.nth(1).boundingBox();
  expect(secondBox).not.toBeNull();
  if (!secondBox) return;
  await page.mouse.click(secondBox.x + secondBox.width / 2, secondBox.y + secondBox.height / 2);
  await expect(editor).toHaveValue('[] aaaaaaaaaaaboldaaaaaaaaaaa\n[V] aaaaaaaaaaa**bold**aaaaaaaaaaa');
  await expect(checkboxes.nth(1)).toHaveClass(/hl-checkbox-checked/);

  await editor.press('Control+z');
  await expect(editor).toHaveValue('[] aaaaaaaaaaaboldaaaaaaaaaaa\n[] aaaaaaaaaaa**bold**aaaaaaaaaaa');
  await expect(checkboxes.nth(1)).not.toHaveClass(/hl-checkbox-checked/);

  // 기울임·취소선이 포함된 연속 체크박스도 체크박스를 유지하고 빈틈없이 표시한다.
  await editor.fill('[] aaa*italic*aaa\n[V] aaa~~strike~~aaa');
  await expect(page.locator('[data-markdown-rich]')).toHaveCount(0);
  await expect(checkboxes).toHaveCount(2);
  await expect(checkboxes.nth(1)).toHaveClass(/hl-checkbox-checked/);
});

test('밑줄·링크·여러 줄 강조가 포함된 복합 블록 안에서도 줄 시작 체크박스가 렌더링되고 토글된다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');
  const richCheckboxes = page.locator('.rich-content .hl-checkbox');

  const source = '[] aaaaaaaaaaa<u>under</u>aaaaaaaaaaa\n[V] check [docs](https://example.com)';
  await editor.fill(source);
  await expect(page.locator('.rich-content u')).toHaveText('under');
  await expect(page.locator('.rich-content a')).toHaveText('docs');
  await expect(richCheckboxes).toHaveCount(2);
  await expect(richCheckboxes.nth(0)).not.toHaveClass(/hl-checkbox-checked/);
  await expect(richCheckboxes.nth(1)).toHaveClass(/hl-checkbox-checked/);

  const firstBox = await richCheckboxes.nth(0).boundingBox();
  expect(firstBox).not.toBeNull();
  if (!firstBox) return;
  await page.mouse.click(firstBox.x + firstBox.width / 2, firstBox.y + firstBox.height / 2);
  await expect(editor).toHaveValue('[V] aaaaaaaaaaa<u>under</u>aaaaaaaaaaa\n[V] check [docs](https://example.com)');
  await expect(richCheckboxes.nth(0)).toHaveClass(/hl-checkbox-checked/);

  await editor.press('Control+z');
  await expect(editor).toHaveValue(source);
  await expect(richCheckboxes.nth(0)).not.toHaveClass(/hl-checkbox-checked/);

  // 여러 줄에 걸친 굵게 강조에서도 두 줄의 체크박스가 모두 유지된다.
  const crossLine = '[] **첫째\n[V] 둘째**';
  await editor.fill(crossLine);
  await expect(richCheckboxes).toHaveCount(2);
  const secondCross = await richCheckboxes.nth(1).boundingBox();
  expect(secondCross).not.toBeNull();
  if (!secondCross) return;
  await page.mouse.click(secondCross.x + secondCross.width / 2, secondCross.y + secondCross.height / 2);
  await expect(editor).toHaveValue('[] **첫째\n[] 둘째**');
  await editor.press('Control+z');
  await expect(editor).toHaveValue(crossLine);

  // 사용자 원문 HTML로 체크박스 속성을 위조할 수 없다.
  await editor.fill('<span class="hl-checkbox" data-rich-checkbox-start="0" data-rich-checkbox-end="2">[]</span> fake');
  await expect(page.locator('.rich-content .hl-checkbox')).toHaveCount(0);
});
