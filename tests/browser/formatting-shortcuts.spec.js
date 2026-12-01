import { expect, test } from '@playwright/test';

/** @param {import('@playwright/test').Locator} editor @param {number} start @param {number} [end] @param {'forward' | 'backward'} [direction] */
async function select(editor, start, end = start, direction = 'forward') {
  await editor.focus();
  await editor.evaluate(
    (element, range) => /** @type {HTMLTextAreaElement} */ (element).setSelectionRange(range.start, range.end, range.direction),
    { start, end, direction }
  );
}

/** @param {import('@playwright/test').Locator} editor */
const selection = (editor) => editor.evaluate((element) => {
  const input = /** @type {HTMLTextAreaElement} */ (element);
  return { start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection };
});

/** @param {import('@playwright/test').Page} page @param {string} label */
async function switchDocumentFormat(page, label) {
  await page.locator('.new-document-format-trigger').click();
  await page.locator('.new-document-format-button').filter({ hasText: new RegExp(`^${label}$`) }).click();
}

test('Markdown 인라인 서식 단축키(굵게·기울임·밑줄·취소선·코드·링크)와 토글·실행 취소가 동작한다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');
  await editor.fill('hello world');

  // Ctrl+B / Ctrl+I 독립 토글 및 역방향 선택 유지
  await select(editor, 0, 5, 'backward');
  await editor.press('Control+b');
  await expect(editor).toHaveValue('**hello** world');
  await expect(page.locator('.hl-strong')).toContainText('hello');
  await expect.poll(() => selection(editor)).toEqual({ start: 2, end: 7, direction: 'backward' });

  await editor.press('Control+i');
  await expect(editor).toHaveValue('***hello*** world');
  await expect(page.locator('.hl-emphasis')).toContainText('hello');
  await expect.poll(() => selection(editor)).toEqual({ start: 3, end: 8, direction: 'backward' });

  await editor.press('Control+b');
  await expect(editor).toHaveValue('*hello* world');
  await expect.poll(() => selection(editor)).toEqual({ start: 1, end: 6, direction: 'backward' });

  await editor.press('Control+i');
  await expect(editor).toHaveValue('hello world');
  await expect.poll(() => selection(editor)).toEqual({ start: 0, end: 5, direction: 'backward' });

  // Ctrl+U 밑줄, Ctrl+Shift+X 취소선, Ctrl+E 인라인 코드
  await editor.press('Control+u');
  await expect(editor).toHaveValue('<u>hello</u> world');
  await expect(page.locator('.rich-content u')).toHaveText('hello');
  await editor.press('Control+u');
  await expect(editor).toHaveValue('hello world');

  await editor.press('Control+Shift+x');
  await expect(editor).toHaveValue('~~hello~~ world');
  await expect(page.locator('.hl-strike')).toContainText('hello');
  await editor.press('Control+Shift+x');
  await expect(editor).toHaveValue('hello world');

  await editor.press('Control+e');
  await expect(editor).toHaveValue('`hello` world');
  await expect(page.locator('.hl-code')).toContainText('hello');
  await editor.press('Control+e');
  await expect(editor).toHaveValue('hello world');

  // Ctrl+K 링크 삽입: url이 자동 선택되어 바로 주소를 입력하고 Enter로 확정하면 링크로 표시된다.
  await editor.press('Control+k');
  await expect(editor).toHaveValue('[hello](url) world');
  await expect.poll(() => selection(editor)).toEqual({ start: 8, end: 11, direction: 'forward' });
  await page.keyboard.type('https://example.com');
  await expect(editor).toHaveValue('[hello](https://example.com) world');
  await editor.press('Enter');
  await expect(page.locator('.rich-content a')).toHaveText('hello');

  // 선택 교체('h')와 이어진 타이핑('ttps://example.com'), 링크 삽입(Ctrl+K)이 각각 정확히 실행 취소된다.
  await editor.press('Control+z');
  await expect(editor).toHaveValue('[hello](h) world');
  await editor.press('Control+z');
  await expect(editor).toHaveValue('[hello](url) world');
  await editor.press('Control+z');
  await expect(editor).toHaveValue('hello world');

  // 빈 위치에서 Ctrl+B 입력 후 바로 타이핑하면 굵게 적용된다.
  await editor.fill('');
  await select(editor, 0);
  await editor.press('Control+b');
  await expect(editor).toHaveValue('****');
  await expect.poll(() => selection(editor)).toEqual({ start: 2, end: 2, direction: 'forward' });
  await page.keyboard.type('bold');
  await expect(editor).toHaveValue('**bold**');
  await expect(page.locator('.hl-strong')).toContainText('bold');
});

test('Markdown 블록 서식 단축키(제목·인용·목록·체크박스·주석)가 동작한다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');
  await editor.fill('Heading');
  await select(editor, 7);

  await editor.press('Control+1');
  await expect(editor).toHaveValue('# Heading');
  await editor.press('Control+3');
  await expect(editor).toHaveValue('### Heading');
  await editor.press('Control+3');
  await expect(editor).toHaveValue('Heading');
  await editor.press('Control+2');
  await expect(editor).toHaveValue('## Heading');
  await editor.press('Control+0');
  await expect(editor).toHaveValue('Heading');

  await editor.press('Control+Shift+q');
  await expect(editor).toHaveValue('> Heading');
  await editor.press('Control+Shift+q');
  await expect(editor).toHaveValue('Heading');

  await editor.press('Control+Shift+7');
  await expect(editor).toHaveValue('1. Heading');
  await editor.press('Control+Shift+8');
  await expect(editor).toHaveValue('- Heading');
  await editor.press('Control+Shift+9');
  await expect(editor).toHaveValue('[] Heading');
  await editor.press('Control+Shift+9');
  await expect(editor).toHaveValue('Heading');

  await editor.press('Control+/');
  await expect(editor).toHaveValue('<!-- Heading -->');
  await editor.press('Control+/');
  await expect(editor).toHaveValue('Heading');
  await editor.press('Control+z');
  await expect(editor).toHaveValue('<!-- Heading -->');
});

test('문서 형식별로 맞는 서식과 주석 문법을 적용한다(SRT·WebVTT·XML·YAML·JSONC·Text·JSON)', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');

  // SRT 자막: 대사 줄에는 <b>/<i>/<u>/<s>, 시간 줄은 건드리지 않는다.
  await switchDocumentFormat(page, 'SRT');
  const srt = '1\n00:00:00,000 --> 00:00:02,000\n안녕하세요';
  await editor.fill(srt);
  await select(editor, srt.indexOf('안녕하세요'), srt.length);
  await editor.press('Control+b');
  await expect(editor).toHaveValue('1\n00:00:00,000 --> 00:00:02,000\n<b>안녕하세요</b>');
  await editor.press('Control+i');
  await expect(editor).toHaveValue('1\n00:00:00,000 --> 00:00:02,000\n<b><i>안녕하세요</i></b>');
  await editor.press('Control+b');
  await expect(editor).toHaveValue('1\n00:00:00,000 --> 00:00:02,000\n<i>안녕하세요</i>');
  await select(editor, 2, 14);
  await editor.press('Control+b');
  await expect(editor).toHaveValue('1\n00:00:00,000 --> 00:00:02,000\n<i>안녕하세요</i>');

  // XML: 태그 서식과 주석
  await editor.fill('');
  await switchDocumentFormat(page, 'XML');
  await editor.fill('<p>hello</p>');
  await select(editor, 3, 8);
  await editor.press('Control+b');
  await expect(editor).toHaveValue('<p><b>hello</b></p>');
  await editor.press('Control+b');
  await expect(editor).toHaveValue('<p>hello</p>');
  await editor.press('Control+e');
  await expect(editor).toHaveValue('<p><code>hello</code></p>');
  await editor.press('Control+e');
  await editor.press('Control+/');
  await expect(editor).toHaveValue('<p><!-- hello --></p>');

  // YAML: # 주석 토글
  await editor.fill('');
  await switchDocumentFormat(page, 'YAML');
  await editor.fill('name: text-pad\nmode: render');
  await select(editor, 0, 27);
  await editor.press('Control+/');
  await expect(editor).toHaveValue('# name: text-pad\n# mode: render');
  await editor.press('Control+/');
  await expect(editor).toHaveValue('name: text-pad\nmode: render');

  // JSONC: // 주석 토글
  await editor.fill('');
  await switchDocumentFormat(page, 'JSONC');
  await editor.fill('{\n  "a": 1\n}');
  await select(editor, 4);
  await editor.press('Control+/');
  await expect(editor).toHaveValue('{\n  // "a": 1\n}');
  await editor.press('Control+/');
  await expect(editor).toHaveValue('{\n  "a": 1\n}');

  // Text(일반 텍스트): 볼드는 적용하지 않고 코드·목록·체크박스만 적용한다.
  await editor.fill('');
  await switchDocumentFormat(page, 'Text');
  await editor.fill('plain item');
  await select(editor, 0, 5);
  await editor.press('Control+b');
  await expect(editor).toHaveValue('plain item');
  await editor.press('Control+e');
  await expect(editor).toHaveValue('`plain` item');
  await editor.press('Control+Shift+9');
  await expect(editor).toHaveValue('[] `plain` item');

  // JSON: 문법을 깨뜨리는 서식이나 주석을 넣지 않는다.
  await editor.fill('');
  await switchDocumentFormat(page, 'JSON');
  await editor.fill('{"a": 1}');
  await select(editor, 1, 4);
  await editor.press('Control+b');
  await editor.press('Control+/');
  await expect(editor).toHaveValue('{"a": 1}');
});

test('Markdown 표 셀, 원문 모드, 검색창 포커스 분리가 올바르게 동작한다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');

  // Markdown 표 셀 안에서 Ctrl+B로 볼드 적용 및 실행 취소
  const tableSource = '| 품목 | 수량 |\n| --- | --- |\n| 연필 | 2 |';
  await editor.fill(tableSource);
  const cell = page.locator('[data-table-row="1"][data-table-column="0"]');
  await cell.click();
  await cell.evaluate((element) => /** @type {HTMLTextAreaElement} */ (element).setSelectionRange(0, 2));
  await cell.press('Control+b');
  await expect(cell).toHaveValue('**연필**');
  await expect(editor).toHaveValue('| 품목 | 수량 |\n| --- | --- |\n| **연필** | 2 |');
  await cell.press('Control+z');
  await expect(editor).toHaveValue(tableSource);

  // 원문 모드에서도 명시적 서식 단축키(Ctrl+B)가 동작한다.
  await page.locator('.render-mode-toggle').click();
  await editor.fill('raw bold');
  await select(editor, 4, 8);
  await editor.press('Control+b');
  await expect(editor).toHaveValue('raw **bold**');

  // 검색창에 포커스가 있을 때는 본문 서식 단축키가 본문을 바꾸지 않는다.
  await editor.press('Control+f');
  const searchInput = page.locator('.document-search input');
  await expect(searchInput).toBeFocused();
  await searchInput.press('Control+b');
  await expect(editor).toHaveValue('raw **bold**');
});
