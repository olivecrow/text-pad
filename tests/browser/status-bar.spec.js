import { expect, test } from '@playwright/test';

/** @param {import('@playwright/test').Page} page @param {'ko' | 'en'} language */
async function openEditorWithLanguage(page, language) {
  await page.addInitScript((lang) => {
    localStorage.setItem('text-pad.settings', JSON.stringify({
      format: 'text-pad-settings',
      schemaVersion: 1,
      settings: {
        general: {
          language: lang
        }
      }
    }));
  }, language);
  await page.goto('/');
  return page.getByTestId('editor-textarea');
}

test('상태 표시줄 글자 수가 행/열 앞에 실시간으로 표시되고 줄바꿈과 서로게이트 쌍을 정확히 계산한다', async ({ page }) => {
  const editor = await openEditorWithLanguage(page, 'ko');
  const charStatus = page.getByTestId('status-character-count');
  const lineColStatus = page.getByTestId('status-line-column');

  await expect(charStatus).toHaveText('총 0자');
  await expect(lineColStatus).toBeVisible();

  const orderCheck = await page.locator('.status-right .status-item').evaluateAll((items) => {
    const charIndex = items.findIndex((el) => el.getAttribute('data-testid') === 'status-character-count');
    const lineColIndex = items.findIndex((el) => el.getAttribute('data-testid') === 'status-line-column');
    return { charIndex, lineColIndex };
  });
  expect(orderCheck.charIndex).toBeGreaterThanOrEqual(0);
  expect(orderCheck.lineColIndex).toBe(orderCheck.charIndex + 1);

  const [charBox, lineColBox] = await Promise.all([
    charStatus.boundingBox(),
    lineColStatus.boundingBox()
  ]);
  expect(charBox).not.toBeNull();
  expect(lineColBox).not.toBeNull();
  if (charBox && lineColBox) {
    expect(charBox.x + charBox.width).toBeLessThanOrEqual(lineColBox.x + 1);
  }

  await editor.click();
  await editor.pressSequentially('안녕하세요 abc');
  await expect(charStatus).toHaveText('총 9자');

  await editor.press('Enter');
  await expect(charStatus).toHaveText('총 9자');

  await editor.pressSequentially('d');
  await expect(charStatus).toHaveText('총 10자');

  // 커서 이동으로 직전 일반 입력 묶음을 끊은 뒤 이모지를 입력한다.
  await editor.press('ArrowLeft');
  await editor.press('ArrowRight');
  await page.keyboard.insertText('😀');
  await expect(charStatus).toHaveText('총 11자');

  await editor.press('Control+z');
  await expect(charStatus).toHaveText('총 10자');

  await editor.press('Control+y');
  await expect(charStatus).toHaveText('총 11자');

  // 원문 모드 전환 후에도 동일하게 동작해야 한다.
  await page.locator('.render-mode-toggle').click();
  await expect(charStatus).toHaveText('총 11자');
  await editor.press('Control+End');
  await editor.press('Enter');
  await expect(charStatus).toHaveText('총 11자');
  await editor.pressSequentially('Z');
  await expect(charStatus).toHaveText('총 12자');
});

test('천 단위 구분과 한국어·영어 로컬라이징을 적용한다', async ({ page }) => {
  const editor = await openEditorWithLanguage(page, 'ko');
  const charStatus = page.getByTestId('status-character-count');
  await editor.fill('a'.repeat(1234));
  await expect(charStatus).toHaveText('총 1,234자');

  const englishPage = await page.context().newPage();
  const enEditor = await openEditorWithLanguage(englishPage, 'en');
  await enEditor.fill('a'.repeat(1234));
  await expect(englishPage.getByTestId('status-character-count')).toHaveText('Chars 1,234');
  await englishPage.close();
});

test('탭 전환 시 각 탭의 글자 수를 즉시 표시하고 좁은 창에서도 겹치거나 잘리지 않는다', async ({ page }) => {
  const editor = await openEditorWithLanguage(page, 'ko');
  const charStatus = page.getByTestId('status-character-count');

  await editor.fill('first tab');
  await expect(charStatus).toHaveText('총 9자');

  await page.locator('.tab-add-btn').click();
  await expect(charStatus).toHaveText('총 0자');
  await editor.fill('second');
  await expect(charStatus).toHaveText('총 6자');

  await page.getByRole('tab').first().click();
  await expect(charStatus).toHaveText('총 9자');

  await page.getByRole('tab').nth(1).click();
  await expect(charStatus).toHaveText('총 6자');

  await page.setViewportSize({ width: 520, height: 650 });
  const layoutCheck = await page.locator('.status-right .status-item').evaluateAll((items) => {
    const rects = items.map((el) => el.getBoundingClientRect());
    const clipped = items.some((el) => el.scrollWidth > el.clientWidth + 1);
    const overlapped = rects.slice(1).some((rect, index) => rect.left < rects[index].right - 1);
    const outOfViewport = rects.some((rect) => rect.right > window.innerWidth + 1);
    return { clipped, overlapped, outOfViewport };
  });
  expect(layoutCheck).toEqual({ clipped: false, overlapped: false, outOfViewport: false });
});

test('텍스트를 선택하면 선택한 글자 수가 대신 표시되고 선택을 해제하면 전체 글자 수로 돌아온다', async ({ page }) => {
  const editor = await openEditorWithLanguage(page, 'ko');
  const charStatus = page.getByTestId('status-character-count');

  await editor.fill('안녕\n하세😀요');
  await expect(charStatus).toHaveText('총 6자');

  // 렌더 모드에서 부분 선택·전체 선택·덮어쓰기
  await editor.press('Control+End');
  await editor.press('Shift+ArrowLeft');
  await expect(charStatus).toHaveText('선택 1자');
  await editor.press('Shift+ArrowLeft');
  await expect(charStatus).toHaveText('선택 2자');
  await editor.press('Control+a');
  await expect(charStatus).toHaveText('선택 6자');

  // 원문 모드에서 줄바꿈 단독 선택·부분 선택·해제
  await page.locator('.render-mode-toggle').click();
  await expect(charStatus).toHaveText('선택 6자');
  await editor.press('Control+Home');
  await expect(charStatus).toHaveText('총 6자');
  await editor.press('ArrowRight');
  await editor.press('ArrowRight');
  await editor.press('Shift+ArrowRight');
  await expect(charStatus).toHaveText('선택 0자');
  await editor.press('Shift+ArrowRight');
  await expect(charStatus).toHaveText('선택 1자');
  await editor.press('Control+End');
  await editor.press('Shift+ArrowLeft');
  await editor.press('Shift+ArrowLeft');
  await editor.press('Shift+ArrowLeft');
  await expect(charStatus).toHaveText('선택 3자');
  await editor.press('ArrowRight');
  await expect(charStatus).toHaveText('총 6자');
  await editor.press('Control+a');
  await expect(charStatus).toHaveText('선택 6자');
  await editor.pressSequentially('XYZ');
  await expect(charStatus).toHaveText('총 3자');

  // 영어 로캘 및 천 단위 구분
  const englishPage = await page.context().newPage();
  const enEditor = await openEditorWithLanguage(englishPage, 'en');
  const enCharStatus = englishPage.getByTestId('status-character-count');
  await enEditor.fill('a'.repeat(1234));
  await expect(enCharStatus).toHaveText('Chars 1,234');
  await enEditor.press('Control+a');
  await expect(enCharStatus).toHaveText('Selected 1,234');
  await enEditor.press('Control+Home');
  for (let i = 0; i < 4; i += 1) await enEditor.press('Shift+ArrowRight');
  await expect(enCharStatus).toHaveText('Selected 4');
  await englishPage.close();
});

test('다중 캐럿 선택, 탭 전환, CSV 표 셀 선택에서도 선택 글자 수를 정확히 표시한다', async ({ page }) => {
  const editor = await openEditorWithLanguage(page, 'ko');
  const charStatus = page.getByTestId('status-character-count');

  // 다중 캐럿 선택
  await editor.fill('abcd\nefgh');
  await expect(charStatus).toHaveText('총 8자');
  await editor.press('Control+Home');
  await editor.press('Alt+ArrowDown');
  await expect(editor).toHaveAttribute('data-caret-count', '2');
  await expect(charStatus).toHaveText('총 8자');
  for (let i = 0; i < 3; i += 1) await editor.press('Shift+ArrowRight');
  await expect(charStatus).toHaveText('선택 6자');
  await editor.press('Escape');
  await expect(charStatus).toHaveText('총 8자');

  // 탭 전환 시 각 탭의 선택/전체 글자 수 유지
  await editor.fill('alpha beta');
  await editor.press('Control+End');
  for (let i = 0; i < 4; i += 1) await editor.press('Shift+ArrowLeft');
  await expect(charStatus).toHaveText('선택 4자');
  await page.locator('.tab-add-btn').click();
  await expect(charStatus).toHaveText('총 0자');
  await editor.fill('123456');
  await expect(charStatus).toHaveText('총 6자');
  await page.getByRole('tab').first().click();
  await expect(charStatus).toHaveText('선택 4자');
  await page.getByRole('tab').nth(1).click();
  await expect(charStatus).toHaveText('총 6자');

  // CSV 표 셀 선택 (원문 모드 선택이 표 모드로 누출되지 않아야 한다)
  const csvPage = await page.context().newPage();
  await openEditorWithLanguage(csvPage, 'ko');
  await csvPage.locator('.new-document-format-trigger').click();
  await csvPage.locator('.new-document-format-button').filter({ hasText: /^CSV$/ }).click();
  await csvPage.locator('.render-mode-toggle').click();
  const csvEditor = csvPage.getByTestId('editor-textarea');
  await csvEditor.fill('col1,col2\nabcd,ef');
  await csvEditor.press('Control+a');
  const csvCharStatus = csvPage.getByTestId('status-character-count');
  await expect(csvCharStatus).toHaveText('선택 16자');

  await csvPage.locator('.render-mode-toggle').click();
  await expect(csvCharStatus).toHaveText('총 16자');
  const cell = csvPage.locator('.table-editor [data-table-row="1"][data-table-column="0"]');
  await cell.click();
  await cell.press('Control+a');
  await expect(csvCharStatus).toHaveText('선택 4자');
  await cell.press('ArrowRight');
  await expect(csvCharStatus).toHaveText('총 16자');
  await cell.press('Shift+ArrowLeft');
  await cell.press('Shift+ArrowLeft');
  await expect(csvCharStatus).toHaveText('선택 2자');
  await csvPage.locator('.table-toolbar').click();
  await expect(csvCharStatus).toHaveText('총 16자');
  await csvPage.close();
});
