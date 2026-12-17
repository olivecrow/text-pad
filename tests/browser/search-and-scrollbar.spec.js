// @ts-expect-error 브라우저 테스트는 Node에서 실행하지만 앱 타입 환경에는 Node 선언을 포함하지 않는다.
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

/**
 * @param {import('@playwright/test').Page} page
 * @param {{ general?: Record<string, unknown>; render?: Record<string, unknown> }} [overrides]
 */
async function setKoreanSettings(page, overrides = {}) {
  await page.addInitScript((settingsOverrides) => {
    if (localStorage.getItem('text-pad.settings')) return;
    localStorage.setItem('text-pad.settings', JSON.stringify({
      format: 'text-pad-settings',
      schemaVersion: 1,
      settings: {
        general: { language: 'ko', theme: 'light', ...(settingsOverrides.general ?? {}) },
        render: settingsOverrides.render ?? {}
      }
    }));
  }, overrides);
}

test('themed scrollbars adapt to light/dark themes, render palette, source mode, and settings window', async ({ page }) => {
  await setKoreanSettings(page, {
    general: { theme: 'light' },
    render: {
      colors: {
        light: { renderBg: '#F1F5F9', renderText: '#0F172A' },
        dark: { renderBg: '#090D16', renderText: '#E2E8F0' }
      }
    }
  });
  await page.goto('/');
  await page.waitForLoadState('networkidle');

  await expect.poll(() => page.evaluate(() => {
    const viewport = document.querySelector('.editor-viewport');
    return {
      scheme: document.documentElement.style.colorScheme,
      hasLight: document.body.classList.contains('theme-light'),
      bodyThumb: getComputedStyle(document.body).getPropertyValue('--scrollbar-thumb').trim(),
      viewportScrollbarWidth: viewport ? getComputedStyle(viewport, '::-webkit-scrollbar').width : null
    };
  })).toEqual({
    scheme: 'light',
    hasLight: true,
    bodyThumb: 'rgba(28, 28, 28, 0.24)',
    viewportScrollbarWidth: '12px'
  });

  const renderPaletteScroll = await page.locator('.editor-viewport').evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      track: style.getPropertyValue('--scrollbar-track').trim(),
      thumb: style.getPropertyValue('--scrollbar-thumb').trim()
    };
  });
  expect(renderPaletteScroll.track).toBe('#F1F5F9');
  expect(renderPaletteScroll.thumb).not.toBe('');

  // 탭 스트립은 네이티브 스크롤바를 숨긴 상태를 유지한다.
  const tabListScrollbarWidth = await page.locator('.tab-list').evaluate(
    (el) => getComputedStyle(el).scrollbarWidth
  );
  expect(tabListScrollbarWidth).toBe('none');

  // 다크 테마로 전환
  await page.locator('.theme-mode-toggle').click();

  await expect.poll(() => page.evaluate(() => ({
    scheme: document.documentElement.style.colorScheme,
    hasDark: document.body.classList.contains('theme-dark'),
    bodyThumb: getComputedStyle(document.body).getPropertyValue('--scrollbar-thumb').trim()
  }))).toEqual({
    scheme: 'dark',
    hasDark: true,
    bodyThumb: 'rgba(227, 227, 227, 0.24)'
  });

  const darkRenderTrack = await page.locator('.editor-viewport').evaluate(
    (el) => getComputedStyle(el).getPropertyValue('--scrollbar-track').trim()
  );
  expect(darkRenderTrack).toBe('#090D16');

  // 원문 모드 textarea도 테마 배경에 맞춘 스크롤바 변수를 갖는다.
  await page.locator('.render-mode-toggle').click();
  const sourceTrack = await page.getByTestId('editor-textarea').evaluate(
    (el) => getComputedStyle(el).getPropertyValue('--scrollbar-track').trim()
  );
  expect(sourceTrack).toBe('#1b1b1b');

  // 설정창은 scrollbar-width: thin으로 ::-webkit-scrollbar를 덮어쓰지 않고 다크 색상을 따른다.
  const settingsHtml = await readFile(new URL('./fixtures/settings-preview.html', import.meta.url), 'utf8');
  await page.route('**/__settings-preview*', route => route.fulfill({ contentType: 'text/html', body: settingsHtml }));
  await page.goto('/__settings-preview?theme=dark&locale=ko');
  await expect(page.locator('.settings-navigation')).toBeVisible();
  await expect(page.locator('.settings-content')).toBeVisible();
  const settingsInfo = await page.evaluate(() => {
    const nav = document.querySelector('.settings-navigation');
    const content = document.querySelector('.settings-content');
    return {
      scheme: getComputedStyle(document.body).colorScheme,
      hasDark: document.body.classList.contains('theme-dark'),
      navScrollbarWidth: nav ? getComputedStyle(nav).scrollbarWidth : null,
      contentScrollbarWidth: content ? getComputedStyle(content).scrollbarWidth : null
    };
  });
  expect(settingsInfo.scheme).toBe('dark');
  expect(settingsInfo.hasDark).toBe(true);
  expect(settingsInfo.navScrollbarWidth).toBe('auto');
  expect(settingsInfo.contentScrollbarWidth).toBe('auto');
});

test('search input is left-aligned and case sensitivity defaults to ON with working toggle', async ({ page }) => {
  await setKoreanSettings(page);
  await page.goto('/');
  await page.waitForLoadState('networkidle');

  const editor = page.getByTestId('editor-textarea');
  await editor.fill('Alpha alpha ALPHA');
  await editor.press('Control+f');

  const searchBar = page.locator('.document-search');
  const searchInput = searchBar.locator('input');
  await expect(searchInput).toBeFocused();

  // 입력창이 검색 툴바 좌측에 위치한다.
  const positions = await searchBar.evaluate((bar) => {
    const input = bar.querySelector('input');
    if (!input) throw new Error('missing search input');
    const barRect = bar.getBoundingClientRect();
    const inputRect = input.getBoundingClientRect();
    return { offsetFromLeft: inputRect.left - barRect.left, barWidth: barRect.width };
  });
  expect(positions.offsetFromLeft).toBeLessThan(30);

  // 대소문자 구분 토글은 기본값이 ON이다.
  const caseToggle = page.getByTestId('search-case-toggle');
  await expect(caseToggle).toHaveAttribute('aria-pressed', 'true');

  await searchInput.fill('alpha');
  await expect(page.locator('.search-count')).toHaveText('1/1');

  // OFF로 전환하면 3개 모두 일치
  await caseToggle.click();
  await expect(caseToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.search-count')).toHaveText(/\/3$/);

  // 다시 ON으로 전환하면 1개만 일치
  await caseToggle.click();
  await expect(caseToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.search-count')).toHaveText('1/1');
});

test('scrollbar shows search match markers aligned to scrollbar track in render and source modes', async ({ page }) => {
  await setKoreanSettings(page);
  await page.goto('/');
  await page.waitForLoadState('networkidle');

  const editor = page.getByTestId('editor-textarea');

  // 스크롤바가 없는 짧은 문서에서는 마커를 표시하지 않는다.
  await editor.fill('short needle line\nanother line');
  await editor.press('Control+f');
  await page.locator('.document-search input').fill('needle');
  await expect(page.locator('.search-count')).toHaveText('1/1');
  await expect(page.getByTestId('search-scrollbar-markers')).toHaveCount(0);
  await page.locator('.document-search input').press('Escape');

  // 스크롤 가능한 긴 문서에서 상단·중단·하단 일치 위치 표시 확인
  const lines = Array.from({ length: 160 }, (_, idx) => {
    if (idx === 5) return 'top needle marker';
    if (idx === 80) return 'middle needle marker';
    if (idx === 152) return 'bottom needle marker';
    return `line ${idx + 1} filler content`;
  });
  await editor.fill(lines.join('\n'));
  await editor.press('Control+Home');
  await editor.press('Control+f');
  const searchInput = page.locator('.document-search input');
  await searchInput.fill('needle');
  await expect(page.locator('.search-count')).toHaveText('1/3');

  const trackOverlay = page.getByTestId('search-scrollbar-markers');
  await expect(trackOverlay).toBeVisible();
  await expect(trackOverlay.locator('.document-search-scrollbar-marker')).toHaveCount(3);
  await expect(trackOverlay.locator('.document-search-scrollbar-marker.current')).toHaveCount(1);

  const renderTrackAlignment = await page.evaluate(() => {
    const viewport = document.querySelector('.editor-viewport');
    const overlay = document.querySelector('[data-testid="search-scrollbar-markers"]');
    if (!viewport || !overlay) throw new Error('missing viewport or marker overlay');
    const markers = Array.from(overlay.querySelectorAll('.document-search-scrollbar-marker')).map(el => ({
      top: parseFloat(/** @type {HTMLElement} */ (el).style.top),
      active: el.classList.contains('current')
    }));
    const vRect = viewport.getBoundingClientRect();
    const oRect = overlay.getBoundingClientRect();
    return {
      alignedRight: Math.abs(oRect.right - vRect.right) <= 2,
      alignedTop: Math.abs(oRect.top - vRect.top) <= 2,
      heightMatch: Math.abs(oRect.height - viewport.clientHeight) <= 2,
      markers
    };
  });
  expect(renderTrackAlignment.alignedRight).toBe(true);
  expect(renderTrackAlignment.alignedTop).toBe(true);
  expect(renderTrackAlignment.heightMatch).toBe(true);
  const firstActive = renderTrackAlignment.markers.find(m => m.active);
  expect(firstActive).toBeDefined();
  const firstActiveTop = firstActive?.top ?? 0;

  // 다음 결과로 이동하면 활성 마커가 아래쪽으로 이동한다.
  await searchInput.press('Enter');
  await expect(page.locator('.search-count')).toHaveText('2/3');
  const secondActiveTop = await trackOverlay.locator('.document-search-scrollbar-marker.current')
    .evaluate(el => parseFloat(/** @type {HTMLElement} */ (el).style.top));
  expect(secondActiveTop).toBeGreaterThan(firstActiveTop);

  // 원문 모드에서도 세로 스크롤바 트랙에 마커가 정렬된다.
  await page.locator('.render-mode-toggle').click();
  await expect(trackOverlay).toBeVisible();
  await expect(trackOverlay.locator('.document-search-scrollbar-marker')).toHaveCount(3);
  const sourceTrackAlignment = await page.evaluate(() => {
    const ta = document.querySelector('[data-testid="editor-textarea"]');
    const overlay = document.querySelector('[data-testid="search-scrollbar-markers"]');
    if (!ta || !overlay) throw new Error('missing textarea or marker overlay');
    const tRect = ta.getBoundingClientRect();
    const oRect = overlay.getBoundingClientRect();
    return {
      alignedRight: Math.abs(oRect.right - tRect.right) <= 2,
      alignedTop: Math.abs(oRect.top - tRect.top) <= 2,
      heightMatch: Math.abs(oRect.height - ta.clientHeight) <= 2
    };
  });
  expect(sourceTrackAlignment.alignedRight).toBe(true);
  expect(sourceTrackAlignment.alignedTop).toBe(true);
  expect(sourceTrackAlignment.heightMatch).toBe(true);

  // 검색을 닫으면 스크롤바 마커가 사라진다.
  await page.keyboard.press('Escape');
  await expect(trackOverlay).toHaveCount(0);
});

test('Replace All popup replaces matches verbatim, respects case toggle, and records single Undo/Redo step', async ({ page }) => {
  await setKoreanSettings(page);
  await page.goto('/');
  await page.waitForLoadState('networkidle');

  const editor = page.getByTestId('editor-textarea');
  const initialText = 'Alpha alpha ALPHA';
  await editor.fill(initialText);
  await editor.press('Control+f');

  const searchInput = page.locator('.document-search input');
  await searchInput.fill('alpha');
  await expect(page.locator('.search-count')).toHaveText('1/1');

  // 모두 바꾸기 버튼 클릭 시 팝업 열림 및 입력창 포커스
  const replaceTrigger = page.getByTestId('search-replace-trigger');
  await replaceTrigger.click();
  const popup = page.getByTestId('search-replace-popup');
  await expect(popup).toBeVisible();
  const replaceInput = popup.locator('.replace-input');
  await expect(replaceInput).toBeFocused();

  // 팝업이 열린 상태에서 Escape는 팝업만 닫고 검색 툴바는 유지한다.
  await replaceInput.press('Escape');
  await expect(popup).toHaveCount(0);
  await expect(page.locator('.document-search')).toBeVisible();

  // 대소문자 구분 ON 상태에서 $&_beta(리터럴 치환 문자열) 적용
  await replaceTrigger.click();
  await expect(replaceInput).toBeFocused();
  await replaceInput.fill('$&_beta');
  await popup.getByRole('button', { name: '적용' }).click();

  await expect(popup).toHaveCount(0);
  await expect(editor).toHaveValue('Alpha $&_beta ALPHA');
  await expect(page.locator('.status-message')).toContainText('1개 항목을 바꿨습니다.');
  await expect(page.locator('.search-count')).toHaveText('0/0');

  // 단일 Ctrl+Z로 원래 문장으로 되돌리고 Ctrl+Y로 다시 적용
  await editor.focus();
  await editor.press('Control+z');
  await expect(editor).toHaveValue(initialText);
  await editor.press('Control+y');
  await expect(editor).toHaveValue('Alpha $&_beta ALPHA');
  await editor.press('Control+z');
  await expect(editor).toHaveValue(initialText);

  // 대소문자 구분 OFF로 전환 후 Enter로 모두 바꾸기 실행
  await page.getByTestId('search-case-toggle').click();
  await expect(page.locator('.search-count')).toHaveText(/\/3$/);
  await replaceTrigger.click();
  await replaceInput.fill('beta');
  await replaceInput.press('Enter');

  await expect(editor).toHaveValue('beta beta beta');
  await expect(page.locator('.status-message')).toContainText('3개 항목을 바꿨습니다.');

  // 3건 교체도 단 한 번의 Ctrl+Z로 모두 복원된다.
  await editor.focus();
  await editor.press('Control+z');
  await expect(editor).toHaveValue(initialText);

  // 빈 문자열로 바꾸기(삭제) 및 원문 모드 동작 확인
  await page.locator('.render-mode-toggle').click();
  await replaceTrigger.click();
  await replaceInput.fill('');
  await popup.getByRole('button', { name: '적용' }).click();
  await expect(editor).toHaveValue('  ');
  await editor.focus();
  await editor.press('Control+z');
  await expect(editor).toHaveValue(initialText);

  // CSV 표 모드에서도 모두 바꾸기가 동작한다.
  await page.locator('.render-mode-toggle').click();
  await page.keyboard.press('Control+n');
  await page.locator('.new-document-format-trigger').click();
  await page.locator('.new-document-format-button').filter({ hasText: /^CSV$/ }).click();
  const col0 = page.locator('[data-table-row="0"][data-table-column="0"]');
  const col1 = page.locator('[data-table-row="0"][data-table-column="1"]');
  await col0.fill('Column 1');
  await col1.fill('Column 2');
  await page.keyboard.press('Control+f');
  await page.locator('.document-search input').fill('Column');
  await expect(page.locator('.search-count')).toHaveText(/\/2$/);
  await page.getByTestId('search-replace-trigger').click();
  await page.getByTestId('search-replace-popup').locator('.replace-input').fill('Header');
  await page.getByTestId('search-replace-popup').getByRole('button', { name: '적용' }).click();
  await expect(col0).toHaveValue('Header 1');
  await expect(col1).toHaveValue('Header 2');
  await col0.focus();
  await col0.press('Control+z');
  await expect(col0).toHaveValue('Column 1');
  await expect(col1).toHaveValue('Column 2');
});
