import { expect, test } from '@playwright/test';

/** @param {import('@playwright/test').Locator} editor @param {number} start @param {number} [end] */
async function select(editor, start, end = start) {
  await editor.focus();
  await editor.evaluate(
    (element, range) => /** @type {HTMLTextAreaElement} */ (element).setSelectionRange(range[0], range[1]),
    [start, end]
  );
}

/** @param {import('@playwright/test').Locator} editor */
const selection = (editor) => editor.evaluate((element) => {
  const input = /** @type {HTMLTextAreaElement} */ (element);
  return [input.selectionStart, input.selectionEnd];
});

test('중간을 끊고 1부터 다시 시작하면 연결된 뒤 글머리 순서를 자동으로 맞춘다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');
  const initial = '1. aaaaa\n2. bbbbb\n3. ccccc\n4. ddddd';
  await editor.fill(initial);

  // 2. bbbbb 끝에서 Enter 두 번으로 목록을 끊고 빈 줄을 만든 뒤 새 1. 항목을 입력한다.
  await select(editor, initial.indexOf('\n3. ccccc'));
  await editor.press('Enter');
  await expect(editor).toHaveValue('1. aaaaa\n2. bbbbb\n3. \n4. ccccc\n5. ddddd');
  await editor.press('Enter');
  await expect(editor).toHaveValue('1. aaaaa\n2. bbbbb\n\n3. ccccc\n4. ddddd');
  await editor.press('Enter');
  await expect(editor).toHaveValue('1. aaaaa\n2. bbbbb\n\n\n3. ccccc\n4. ddddd');

  await page.keyboard.type('1.');
  await expect(editor).toHaveValue('1. aaaaa\n2. bbbbb\n\n1.\n3. ccccc\n4. ddddd');
  await editor.press('Space');
  await expect(editor).toHaveValue('1. aaaaa\n2. bbbbb\n\n1. \n2. ccccc\n3. ddddd');
  await expect.poll(() => selection(editor)).toEqual([22, 22]);

  await page.keyboard.type('AAAA');
  await expect(editor).toHaveValue('1. aaaaa\n2. bbbbb\n\n1. AAAA\n2. ccccc\n3. ddddd');

  // 실행 취소 한 번으로 AAAA, 한 번 더로 공백과 뒤 번호 조정을 함께 되돌린다.
  await editor.press('Control+z');
  await expect(editor).toHaveValue('1. aaaaa\n2. bbbbb\n\n1. \n2. ccccc\n3. ddddd');
  await editor.press('Control+z');
  await expect(editor).toHaveValue('1. aaaaa\n2. bbbbb\n\n1.\n3. ccccc\n4. ddddd');
  await editor.press('Control+y');
  await expect(editor).toHaveValue('1. aaaaa\n2. bbbbb\n\n1. \n2. ccccc\n3. ddddd');
});

test('번호 직접 수정과 빈 줄 삭제로 이어진 목록도 순서를 자동으로 맞춘다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');

  const broken = '1. aaaaa\n2. bbbbb\n\n3. ccccc\n4. ddddd';
  await editor.fill(broken);
  await select(editor, broken.indexOf('3. ccccc'), broken.indexOf('3. ccccc') + 1);
  await editor.press('1');
  await expect(editor).toHaveValue('1. aaaaa\n2. bbbbb\n\n1. ccccc\n2. ddddd');
  await editor.press('Control+z');
  await expect(editor).toHaveValue(broken);

  const separated = '1. aaaaa\n2. bbbbb\n\n1. ccccc\n2. ddddd';
  await editor.fill(separated);
  await select(editor, separated.indexOf('\n\n') + 1);
  await editor.press('Delete');
  await expect(editor).toHaveValue('1. aaaaa\n2. bbbbb\n3. ccccc\n4. ddddd');
  await editor.press('Control+z');
  await expect(editor).toHaveValue(separated);
});

test('Tab과 Shift+Tab으로 글머리 깊이를 바꿀 때 원래 깊이와 새 깊이의 순서를 함께 맞춘다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');
  const initial = '1. aaaaa\n2. bbbbb\n3. ccccc\n4. ddddd';
  await editor.fill(initial);

  // 2. bbbbb에 Tab -> 1. aaaaa /     A. bbbbb / 2. ccccc / 3. ddddd
  await select(editor, initial.indexOf('\n3. ccccc'));
  await editor.press('Tab');
  await expect(editor).toHaveValue('1. aaaaa\n    A. bbbbb\n2. ccccc\n3. ddddd');
  await expect.poll(() => selection(editor)).toEqual([21, 21]);

  // 한 번의 실행 취소와 다시 실행으로 전체가 함께 복원된다.
  await editor.press('Control+z');
  await expect(editor).toHaveValue(initial);
  await expect.poll(() => selection(editor)).toEqual([17, 17]);
  await editor.press('Control+y');
  await expect(editor).toHaveValue('1. aaaaa\n    A. bbbbb\n2. ccccc\n3. ddddd');

  // 이어서 2. ccccc에 Tab ->     B. ccccc, 3. ddddd -> 2. ddddd
  await select(editor, '1. aaaaa\n    A. bbbbb\n2. ccccc'.length);
  await editor.press('Tab');
  await expect(editor).toHaveValue('1. aaaaa\n    A. bbbbb\n    B. ccccc\n2. ddddd');

  // Shift+Tab으로 되돌리면 원래 깊이의 형식과 번호를 이어받는다.
  await editor.press('Shift+Tab');
  await expect(editor).toHaveValue('1. aaaaa\n    A. bbbbb\n2. ccccc\n3. ddddd');
  await select(editor, '1. aaaaa\n    A. bbbbb'.length);
  await editor.press('Shift+Tab');
  await expect(editor).toHaveValue(initial);
});

test('여러 줄 Tab, 중첩 승격, 다중 삭제, 하위 항목 뒤 알파벳 Enter도 순서를 유지한다', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByTestId('editor-textarea');

  const multi = '1. aaaaa\n2. bbbbb\n3. ccccc\n4. ddddd';
  await editor.fill(multi);
  await select(editor, multi.indexOf('2. bbbbb'), multi.indexOf('3. ccccc') + 8);
  await editor.press('Tab');
  await expect(editor).toHaveValue('1. aaaaa\n    A. bbbbb\n    B. ccccc\n2. ddddd');
  await editor.press('Control+z');
  await expect(editor).toHaveValue(multi);

  // 중첩 항목 중 B.를 내어쓰면 뒤 하위 항목 C.는 새 상위 항목 아래 A.로 다시 시작한다.
  const nested = '1. aaaaa\n    A. child1\n    B. child2\n    C. child3\n2. bbbbb';
  await editor.fill(nested);
  await select(editor, nested.indexOf('child2') + 6);
  await editor.press('Shift+Tab');
  await expect(editor).toHaveValue('1. aaaaa\n    A. child1\n2. child2\n    A. child3\n3. bbbbb');

  // 여러 항목을 한 번에 삭제해도 뒤 번호를 이어 맞춘다.
  const delSource = '1. one\n2. two\n3. three\n4. four\n5. five';
  await editor.fill(delSource);
  await select(editor, delSource.indexOf('2. two'), delSource.indexOf('4. four'));
  await editor.press('Backspace');
  await expect(editor).toHaveValue('1. one\n2. four\n3. five');
  await editor.press('Control+z');
  await expect(editor).toHaveValue(delSource);

  // 중첩 빈 항목에서 Enter로 상위 깊이를 복원하면 뒤 하위 항목은 새 상위 항목 아래 A.부터 다시 시작한다.
  const nestedEmpty = '1. aaaaa\n    A. child1\n    B. \n    C. child3\n2. bbbbb';
  await editor.fill(nestedEmpty);
  await select(editor, nestedEmpty.indexOf('B. ') + 3);
  await editor.press('Enter');
  await expect(editor).toHaveValue('1. aaaaa\n    A. child1\n2. \n    A. child3\n3. bbbbb');
  await editor.press('Control+z');
  await expect(editor).toHaveValue(nestedEmpty);

  // 하위 항목이 끼어 있어도 알파벳 I. 다음은 로마자 II.가 아니라 J.로 이어진다.
  const alphaNested = 'G. before\nH. parent\n    A. child\nI. next\nJ. last';
  await editor.fill(alphaNested);
  await select(editor, alphaNested.indexOf('I. next') + 7);
  await editor.press('Enter');
  await expect(editor).toHaveValue('G. before\nH. parent\n    A. child\nI. next\nJ. \nK. last');
});

test('Markdown 렌더 모드에서도 동작하고 원문 모드에서는 원문을 건드리지 않는다', async ({ page }) => {
  await page.goto('/');
  await page.locator('.new-document-format-trigger').click();
  await page.locator('.new-document-format-button').filter({ hasText: /^Markdown$/ }).click();
  const editor = page.getByTestId('editor-textarea');

  await editor.fill('1. aaaaa\n2. bbbbb\n\n1.\n3. ccccc\n4. ddddd');
  await select(editor, 21);
  await editor.press('Space');
  await expect(editor).toHaveValue('1. aaaaa\n2. bbbbb\n\n1. \n2. ccccc\n3. ddddd');

  await editor.fill('1. aaaaa\n2. bbbbb\n3. ccccc\n4. ddddd');
  await select(editor, 17);
  await editor.press('Tab');
  await expect(editor).toHaveValue('1. aaaaa\n    A. bbbbb\n2. ccccc\n3. ddddd');

  // 원문 모드로 전환하면 자동 순번 조정을 적용하지 않는다.
  await page.locator('.render-mode-toggle').click();
  await editor.fill('1. aaaaa\n2. bbbbb\n\n1.\n3. ccccc\n4. ddddd');
  await select(editor, 21);
  await editor.press('Space');
  await expect(editor).toHaveValue('1. aaaaa\n2. bbbbb\n\n1. \n3. ccccc\n4. ddddd');
});
