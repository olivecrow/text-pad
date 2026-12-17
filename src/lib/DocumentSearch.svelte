<script lang="ts">
  import { tick } from 'svelte';
  import { CaseSensitive, ChevronUp, ChevronDown, ReplaceAll, X } from '@lucide/svelte';
  import { translate, type AppLocale } from '$lib/i18n';

  let {
    locale, query, caseSensitive, current, total, hiddenMatch, canReplace = true,
    onquery, oncasesensitive, onmove, onreplaceall, onclose, onsource
  }: {
    locale: AppLocale; query: string; caseSensitive: boolean; current: number; total: number;
    hiddenMatch: boolean; canReplace?: boolean;
    onquery: (query: string) => void;
    oncasesensitive: (caseSensitive: boolean) => void;
    onmove: (direction: -1 | 1) => void;
    onreplaceall: (replacement: string) => void;
    onclose: () => void;
    onsource: () => void;
  } = $props();

  let input: HTMLInputElement;
  let replaceTriggerEl: HTMLButtonElement;
  let replacePopupEl = $state<HTMLDivElement | null>(null);
  let replaceInputEl = $state<HTMLInputElement | null>(null);
  let isReplaceOpen = $state(false);
  let replaceValue = $state('');
  let replacePopupStyle = $state('');

  const undoQueries: string[] = [];
  const redoQueries: string[] = [];
  const undoReplaceValues: string[] = [];
  const redoReplaceValues: string[] = [];

  export function focus() {
    isReplaceOpen = false;
    input?.focus();
    input?.select();
  }

  export function isReplacePopupOpen(): boolean {
    return isReplaceOpen;
  }

  export function closeReplacePopup(restoreFocus = false) {
    if (!isReplaceOpen) return;
    isReplaceOpen = false;
    if (restoreFocus) {
      if (replaceTriggerEl && !replaceTriggerEl.disabled) replaceTriggerEl.focus();
      else input?.focus();
    }
  }

  function changeQuery(value: string) {
    if (value === query) return;
    undoQueries.push(query);
    if (undoQueries.length > 100) undoQueries.shift();
    redoQueries.length = 0;
    onquery(value);
  }

  function changeReplaceValue(value: string) {
    if (value === replaceValue) return;
    undoReplaceValues.push(replaceValue);
    if (undoReplaceValues.length > 100) undoReplaceValues.shift();
    redoReplaceValues.length = 0;
    replaceValue = value;
  }

  function keydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); onmove(event.shiftKey ? -1 : 1); }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onclose(); }
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(key)) {
      // 브라우저의 전역 입력 기록이 검색창에서 본문으로 넘어가지 않게 독립 기록을 사용한다.
      event.preventDefault(); event.stopPropagation();
      const redo = key === 'y' || event.shiftKey;
      const previous = (redo ? redoQueries : undoQueries).pop();
      if (previous !== undefined) { (redo ? undoQueries : redoQueries).push(query); onquery(previous); }
    }
    if ((event.ctrlKey || event.metaKey) && ['a', 'd'].includes(key)) event.stopPropagation();
  }

  function replaceKeydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); applyReplaceAll(); }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeReplacePopup(true); }
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(key)) {
      event.preventDefault(); event.stopPropagation();
      const redo = key === 'y' || event.shiftKey;
      const previous = (redo ? redoReplaceValues : undoReplaceValues).pop();
      if (previous !== undefined) { (redo ? undoReplaceValues : redoReplaceValues).push(replaceValue); replaceValue = previous; }
    }
    if ((event.ctrlKey || event.metaKey) && ['a', 'd'].includes(key)) event.stopPropagation();
  }

  function updateReplacePopupPosition() {
    if (!replaceTriggerEl || typeof window === 'undefined') return;
    const rect = replaceTriggerEl.getBoundingClientRect();
    const popupWidth = Math.min(320, Math.max(180, window.innerWidth - 16));
    const top = Math.round(rect.bottom + 6);
    const isRtl = document.documentElement.dir === 'rtl';
    const rawLeft = isRtl ? rect.right - popupWidth : rect.left;
    const left = Math.round(Math.max(8, Math.min(rawLeft, window.innerWidth - popupWidth - 8)));
    replacePopupStyle = `top: ${top}px; left: ${left}px; width: ${popupWidth}px;`;
  }

  async function toggleReplacePopup() {
    if (isReplaceOpen) {
      closeReplacePopup(true);
      return;
    }
    if (!total || !canReplace) return;
    updateReplacePopupPosition();
    isReplaceOpen = true;
    await tick();
    updateReplacePopupPosition();
    replaceInputEl?.focus();
    replaceInputEl?.select();
  }

  function applyReplaceAll() {
    if (!total || !canReplace || !query) return;
    const next = replaceValue;
    isReplaceOpen = false;
    onreplaceall(next);
  }

  $effect(() => {
    if (!isReplaceOpen || typeof window === 'undefined') return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (replacePopupEl?.contains(target) || replaceTriggerEl?.contains(target)) return;
      isReplaceOpen = false;
    };
    const onResize = () => updateReplacePopupPosition();
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onResize);
    };
  });
</script>

<div class="document-search" role="search" aria-label={translate(locale, 'search.find')}>
  <input bind:this={input} value={query} onkeydown={keydown} oninput={event => changeQuery(event.currentTarget.value)}
    aria-label={translate(locale, 'search.find')} placeholder={translate(locale, 'search.find')} spellcheck="false" />
  <button type="button" class="search-toggle" class:active={caseSensitive} data-testid="search-case-toggle"
    aria-pressed={caseSensitive} title={translate(locale, 'search.matchCase')} aria-label={translate(locale, 'search.matchCase')}
    onclick={() => oncasesensitive(!caseSensitive)}><CaseSensitive size={16} aria-hidden="true" /></button>
  <span class="search-count" role="status" aria-live="polite">{current}/{total}</span>
  <button type="button" title={translate(locale, 'search.previous')} aria-label={translate(locale, 'search.previous')}
    disabled={!total} onclick={() => onmove(-1)}><ChevronUp size={16} aria-hidden="true" /></button>
  <button type="button" title={translate(locale, 'search.next')} aria-label={translate(locale, 'search.next')}
    disabled={!total} onclick={() => onmove(1)}><ChevronDown size={16} aria-hidden="true" /></button>
  <button bind:this={replaceTriggerEl} type="button" class="search-replace-trigger" class:active={isReplaceOpen}
    data-testid="search-replace-trigger" aria-haspopup="dialog" aria-expanded={isReplaceOpen}
    disabled={!total || !canReplace} title={translate(locale, 'search.replaceAll')} onclick={toggleReplacePopup}>
    <ReplaceAll size={15} aria-hidden="true" />
    <span>{translate(locale, 'search.replaceAll')}</span>
  </button>
  {#if hiddenMatch}<button class="source-link" type="button" onclick={onsource}>{translate(locale, 'search.showSource')}</button>{/if}
  <button type="button" title={translate(locale, 'search.close')} aria-label={translate(locale, 'search.close')}
    onclick={onclose}><X size={16} aria-hidden="true" /></button>
</div>

{#if isReplaceOpen}
  <div bind:this={replacePopupEl} class="document-search-replace-popup" data-testid="search-replace-popup"
    role="dialog" aria-modal="false" aria-labelledby="document-search-replace-title" style={replacePopupStyle}>
    <div class="replace-popup-header">
      <div class="replace-popup-title-row">
        <strong id="document-search-replace-title">{translate(locale, 'search.replaceAll')}</strong>
        <span class="replace-popup-count">{translate(locale, 'search.replaceCount', { count: total })}</span>
      </div>
      <button type="button" class="replace-popup-close" title={translate(locale, 'window.closeTitle')}
        aria-label={translate(locale, 'window.closeTitle')} onclick={() => closeReplacePopup(true)}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
    <input bind:this={replaceInputEl} type="text" class="replace-input" value={replaceValue}
      onkeydown={replaceKeydown} oninput={event => changeReplaceValue(event.currentTarget.value)}
      aria-label={translate(locale, 'search.replacePlaceholder')}
      placeholder={translate(locale, 'search.replacePlaceholder')} spellcheck="false" />
    <div class="replace-popup-actions">
      <button type="button" class="replace-cancel" onclick={() => closeReplacePopup(true)}>
        {translate(locale, 'dialog.saveChanges.cancel')}
      </button>
      <button type="button" class="replace-apply" disabled={!total || !canReplace} onclick={applyReplaceAll}>
        {translate(locale, 'search.replaceApply')}
      </button>
    </div>
  </div>
{/if}

<style>
  .document-search { display: flex; align-items: center; justify-content: flex-start; gap: 4px; padding: 5px 10px;
    background: var(--bg-dropdown); color: var(--text-color); border-bottom: 1px solid var(--border-color); flex-wrap: wrap; }
  .document-search input,
  .replace-input { padding: 5px 8px; border: 1px solid var(--border-color);
    border-radius: 4px; background: var(--bg-editor); color: var(--text-color); font: inherit; font-size: 13px; box-sizing: border-box; }
  .document-search input { min-width: 80px; width: 220px; flex: 0 1 220px; }
  .replace-input { width: 100%; }
  .document-search input:focus,
  .replace-input:focus { outline: 1px solid var(--accent-color); border-color: var(--accent-color); }
  .search-count { min-width: 48px; text-align: center; font-size: 12px; font-variant-numeric: tabular-nums; }
  button { display: inline-flex; align-items: center; justify-content: center; min-height: 28px; min-width: 28px;
    padding: 4px; border: 1px solid transparent; border-radius: 4px; background: transparent; color: inherit; cursor: pointer; font: inherit; }
  button:hover:not(:disabled) { background: var(--bg-menu-hover); }
  button:focus-visible { outline: 1px solid var(--accent-color); outline-offset: 1px; }
  button:disabled { opacity: .35; cursor: default; }
  .search-toggle { color: var(--text-muted); }
  .search-toggle.active { border-color: color-mix(in srgb, var(--accent-color) 65%, transparent);
    background: color-mix(in srgb, var(--accent-color) 18%, transparent); color: var(--text-color); }
  .search-toggle.active:hover:not(:disabled) { background: color-mix(in srgb, var(--accent-color) 26%, transparent); }
  .search-replace-trigger { gap: 5px; padding: 4px 8px; border-color: var(--border-color); background: var(--bg-window);
    font-size: 12px; white-space: nowrap; }
  .search-replace-trigger.active { border-color: color-mix(in srgb, var(--accent-color) 65%, transparent);
    background: color-mix(in srgb, var(--accent-color) 14%, var(--bg-window)); }
  .source-link { font-size: 12px; padding-inline: 8px; }
  .document-search-replace-popup { position: fixed; z-index: 200; padding: 10px 12px; border: 1px solid var(--border-color);
    border-radius: 8px; background: var(--bg-modal); color: var(--text-color); box-shadow: var(--shadow-menu);
    display: flex; flex-direction: column; gap: 8px; box-sizing: border-box; font-family: var(--font-ui); }
  .replace-popup-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .replace-popup-title-row { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
  .replace-popup-title-row strong { font-size: 12.5px; font-weight: 600; }
  .replace-popup-count { font-size: 11px; color: var(--text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .replace-popup-close { min-width: 24px; min-height: 24px; padding: 2px; color: var(--text-muted); }
  .replace-popup-actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
  .replace-cancel,
  .replace-apply { min-height: 28px; padding: 4px 12px; font-size: 12px; border-color: var(--border-color); }
  .replace-cancel { background: var(--bg-window); }
  .replace-apply { background: var(--accent-color); border-color: var(--accent-color); color: #ffffff; font-weight: 500; }
  .replace-apply:hover:not(:disabled) { background: var(--accent-color); filter: brightness(1.08); }
</style>
