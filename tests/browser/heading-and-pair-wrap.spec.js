import { expect, test } from '@playwright/test';

/** @param {import('@playwright/test').Locator} editor */
const getSelection = (editor) => editor.evaluate((element) => {
  const input = /** @type {HTMLTextAreaElement} */ (element);
  return {
    start: input.selectionStart,
    end: input.selectionEnd,
    direction: input.selectionDirection
  };
});

/** @param {import('@playwright/test').Page} page @param {string} text */
async function clickStartOfVisibleText(page, text) {
  const point = await page.evaluate((targetText) => {
    const rich = [...document.querySelectorAll('[data-rich-offsets]')].find(
      (el) => el.textContent === targetText
    );
    const node = rich?.firstChild ?? (() => {
      for (const content of document.querySelectorAll('.backdrop-line .line-content')) {
        const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
        let current = walker.nextNode();
        while (current) {
          if (
            current.textContent === targetText
            && !current.parentElement?.closest('.hl-syntax-hidden')
          ) {
            return current;
          }
          current = walker.nextNode();
        }
      }
      return null;
    })();
    if (!node) throw new Error(`Missing visible text: ${targetText}`);
    const range = document.createRange();
    range.setStart(node, 0);
    range.collapse(true);
    const rect = range.getBoundingClientRect();
    return { x: rect.x, y: rect.y + rect.height / 2 };
  }, text);
  await page.mouse.click(point.x, point.y);
}

test('Markdown 제목 표식 재입력으로 빈 제목과 기존 제목 단계를 변경한다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');

  // 빈 줄에서 ## + Space로 H2를 만든 뒤 즉시 ### + Space를 재입력해 H3로 바꾼다.
  await editor.click();
  await editor.press('#');
  await editor.press('#');
  await editor.press(' ');
  await expect(editor).toHaveValue('## ');
  await editor.press('#');
  await editor.press('#');
  await editor.press('#');
  await editor.press(' ');
  await expect(editor).toHaveValue('### ');
  await expect(page.locator('.markdown-heading-line')).toHaveCount(1);
  await expect(page.locator('.markdown-heading-line.markdown-heading-divider')).toHaveCount(0);

  // 기존 제목(표식 숨김) 본문 시작에서 ### + Space로 단계를 바꾸고 실행 취소·다시 실행한다.
  await editor.fill('## 제목');
  await expect(page.locator('.markdown-heading-line.markdown-heading-divider')).toHaveCount(1);
  await clickStartOfVisibleText(page, '제목');
  await editor.press('#');
  await editor.press('#');
  await editor.press('#');
  await editor.press(' ');
  await expect(editor).toHaveValue('### 제목');
  await expect(page.locator('.markdown-heading-line')).toHaveCount(1);
  await expect(page.locator('.markdown-heading-line.markdown-heading-divider')).toHaveCount(0);
  await editor.press('Control+z');
  await expect(editor).toHaveValue('## ###제목');
  await editor.press('Control+y');
  await expect(editor).toHaveValue('### 제목');

  // 다시 # + Space를 입력해 H1로 내린다.
  await editor.press('#');
  await editor.press(' ');
  await expect(editor).toHaveValue('# 제목');
  await expect(page.locator('.markdown-heading-line.markdown-heading-divider')).toHaveCount(1);

  // 굵은 글씨와 링크로 시작하는 제목에서도 인라인 서식을 유지한 채 단계를 바꾼다.
  await editor.fill('## **제목**');
  await clickStartOfVisibleText(page, '제목');
  await editor.press('#');
  await editor.press('#');
  await editor.press('#');
  await editor.press(' ');
  await expect(editor).toHaveValue('### **제목**');
  await expect(page.locator('.markdown-heading-line strong, .markdown-heading-line .hl-strong')).toHaveCount(1);

  await editor.fill('## [제목](https://example.com)');
  await expect(page.locator('.rich-content h2 a')).toHaveText('제목');
  await clickStartOfVisibleText(page, '제목');
  await editor.press('#');
  await editor.press('#');
  await editor.press('#');
  await editor.press(' ');
  await expect(editor).toHaveValue('### [제목](https://example.com)');
  await expect(page.locator('.rich-content h3 a')).toHaveText('제목');
});

test('제목 재입력은 7개 이상 해시, 코드 블록, 원문 모드를 가로채지 않는다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');

  await editor.fill('## 제목');
  await clickStartOfVisibleText(page, '제목');
  for (let i = 0; i < 7; i += 1) await editor.press('#');
  await editor.press(' ');
  await expect(editor).toHaveValue('## ####### 제목');

  await editor.fill('```md\n## code\n```');
  await editor.evaluate((el, offset) => {
    const input = /** @type {HTMLTextAreaElement} */ (el);
    input.focus();
    input.setSelectionRange(offset, offset);
  }, '```md\n## '.length);
  await editor.press('#');
  await editor.press(' ');
  await expect(editor).toHaveValue('```md\n## # code\n```');

  await page.locator('.render-mode-toggle').click();
  await editor.fill('## 제목');
  await editor.evaluate((el) => {
    const input = /** @type {HTMLTextAreaElement} */ (el);
    input.focus();
    input.setSelectionRange(3, 3);
  });
  await editor.press('#');
  await editor.press('#');
  await editor.press('#');
  await editor.press(' ');
  await expect(editor).toHaveValue('## ### 제목');
});

test('렌더 모드에서 선택 영역에 자동 쌍 여는 문자를 입력하면 안쪽 선택을 유지한 채 감싼다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');

  // 오른쪽 문맥이 일반 글자여도 선택 감싸기는 동작해야 하며 연속 감싸기도 가능하다.
  await editor.fill('foobarbaz');
  await editor.evaluate((el) => {
    const input = /** @type {HTMLTextAreaElement} */ (el);
    input.focus();
    input.setSelectionRange(3, 6);
  });
  await editor.press('`');
  await expect(editor).toHaveValue('foo`bar`baz');
  await expect.poll(() => getSelection(editor)).toEqual({ start: 4, end: 7, direction: 'forward' });

  await editor.press('(');
  await expect(editor).toHaveValue('foo`(bar)`baz');
  await expect.poll(() => getSelection(editor)).toEqual({ start: 5, end: 8, direction: 'forward' });

  // 모든 쌍 문자 검증
  for (const [open, close] of [['(', ')'], ['[', ']'], ['{', '}'], ['"', '"'], ["'", "'"], ['`', '`']]) {
    await editor.fill('foobarbaz');
    await editor.evaluate((el) => {
      const input = /** @type {HTMLTextAreaElement} */ (el);
      input.focus();
      input.setSelectionRange(3, 6);
    });
    await editor.press(open);
    await expect(editor).toHaveValue(`foo${open}bar${close}baz`);
    await expect.poll(() => getSelection(editor)).toEqual({ start: 4, end: 7, direction: 'forward' });
  }

  // 역방향 선택 방향 보존 및 실행 취소·다시 실행
  await editor.fill('hello world');
  await editor.press('Control+Home');
  for (let i = 0; i < 5; i += 1) await editor.press('ArrowRight');
  for (let i = 0; i < 5; i += 1) await editor.press('Shift+ArrowLeft');
  await expect.poll(() => getSelection(editor)).toEqual({ start: 0, end: 5, direction: 'backward' });
  await editor.press('"');
  await expect(editor).toHaveValue('"hello" world');
  await expect.poll(() => getSelection(editor)).toEqual({ start: 1, end: 6, direction: 'backward' });
  await editor.press('Control+z');
  await expect(editor).toHaveValue('hello world');
  await expect.poll(() => getSelection(editor)).toEqual({ start: 0, end: 5, direction: 'backward' });
  await editor.press('Control+y');
  await expect(editor).toHaveValue('"hello" world');
  await expect.poll(() => getSelection(editor)).toEqual({ start: 1, end: 6, direction: 'backward' });

  // 여러 줄 선택 감싸기 및 닫는 괄호 기본 교체
  await editor.fill('one\ntwo\nthree');
  await editor.evaluate((el) => {
    const input = /** @type {HTMLTextAreaElement} */ (el);
    input.focus();
    input.setSelectionRange(0, 7);
  });
  await editor.press('[');
  await expect(editor).toHaveValue('[one\ntwo]\nthree');
  await expect.poll(() => getSelection(editor)).toEqual({ start: 1, end: 8, direction: 'forward' });

  await editor.fill('foobar');
  await editor.evaluate((el) => {
    const input = /** @type {HTMLTextAreaElement} */ (el);
    input.focus();
    input.setSelectionRange(1, 4);
  });
  await editor.press(')');
  await expect(editor).toHaveValue('f)ar');

  // 일반 텍스트 형식 렌더 모드에서도 동작
  await page.locator('.tab-add-btn').click();
  await page.locator('.new-document-format-trigger').click();
  await page.locator('.new-document-format-button').filter({ hasText: /^Text$|^텍스트$/ }).click();
  const plainEditor = page.getByTestId('editor-textarea');
  await plainEditor.fill('alpha beta');
  await plainEditor.evaluate((el) => {
    const input = /** @type {HTMLTextAreaElement} */ (el);
    input.focus();
    input.setSelectionRange(6, 10);
  });
  await plainEditor.press("'");
  await expect(plainEditor).toHaveValue("alpha 'beta'");
});

test('자동 쌍 선택 감싸기는 원문 모드, 설정 해제, 코드 블록 부분 경계 선택에서 동작하지 않는다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');

  // 원문 모드
  await page.locator('.render-mode-toggle').click();
  await editor.fill('hello');
  await editor.evaluate((el) => {
    const input = /** @type {HTMLTextAreaElement} */ (el);
    input.focus();
    input.setSelectionRange(1, 4);
  });
  await editor.press('(');
  await expect(editor).toHaveValue('h(o');

  // 렌더 모드 복귀 후 울타리 코드 블록 부분 경계 선택 차단
  await page.locator('.render-mode-toggle').click();
  const fenced = '```txt\nabc\n```';
  await editor.fill(fenced);
  await editor.evaluate((el) => {
    const input = /** @type {HTMLTextAreaElement} */ (el);
    input.focus();
    input.setSelectionRange(0, 9);
  });
  await editor.press('(');
  await expect(editor).toHaveValue(fenced);

  // autoPair 설정 해제
  const disabledPage = await page.context().newPage();
  await disabledPage.addInitScript(() => localStorage.setItem('text-pad.settings', JSON.stringify({
    format: 'text-pad-settings',
    schemaVersion: 1,
    settings: { render: { editing: { autoPair: false } } }
  })));
  await disabledPage.goto('/');
  const disabledEditor = disabledPage.getByTestId('editor-textarea');
  await disabledEditor.fill('hello');
  await disabledEditor.evaluate((el) => {
    const input = /** @type {HTMLTextAreaElement} */ (el);
    input.focus();
    input.setSelectionRange(1, 4);
  });
  await disabledEditor.press('`');
  await expect(disabledEditor).toHaveValue('h`o');
  await disabledPage.close();
});
