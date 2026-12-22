<script lang="ts">
  import { getAdditionalRenderThemeStyle } from '$lib/render-theme-fields';
  import { ask, message } from "@tauri-apps/plugin-dialog";
  import { ChevronDown, Copy, Minus, Square, Plus, X } from "@lucide/svelte";
  import {
    configurableDocumentFormatCategories,
    configurableDocumentFormats,
    createDefaultDocumentFeatureSettings,
    createDocumentRenderCache,
    defaultNewDocumentFormatId,
    getDocumentDiagnostic,
    getDocumentFormatById,
    getDocumentFormatForContent,
    getNewDocumentInitialContent,
    getSuggestedFileExtensionForContent,
    isDocumentFormatEditEnabled,
    isDocumentFormatRenderEnabled,
    normalizeDocumentFeatureSettings,
    getOpenFileDialogFilters,
    parseDocumentForRender,
    getSaveFileDialogFilters
  } from "$lib/document-formats";
  import type { DocumentDiagnostic, DocumentFeatureSettings, DocumentFormatCategory, DocumentFormatId } from "$lib/document-formats";
  import type { Token } from "$lib/render-tokenizer";
  import { getScriptRuns, getWrapRuns } from "$lib/script-coloring";
  import { hasWordCharacterBefore } from "$lib/quote-boundaries";
  import MarkdownRichBlockView from '$lib/MarkdownRichBlock.svelte';
  import { getRichTextBoundary, getRichTextOffsetAtPoint, getRichSelectionRanges } from '$lib/markdown-rich-geometry';
  import { findMarkdownAnchorLine, type MarkdownRichBlock } from '$lib/markdown-rich-text';
  import { MarkdownPresentationCache } from '$lib/markdown-presentation';
  import { deleteRenderedSelection, replaceMarkdownSelection, repairMarkdownInput } from '$lib/markdown-edit';
  import { getEditorInputMergeKey } from '$lib/editor-input';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import { getCheckboxEnterEdit, getCheckboxMarkerAtStart } from "$lib/checkbox-markers";
  import {
    findPreviousConnectedListMarker,
    formatListMarker,
    getEmptyListExit,
    getInitialLabelForKind,
    getListContinuationIndent,
    getListMarkerAtStart,
    getListMarkerBackspaceEdit,
    getListMarkerBodyStart,
    getNestedMarkerReplacement,
    getTextColumns,
    getNextListMarkerLabel,
    indentRenderLines,
    inferOrderedListMarkerKind,
    renumberFollowingListMarkerSequence,
    syncOrderedListsAfterEdit,
    type EmptyListExit,
    type ListMarker
  } from "$lib/list-markers";
  import { selectionCaret } from '$lib/editor-selection';
  import { getListBreakOffset, getMarkdownEditIndex, getInlineEditIndex, withDisclosureState, renderedDeletion } from '$lib/render-edit-model';
  import { adjacentVisualRow, lowerBound } from '$lib/editor-navigation';
  import { EditorUndoHistory, EditorUndoWindowBudget, type EditorSelection, type EditorSnapshot, type EditorUndoHistoryState } from "$lib/editor-undo";
  import { adjacentTextOffset, caretSelection, cloneMultiCaret, normalizeMultiCaret, type CaretRange,
    type CaretReplacement, type MultiCaretSelection } from '$lib/multi-caret';
  import { MultiCaretController, type CaretGeometry } from '$lib/multi-caret-controller';
  import { createTextareaGeometry } from '$lib/textarea-geometry';
  import {
    activateEditorTab as activateEditorSessionTab,
    createEditorSession,
    getActiveEditorTab,
    getActiveEditorTabIndex,
    setEditorSessionTabs,
    updateEditorTab,
    type EditorTab,
    type EditorTabUpdates,
    type TextEncoding
  } from "$lib/editor-session";
  import {
    getTabDragPreviewPosition,
    getTabDropIndex,
    insertTabItem,
    isPointInsideTabDock,
    reorderTabItems,
    shouldReplaceDetachedWindowPlaceholder,
    tabDetachTargetClaimDelayMs,
    type TabDragMetadata
  } from "$lib/tab-drag";
  import {
    createDefaultMarkdownRenderSettings,
    markdownHeadingLevels,
    normalizeMarkdownRenderSettings,
    type MarkdownHeadingLevel,
    type MarkdownRenderSettings
  } from "$lib/markdown-settings";
  import { flushSync, onDestroy, tick, untrack } from "svelte";
  import AboutDialog from "$lib/AboutDialog.svelte";
  import EditorMenuBar from "$lib/EditorMenuBar.svelte";
  import DocumentSearch from '$lib/DocumentSearch.svelte';
  import {
    findDocumentMatches,
    findMatchFromOffset,
    replaceAllDocumentMatches,
    buildSearchScrollbarMarkers,
    measureTextareaMatchCenters,
    clipSearchRect,
    getSearchClipRect,
    measureTextareaMatches,
    getDelimitedSearchCells,
    getSearchRangeRects,
    type SearchMatch,
    type SearchRect,
    type SearchScrollbarMarker,
    type SearchScrollbarTrack
  } from '$lib/document-search';
  import SettingsWindow from "$lib/SettingsWindow.svelte";
  import {
    getLanguageNativeName,
    isRtlLocale,
    resolveSystemLocale,
    supportedLanguages,
    translate,
    type AppLocale,
    type LanguagePreference,
    type TranslationKey,
    type TranslationValues
  } from "$lib/i18n";
  import TableEditor from "$lib/TableEditor.svelte";
  import {
    parseMarkdownTables, replaceMarkdownTable, getMarkdownTableCaretIndex,
    type MarkdownTableBlock
  } from "$lib/markdown-table";
  import type { TableDocument, TableCellSelection, TableDocumentChangeOptions } from "$lib/table-document";
  import { createMarkdownTableGeometry, getMarkdownTableBoundaryRect } from '$lib/markdown-table-geometry';
  import { APP_VERSION_FALLBACK } from "$lib/app-metadata";
  import {
    checkForAppUpdate,
    closeAppUpdate,
    getInstalledAppVersion,
    installAppUpdate,
    type DownloadEvent,
    type Update
  } from "$lib/app-updater";
  import {
    parseDelimitedTableWithinCellLimit,
    serializeDelimitedTable,
    type DelimitedTableDocument,
    type DelimitedTableSeparator
  } from "$lib/delimited-table";
  import {
    MAX_ENHANCED_RENDER_CHARS,
    MAX_ENHANCED_RENDER_LINES,
    MAX_INTERACTIVE_TABLE_CELLS
  } from "$lib/render-budgets";
  import {
    contentOffsetToTextareaOffset,
    createTextOffsetIndex,
    textareaOffsetToContentOffset,
    type TextOffsetIndex
  } from "$lib/text-offset-index";
  import { getPreferredNewline, getSnapshotFromTextareaInput } from "$lib/editor-input";
  import { EditorCommandPipeline } from "$lib/editor-command-pipeline";
  import { getEditorDuplicationEdit } from "$lib/editor-duplication";
  import {
    applyTextFormattingEdit,
    getTextFormattingCommandFromEvent,
    isFormattingCommandSupportedForFormat
  } from "$lib/text-formatting";
  import { getArrowSubstitutionSpaceEdit } from "$lib/arrow-substitution";
  import { getJsonPairEnterEdit } from "$lib/json-pair-enter";
  import { alignKeyValue, getKeyValueStart } from "$lib/key-value-wrapping";
  import {
    createPairedDelimiterIndex,
    getPairedDelimiterHighlightAtCaret,
    getLocalPairedDelimiterHighlight
  } from "$lib/paired-delimiter-highlighting";
  import {
    canInsertMarkdownHeadingReplacementMarker,
    getMarkdownHeadingSpaceEdit
  } from "$lib/markdown-heading-edit";
  import { findOpenFileTab } from "$lib/file-tabs";
  import {
    countDocumentCharacters,
    countMultiCaretSelectedCharacters,
    DocumentCharacterCountCache,
    DocumentSelectionCharacterCountCache
  } from "$lib/document-stats";
  import { BoundedLruCache, BoundedRecentSet } from "$lib/bounded-collections";
  import {
    canInsertAutoPairAt,
    createDefaultAutoPairAllowedFollowingStrings,
    getAutoPairSelectionWrapEdit,
    hasOpenQuoteBeforeCaret,
    hasSymmetricRepeatedQuoteAtCaret
  } from "$lib/auto-pair";
  import { getTextChange, type TextChange } from "$lib/text-change";
  import {
    createEditorLineLayoutCache,
    createFencedCodeBlockCache,
    getEditorLineLayout,
    getFencedCodeBlockRanges,
    type FencedCodeBlockRange,
    type RenderedLineHeightMeasurements,
    type RenderListLineLayout
  } from "$lib/editor-layout";
  import { getEditorScrollHeight, getRenderWheelScrollDelta } from "$lib/editor-scroll-extent";
  import {
    desktopFiles,
    type OpenedTextFile as OpenedFile,
    type SavedTextFile as SavedFile
  } from "$lib/desktop-file-service";
  import {
    desktopWindows,
    type DesktopEvent as TauriEvent,
    type DesktopUnlisten as UnlistenFn,
    type DesktopWindowHandle
  } from "$lib/desktop-window-service";
  import {
    createBrowserRenderViewportScheduler,
    RenderViewportController
  } from "$lib/render-viewport-controller";
  import {
    createBrowserDocumentDiagnosticWorkerClient,
    DocumentDiagnosticCancelledError
  } from "$lib/document-diagnostic-client";
  import {
    parseSettingsFile,
    serializeSettingsFile,
    type AppSettingsSnapshot,
    type SettingsImportErrorReason,
    type SettingsThemePalette
  } from "$lib/settings-transfer";
  import { SettingsRepository } from "$lib/settings-repository";
  import {
    getColorCodeStyle,
    getColorInputValue,
    getReadableTextColor,
    normalizeHexColor,
    getSystemDefaultColors
  } from "$lib/theme-colors";
  import {
    createRenderedTextBoundaryIndex,
    findClosestRenderedTextOffset,
    getNativeCaretTextOffsetAtPoint,
    type RenderedTextBoundary
  } from "$lib/rendered-text-geometry";

  interface TabTransferPayload {
    transferId: string;
    sourceWindowLabel: string;
    tab: EditorTab;
    undoHistory: EditorUndoHistoryState;
  }

  interface TabTransferRequest extends TabDragMetadata {
    targetWindowLabel: string;
    dropIndex: number;
  }

  interface TabTransferDelivery extends TabTransferPayload {
    dropIndex: number;
  }

  interface TabTransferAccepted {
    transferId: string;
    targetWindowLabel: string;
  }

  interface TabDragPreviewPresentation {
    previewTitle: string;
    previewIsDirty: boolean;
    previewWidth: number;
    previewOffsetX: number;
    previewOffsetY: number;
  }

  interface OutgoingTabTransfer extends TabTransferPayload, TabDragPreviewPresentation {
    receiverRequested: boolean;
    handledInCurrentWindow: boolean;
    hasLeftDock: boolean;
    screenX: number;
    screenY: number;
    detachTimer: ReturnType<typeof setTimeout> | null;
    expiryTimer: ReturnType<typeof setTimeout> | null;
  }

  interface TabPointerDragPayload extends TabDragMetadata, TabDragPreviewPresentation {
    screenX: number;
    screenY: number;
  }

  interface PendingPointerTabDrag {
    pointerId: number;
    tabId: string;
    startClientX: number;
    startClientY: number;
    lastScreenX: number;
    lastScreenY: number;
    previewWidth: number;
    previewOffsetX: number;
    previewOffsetY: number;
    transferId: string | null;
  }

  interface TabDragPreview extends TabDragPreviewPresentation {
    transferId: string;
    left: number;
    top: number;
  }


  let nextTabId = 1;
  let nextUntitledNumber = 1;
  const invalidFileNameCharsPattern = /[<>:"/\\|?*\x00-\x1F]/g;
  const isBrowser = typeof window !== 'undefined';
  function createBrowserSettingsRepository(): SettingsRepository | null {
    if (!isBrowser) return null;
    try {
      return new SettingsRepository(window.localStorage);
    } catch {
      return null;
    }
  }
  const settingsRepository = createBrowserSettingsRepository();
  const documentRenderCache = createDocumentRenderCache();
  const editorLineLayoutCache = createEditorLineLayoutCache();
  const fencedCodeBlockCache = createFencedCodeBlockCache();
  const documentDiagnosticWorkerClient = isBrowser && typeof Worker !== 'undefined'
    ? createBrowserDocumentDiagnosticWorkerClient()
    : null;
  let documentDiagnosticRequestId = 0;


  const tabTransferRequestEvent = 'text-pad-tab-transfer-request';
  const tabTransferDeliveryEvent = 'text-pad-tab-transfer-delivery';
  const tabTransferAcceptedEvent = 'text-pad-tab-transfer-accepted';
  const tabPointerDragMoveEvent = 'text-pad-tab-pointer-move';
  const tabPointerDragDropEvent = 'text-pad-tab-pointer-drop';
  const tabTransferIdQueryKey = 'tabTransferId';
  const tabTransferSourceQueryKey = 'tabTransferSource';
  let systemLocale = $state<AppLocale>(resolveSystemLocale(isBrowser ? navigator.languages : []));
  let languagePreference = $state<LanguagePreference>('system');
  let defaultNewDocumentFormat = $state<DocumentFormatId>(defaultNewDocumentFormatId);
  let separateVirtualDesktopWindows = $state(true);
  const supportsVirtualDesktopWindows = isBrowser && /\bWindows\b/i.test(navigator.userAgent);
  let windowRoutingUpdate = Promise.resolve();
  let locale = $derived<AppLocale>(languagePreference === 'system' ? systemLocale : languagePreference);
  let untitledFileName = $derived(translate(locale, 'app.untitled'));

  function t(key: TranslationKey, values: TranslationValues = {}) {
    return translate(locale, key, values);
  }

  function hasTauriRuntime(): boolean {
    return isBrowser && desktopWindows.isAvailable();
  }

  function getStartupTabTransferMetadata(): TabDragMetadata | null {
    if (!isBrowser) return null;
    const searchParams = new URLSearchParams(window.location.search);
    const transferId = searchParams.get(tabTransferIdQueryKey);
    const sourceWindowLabel = searchParams.get(tabTransferSourceQueryKey);
    return transferId && sourceWindowLabel ? { transferId, sourceWindowLabel } : null;
  }

  function getCurrentEditorWindowLabel(): string {
    return desktopWindows.currentLabel();
  }
  function getInitialIsSettingsWindow(): boolean {
    return desktopWindows.currentLabel() === 'settings';
  }

  function getFileNameFromPath(path: string): string {
    const parts = path.split(/[/\\]/);
    return parts[parts.length - 1] || path;
  }

  function getNextUntitledFileName(): string {
    const name = nextUntitledNumber === 1 ? untitledFileName : `${untitledFileName} ${nextUntitledNumber}`;
    nextUntitledNumber += 1;
    return name;
  }

  const titleGraphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

  function getFirstLineTitle(content: string): string {
    const lineBreakIndex = content.search(/[\r\n]/);
    const firstLineEnd = lineBreakIndex === -1 ? content.length : lineBreakIndex;
    const firstLine = content.slice(0, firstLineEnd).trim();
    let title = '';
    let characterCount = 0;
    for (const { segment } of titleGraphemeSegmenter.segment(firstLine)) {
      title += segment;
      if (++characterCount === 20) break;
    }
    return title || untitledFileName;
  }

  function getUnsavedDocumentTitle(
    content: string,
    selectedFormatId: DocumentFormatId | null
  ): string {
    return selectedFormatId !== null && content === getNewDocumentInitialContent(selectedFormatId)
      ? untitledFileName
      : getFirstLineTitle(content);
  }

  function getDisplayFileName(
    tab: Pick<EditorTab, 'filePath' | 'fileName' | 'fileContent' | 'selectedDocumentFormatId'>
  ): string {
    return tab.filePath
      ? tab.fileName
      : getUnsavedDocumentTitle(tab.fileContent, tab.selectedDocumentFormatId);
  }

  function getCurrentWindowTitle(): string {
    if (isSettingsWindow) return t('settings.windowTitle');
    const displayName = getDisplayFileName({
      filePath,
      fileName,
      fileContent,
      selectedDocumentFormatId
    });
    return `${isDirty ? '*' : ''}${t('app.windowTitle', { fileName: displayName })}`;
  }

  function getUnsavedFileNameFromContent(
    content: string,
    selectedFormatId: DocumentFormatId | null
  ): string {
    const selectedFormat = getDocumentFormatById(selectedFormatId);
    const suggestedExtension = selectedFormat?.defaultExtension
      ?? getSuggestedFileExtensionForContent(content);
    const firstLineTitle = getUnsavedDocumentTitle(content, selectedFormatId);
    const suggestedTitle = suggestedExtension === "json" && /^[{\[]\s*$/.test(firstLineTitle)
      ? untitledFileName
      : firstLineTitle;
    const fileNameBase = suggestedTitle
      .replace(invalidFileNameCharsPattern, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[. ]+$/g, "") || untitledFileName;

    return /\.[^./\\]+$/.test(fileNameBase) ? fileNameBase : `${fileNameBase}.${suggestedExtension}`;
  }

  function getSuggestedSaveFileName(tab: EditorTab): string {
    return tab.filePath
      ? tab.fileName
      : getUnsavedFileNameFromContent(tab.fileContent, tab.selectedDocumentFormatId);
  }

  function createEditorTab(options: Partial<Pick<EditorTab, 'filePath' | 'fileName' | 'fileContent' | 'selectedDocumentFormatId' | 'encoding' | 'isDirty'>> = {}): EditorTab {
    const nextFilePath = options.filePath ?? null;
    const nextSelectedDocumentFormatId = nextFilePath
      ? null
      : options.selectedDocumentFormatId === undefined
        ? defaultNewDocumentFormat
        : options.selectedDocumentFormatId;
    const nextFileContent = options.fileContent
      ?? (nextSelectedDocumentFormatId ? getNewDocumentInitialContent(nextSelectedDocumentFormatId) : '');
    return {
      id: `tab-${nextTabId++}`,
      filePath: nextFilePath,
      fileName: options.fileName ?? (nextFilePath ? getFileNameFromPath(nextFilePath) : getNextUntitledFileName()),
      fileContent: nextFileContent,
      selectedDocumentFormatId: nextSelectedDocumentFormatId,
      encoding: options.encoding ?? 'utf8',
      isDirty: options.isDirty ?? false,
      scrollTop: 0,
      scrollLeft: 0,
      selectionStart: 0,
      selectionEnd: 0,
      cursorLine: 1,
      cursorCol: 1,
      caretOffset: 0
    };
  }

  function getTabSnapshot(tab: EditorTab): EditorSnapshot {
    return {
      content: tab.fileContent,
      selection: {
        start: Math.min(tab.selectionStart, tab.fileContent.length),
        end: Math.min(tab.selectionEnd, tab.fileContent.length),
        ...(tab.selectionDirection === 'backward' ? { direction: 'backward' as const } : {})
      }
    };
  }

  const initialTab = createEditorTab();
  const undoHistories = new Map<string, EditorUndoHistory>([
    [initialTab.id, new EditorUndoHistory(getTabSnapshot(initialTab))]
  ]);
  let lastEditorSnapshot: EditorSnapshot = getTabSnapshot(initialTab);
  let editorActivationGeneration = 0;
  const undoWindowBudget = new EditorUndoWindowBudget(128 * 1024 * 1024);
  undoWindowBudget.touch(initialTab.id);
  let editorSession = $state(createEditorSession(initialTab));
  let tabs = $derived(editorSession.tabs);
  let tabOrderKey = $derived(tabs.map((tab) => tab.id).join(','));
  let activeTabId = $derived(editorSession.activeTabId);
  let activeTab = $derived(getActiveEditorTab(editorSession));
  const minimumTabWidth = 128;
  const preferredTabWidth = 150;
  const tabItemGap = 2;
  let tabListEl = $state<HTMLDivElement | null>(null);
  let titlebarTabsEl = $state<HTMLDivElement | null>(null);
  let isTabStripOverflowing = $state(false);
  let isTabOverflowMenuOpen = $state(false);
  let hiddenTabIds = $state<string[]>([]);
  let tabScrollThumbWidth = $state(0);
  let tabScrollThumbLeft = $state(0);
  let hiddenTabs = $derived(tabs.filter((tab) => hiddenTabIds.includes(tab.id)));
  let tabListPreferredWidth = $derived(
    tabs.length * preferredTabWidth + Math.max(0, tabs.length - 1) * tabItemGap
  );

  let draggedTabId = $state<string | null>(null);
  let tabDropIndex = $state<number | null>(null);
  let tabDropIndicatorLeft = $state(0);
  let isTabDockDropTarget = $state(false);
  let pendingPointerTabDrag: PendingPointerTabDrag | null = null;
  let tabDragPreview = $state<TabDragPreview | null>(null);
  let suppressedTabClickId: string | null = null;
  let foreignTabDragTransferId: string | null = null;
  const outgoingTabTransfers = new Map<string, OutgoingTabTransfer>();
  const receivedTabTransferIds = new BoundedRecentSet<string>(256);
  const pendingIncomingTransferResolvers = new Map<string, (received: boolean) => void>();
  let tabTransferListenersPromise: Promise<UnlistenFn[]> | null = null;
  const startupTabTransferMetadata = getStartupTabTransferMetadata();
  let filePath = $derived(activeTab?.filePath ?? null);
  let fileName = $derived(activeTab ? getDisplayFileName(activeTab) : untitledFileName);
  let fileContent = $derived(activeTab?.fileContent ?? '');
  let selectedDocumentFormatId = $derived(activeTab?.selectedDocumentFormatId ?? null);
  let textOffsetIndex = $state.raw<TextOffsetIndex>(createTextOffsetIndex(initialTab.fileContent));
  let latestContentChange = $state.raw<TextChange | null>(null);
  const characterCountCache = new DocumentCharacterCountCache();
  const selectionCharacterCountCache = new DocumentSelectionCharacterCountCache();
  let delimitedTableSelectionCount = $state<number | null>(null);
  let fileEncoding = $derived<TextEncoding>(activeTab?.encoding ?? 'utf8');
  let isDirty = $derived(activeTab?.isDirty ?? false);
  let isNewDocumentFormatPickerOpen = $state(false);
  let newDocumentFormatTriggerEl = $state<HTMLButtonElement | null>(null);
  let newDocumentFormatPickerEl = $state<HTMLDivElement | null>(null);
  let isLoading = $state<boolean>(false);
  let errorMsg = $state<string | null>(null);
  let isHandlingCloseRequest = false;
  let hasFocusedEditorOnStartup = false;
  let hasShownMainWindowOnStartup = false;
  let hasLoadedStartupFiles = false;
  let receivesFileOpenRequests = $state(false);
  let lastScheduledOpenPaths = '';
  let pendingFileOpenTask = Promise.resolve();
  let hasCheckedForUpdateOnStartup = false;
  let startupUpdateTimer: ReturnType<typeof setTimeout> | null = null;
  let transientStatusTimer: ReturnType<typeof setTimeout> | null = null;
  let isWindowMaximized = $state<boolean>(false);
  let transientStatusMessage = $state<string | null>(null);
  let isCheckingForUpdate = $state<boolean>(false);
  let isInstallingUpdate = $state<boolean>(false);
  let availableAppUpdate = $state.raw<Update | null>(null);
  let isAboutDialogOpen = $state<boolean>(false);
  let installedAppVersion = $state<string>(APP_VERSION_FALLBACK);

  // 커서 상태 추적
  let cursorLine = $derived(activeTab?.cursorLine ?? 1);
  let cursorCol = $derived(activeTab?.cursorCol ?? 1);
  let caretOffset = $derived(activeTab?.caretOffset ?? 0);
  let editorCaretColor = $state<string>('var(--color-caret, var(--color-render-text))');
  let editorCursorStyle = $state<string>('text');
  let hasEditorSelection = $state<boolean>(false);
  let steadyEditorCaretVisible = $state<boolean>(false);
  let steadyEditorCaretCollapsed = $state<boolean>(true);
  let steadyEditorCaretLeft = $state<number>(12);
  let steadyEditorCaretTop = $state<number>(8);
  let steadyEditorCaretHeight = $state<number>(22);
  interface RenderPairDecoration {
    offset: number;
    left: number;
    top: number;
    width: number;
    height: number;
  }
  let renderedPairDecorations = $state<RenderPairDecoration[]>([]);
  let steadyEditorCaretBlinkKey = $state<number>(0);
  let isEditorFocused = $state<boolean>(false);
  let editorTextMeasureCanvas: HTMLCanvasElement | null = null;
  let editorTextMeasureContext: CanvasRenderingContext2D | null = null;
  let editorTextMeasureFont = '';
  let editorTextWidthCache = new BoundedLruCache<string, number>(12000);
  const renderedSelectionHighlightName = 'render-selection';
  const supportsRenderedHighlights = isBrowser
    && typeof Highlight === 'function'
    && typeof CSS !== 'undefined'
    && !!CSS.highlights;
  let renderedHighlightFrame: number | null = null;
  let renderedSelectionDecorations = $state<Array<{left: number; top: number; width: number; height: number}>>([]);
  let searchPanel = $state<{
    focus: () => void;
    isReplacePopupOpen: () => boolean;
    closeReplacePopup: (restoreFocus?: boolean) => void;
  }>();
  let isSearchOpen = $state(false);
  let searchQuery = $state('');
  let searchCaseSensitive = $state(true);
  let searchOffset = $state(0);
  let searchHiddenMatch = $state(false);
  let searchDecorations = $state<Array<SearchRect & { start: number; active: boolean }>>([]);
  let searchScrollbarTrack = $state<SearchScrollbarTrack | null>(null);
  let searchScrollbarMarkers = $state<SearchScrollbarMarker[]>([]);
  let editorAreaEl = $state<HTMLElement | null>(null);
  let sourceScrollbarCentersCache: {
    content: string;
    query: string;
    caseSensitive: boolean;
    clientWidth: number;
    fontSize: number;
    tabSize: number;
    centers: number[];
    scrollHeight: number;
  } | null = null;
  let searchMatches = $derived(isSearchOpen ? findDocumentMatches(fileContent, searchQuery, { caseSensitive: searchCaseSensitive }) : []);
  let searchIndex = $derived(searchMatches.length ? findMatchFromOffset(searchMatches, searchOffset) % searchMatches.length : -1);
  let currentSearchMatch = $derived(searchMatches[searchIndex]);
  let searchRevealGeneration = 0;

  // 메뉴 및 설정 상태 추적
  let openDropdown = $state<'file' | 'edit' | 'help' | null>(null);
  type SettingsTransferStatus = { kind: 'success' | 'warning' | 'error'; message: string };
  let settingsTransferStatus = $state<SettingsTransferStatus | null>(null);
  let isSettingsTransferBusy = $state<boolean>(false);
  let hasCenteredSettingsWindowThisSession = false;

  // 폰트 크기 이원화
  let sourceFontSize = $state<number>(11);
  let renderFontSize = $state<number>(11);

  // 렌더 모드 상태
  let isRenderMode = $state<boolean>(true); // 기본값은 렌더 모드
  let renderAutoPairEditing = $state<boolean>(true);
  let renderAutoPairAllowedFollowingStrings = $state<string[]>(createDefaultAutoPairAllowedFollowingStrings());
  let renderAutoSymbolSubstitution = $state<boolean>(true);
  let renderPreserveIndentOnEnter = $state<boolean>(true);
  let delimitedTableHighlightHeader = $state<boolean>(true);
  let delimitedTableShowRowIndices = $state<boolean>(true);
  let delimitedTableAnimateReorder = $state<boolean>(true);
  let delimitedTableReorderDurationMs = $state<number>(150);
  let documentFeatureSettings = $state<DocumentFeatureSettings>(createDefaultDocumentFeatureSettings());
  let markdownRenderSettings = $state<MarkdownRenderSettings>(createDefaultMarkdownRenderSettings());
  let currentFontSize = $derived(isRenderMode ? renderFontSize : sourceFontSize);
  let tabSize = $state<number>(4);          // 기본 들여쓰기 탭 4칸
  let scrollTop = $derived(activeTab?.scrollTop ?? 0);
  let scrollLeft = $derived(activeTab?.scrollLeft ?? 0);
  let measuredLineHeight = $state<number>(22);
  let clientHeight = $state<number>(500);
  let isRenderWrapSettling = $state<boolean>(false);
  let pendingNativeInput: { before: EditorSnapshot; inputType: string; isComposing: boolean } | null = null;
  let isComposingEditorText = false;
  let multiCaret = $state<MultiCaretSelection | null>(null);
  let multiCaretDecorations = $state<Array<{ left: number; top: number; height: number; offset: number; primary: boolean }>>([]);
  let multiSourceSelectionDecorations = $state<SearchRect[]>([]);
  const multiCaretController = new MultiCaretController({
    input: () => textareaEl,
    scroller: () => shouldRenderHighlightLayer ? editorViewportEl : textareaEl,
    read: getCurrentEditorSnapshot,
    select: setMultiCaretSelection,
    apply: (before, after, mergeKey) => commitEditorEdit(before, after, { mergeKey, keepRenderCaretVisible: true }),
    geometry: createMultiCaretGeometry,
    safe: safeMultiCaretOffset,
    replacement: getMultiCaretReplacement,
    deletion: getMultiCaretDeletion,
    closeGroup: closeActiveUndoGroup,
    lineHeight: () => measuredLineHeight,
    tabText: () => isRenderMode ? editorIndentUnit : '\t',
    enabled: () => !!textareaEl && !shouldShowDelimitedTableEditor && !isComposingEditorText
  });
  let renderCompositionRepair: { tabId: string; repair: (after: EditorSnapshot) => EditorSnapshot } | null = null;

  let textareaEl = $state<HTMLTextAreaElement | null>(null);
  let editorViewportEl = $state<HTMLDivElement | null>(null);
  let renderedLineHeightMeasurements = $state<RenderedLineHeightMeasurements>({
    content: '',
    context: '',
    heights: {}
  });
  let renderedLineResizeObserver: ResizeObserver | null = null;

  // 테마 모드: 'system' | 'light' | 'dark'
  let themeMode = $state<'system' | 'light' | 'dark'>('system');

  // 현재 시스템 테마 추적
  let systemIsDark = $state<boolean>(false);
  let currentTheme = $derived(themeMode === 'system' ? (systemIsDark ? 'dark' : 'light') : themeMode);

  type ThemeColors = SettingsThemePalette;

  let lightColors = $state<ThemeColors>(getSystemDefaultColors(false));
  let darkColors = $state<ThemeColors>(getSystemDefaultColors(true));

  // 현재 적용되는 테마 색상
  let activeColors = $derived(currentTheme === 'dark' ? darkColors : lightColors);

  // 설정창이 독립 윈도우로 떴는지 감지하는 상태
  let isSettingsWindow = $state<boolean>(getInitialIsSettingsWindow());

  const notepadFontFamilyCSS = '"Consolas", "Courier New", "Malgun Gothic", monospace';
  let renderFontFamily = $state<string>('nanum-gothic');
  let currentRenderFontFamilyCSS = $derived(
    renderFontFamily === 'nanum-gothic' ? "'Nanum Gothic', 'NanumGothic', 'Malgun Gothic', sans-serif" :
    renderFontFamily === 'jetbrains-mono' ? "'JetBrains Mono', 'D2Coding', 'Nanum Gothic Coding', 'Fira Code', monospace" :
    renderFontFamily === 'fira-code' ? "'Fira Code', 'D2Coding', 'Nanum Gothic Coding', 'JetBrains Mono', monospace" :
    renderFontFamily === 'roboto-mono' ? "'Roboto Mono', 'D2Coding', 'Nanum Gothic Coding', monospace" :
    renderFontFamily === 'd2coding' ? "'D2Coding', 'D2coding', 'Nanum Gothic Coding', monospace" :
    renderFontFamily === 'nanum-gothic-coding' ? "'Nanum Gothic Coding', 'D2Coding', monospace" :
    renderFontFamily === 'cascadia-mono' ? "'Cascadia Mono', 'Cascadia Code', 'D2Coding', 'Nanum Gothic Coding', monospace" :
    renderFontFamily === 'consolas' ? "'Consolas', 'D2Coding', 'Nanum Gothic Coding', monospace" :
    renderFontFamily === 'notepad' ? notepadFontFamilyCSS :
    "'Nanum Gothic', 'NanumGothic', 'Malgun Gothic', sans-serif"
  );

  let canPersistPreferences = $state<boolean>(false);
  function getCloseSaveButtons() {
    return {
      yes: t('dialog.saveChanges.save'),
      no: t('dialog.saveChanges.dontSave'),
      cancel: t('dialog.saveChanges.cancel')
    };
  }

  const fileErrorTranslationKeys: Partial<Record<string, TranslationKey>> = {
    file_too_large: 'error.fileTooLarge',
    too_many_lines: 'error.tooManyLines',
    path_not_approved: 'error.pathNotApproved',
    invalid_data: 'error.invalidData',
    invalid_path: 'error.invalidPath',
    state_error: 'error.fileState'
  };

  function getErrorPayload(error: unknown): { code?: unknown; message?: unknown } | null {
    if (error && typeof error === 'object') return error as { code?: unknown; message?: unknown };
    if (typeof error !== 'string') return null;
    try {
      const parsed = JSON.parse(error);
      return parsed && typeof parsed === 'object'
        ? parsed as { code?: unknown; message?: unknown }
        : null;
    } catch {
      return null;
    }
  }

  function getErrorDetail(error: unknown): string {
    const payload = getErrorPayload(error);
    if (typeof payload?.code === 'string') {
      const translationKey = fileErrorTranslationKeys[payload.code];
      if (translationKey) return t(translationKey);
    }
    if (typeof payload?.message === 'string') return payload.message;
    return typeof error === 'string' ? error : String(error);
  }

  function localizeError(key: TranslationKey, error: unknown): string {
    return t(key, { detail: getErrorDetail(error) });
  }
  const renderAutoClosingPairs: Record<string, string> = {
    '(': ')',
    '[': ']',
    '{': '}',
    '"': '"',
    "'": "'",
    '`': '`'
  };
  const renderAutoClosingCharacters = new Set(Object.values(renderAutoClosingPairs));

  const editorIndentUnit = '    ';
  const editorHorizontalPadding = 24;
  const fencedCodeHorizontalPadding = 12;
  const editorTopPadding = 8;
  const editorBottomPadding = 8;
  const virtualLineOverscan = 8;
  const editorResizeDebounceMs = 80;
  const renderCaretRevealSettleDelayMs = 200;
  const delimitedTableReorderDurationMinMs = 50;
  const delimitedTableReorderDurationMaxMs = 2000;
  const delimitedTableReorderDurationStepMs = 50;
  const editorMovementKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
  let pendingRenderCaretMovementDirection: -1 | 0 | 1 = 0;
  let markdownHeadingReplacementCaret: number | null = null;
  let markdownSyntaxEditRange = $state<{
    tabId: string;
    start: number;
    end: number;
    mode: 'link-url' | 'empty-marker';
  } | null>(null);

  function getDocumentFormatsForCategory(category: DocumentFormatCategory) {
    return configurableDocumentFormats.filter((format) => category.formatIds.includes(format.id));
  }


  function getActiveTabIndex(): number {
    return getActiveEditorTabIndex(editorSession);
  }

  function getActiveTab(): EditorTab | null {
    return activeTab;
  }

  function updateTabById(tabId: string, updates: EditorTabUpdates) {
    editorSession = updateEditorTab(editorSession, tabId, updates);
  }

  function updateActiveTab(updates: EditorTabUpdates) {
    updateTabById(activeTabId, updates);
  }

  function replaceSessionTabs(nextTabs: EditorTab[], preferredActiveTabId = activeTabId) {
    editorSession = setEditorSessionTabs(editorSession, nextTabs, preferredActiveTabId);
  }

  function getUndoHistoryForTab(tab: EditorTab): EditorUndoHistory {
    let history = undoHistories.get(tab.id);
    if (!history) {
      history = new EditorUndoHistory(getTabSnapshot(tab));
      undoHistories.set(tab.id, history);
    }
    undoWindowBudget.touch(tab.id);
    return history;
  }

  function getActiveUndoHistory(): EditorUndoHistory {
    const activeTab = getActiveTab();
    if (activeTab) return getUndoHistoryForTab(activeTab);

    let history = undoHistories.get(activeTabId);
    if (!history) {
      history = new EditorUndoHistory(getCurrentEditorSnapshot());
      undoHistories.set(activeTabId, history);
    }
    undoWindowBudget.touch(activeTabId);
    return history;
  }

  function enforceUndoWindowBudget() {
    undoWindowBudget.enforce(undoHistories, activeTabId);
  }

  function resetUndoHistoryForTab(tab: EditorTab) {
    const history = new EditorUndoHistory(getTabSnapshot(tab));
    undoHistories.set(tab.id, history);
    undoWindowBudget.touch(tab.id);
    enforceUndoWindowBudget();
  }
  function markTabHistorySaved(tabId: string) {
    const tab = tabs.find((item) => item.id === tabId);
    const history = tab ? getUndoHistoryForTab(tab) : undoHistories.get(tabId);
    history?.markSaved();
  }

  function normalizeDelimitedTableReorderDuration(value: string | number | null): number {
    if (value === null || value === '') return 150;
    const parsed = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(parsed)) return 150;
    const stepped = Math.round(parsed / delimitedTableReorderDurationStepMs)
      * delimitedTableReorderDurationStepMs;
    return Math.max(
      delimitedTableReorderDurationMinMs,
      Math.min(stepped, delimitedTableReorderDurationMaxMs)
    );
  }

  function getTextOffsetIndex(content: string): TextOffsetIndex {
    return textOffsetIndex.content === content ? textOffsetIndex : createTextOffsetIndex(content);
  }

  function getTextareaSelectionInContent(content = fileContent): EditorSelection {
    if (!textareaEl) return { start: caretOffset, end: caretOffset };

    return {
      start: textareaOffsetToContentOffset(getTextOffsetIndex(content), textareaEl.selectionStart),
      end: textareaOffsetToContentOffset(getTextOffsetIndex(content), textareaEl.selectionEnd),
      ...(textareaEl.selectionDirection === 'backward' ? { direction: 'backward' as const } : {})
    };
  }

  function setTextareaSelectionFromContent(start: number, end: number, content = fileContent, direction: 'forward' | 'backward' = 'forward') {
    if (!textareaEl) return;

    const index = getTextOffsetIndex(content);
    textareaEl.setSelectionRange(contentOffsetToTextareaOffset(index, start), contentOffsetToTextareaOffset(index, end), direction);
  }


  function getCurrentEditorSelection(): EditorSelection {
    return getTextareaSelectionInContent();
  }

  function getCurrentEditorSnapshot(): EditorSnapshot {
    return {
      content: fileContent,
      selection: getCurrentEditorSelection(),
      ...(multiCaret ? { multiCaret: cloneMultiCaret(multiCaret) } : {})
    };
  }

  function safeMultiCaretOffset(offset: number, direction: -1 | 0 | 1): number | null {
    if (!shouldRenderHighlightLayer) return offset;
    if (markdownTableByLine.has(findLineIndexForOffset(offset))) return null;
    return getEditableRenderedCaretOffset(offset, direction);
  }

  function createMultiCaretGeometry(): CaretGeometry | null {
    if (!textareaEl) return null;
    if (shouldRenderHighlightLayer) return {
      rectAt: getRenderedCaretRectForOffset,
      offsetAt: getRenderedCaretOffsetAtPoint,
      dispose: () => {}
    };
    const geometry = createTextareaGeometry(textareaEl);
    const index = getTextOffsetIndex(fileContent);
    return {
      rectAt: offset => geometry.rectAt(contentOffsetToTextareaOffset(index, offset)),
      offsetAt: (x, y) => textareaOffsetToContentOffset(index, geometry.offsetAt(x, y)),
      dispose: geometry.dispose
    };
  }

  function setMultiCaretSelection(value: MultiCaretSelection) {
    if (!textareaEl) return;
    const normalized = normalizeMultiCaret(value, fileContent.length);
    const primary = normalized.ranges[normalized.primary];
    if (!primary) return;
    multiCaret = normalized.ranges.length > 1 ? normalized : null;
    const selection = caretSelection(primary);
    setTextareaSelectionFromContent(selection.start, selection.end);
    textareaEl.setSelectionRange(textareaEl.selectionStart, textareaEl.selectionEnd,
      primary.head < primary.anchor ? 'backward' : 'forward');
    prettyPrintCaretAffinity = null;
    updateCursorPosition();
    if (!shouldRenderHighlightLayer) {
      const geometry = createMultiCaretGeometry();
      const rect = geometry?.rectAt(primary.head);
      const viewport = textareaEl.getBoundingClientRect();
      if (rect && (rect.top < viewport.top || rect.bottom > viewport.bottom)) {
        textareaEl.scrollTop += rect.top < viewport.top ? rect.top - viewport.top : rect.bottom - viewport.bottom;
      }
      geometry?.dispose();
    }
  }

  function getMultiCaretReplacement(selection: EditorSelection, text: string): CaretReplacement | null {
    if (shouldRenderHighlightLayer && shouldBlockPartialFencedCodeSelectionEdit(selection.start, selection.end)) return null;
    if (!shouldRenderHighlightLayer || activeDocumentFormat.id !== 'markdown' || selection.start === selection.end
) {
      return { ...selection, text };
    }
    const result = getRenderSelectionEdit(fileContent, selection, text);
    // 공통 문자열의 반복 때문에 교체 위치가 다른 캐럿 너머로 이동하지 않게 선택 범위에 고정한다.
    let start = 0;
    while (start < selection.start && fileContent[start] === result.content[start]) start++;
    let suffix = 0;
    while (suffix < fileContent.length - selection.end && suffix < result.content.length - start
      && fileContent[fileContent.length - 1 - suffix] === result.content[result.content.length - 1 - suffix]) suffix++;
    return { start, end: fileContent.length - suffix, text: result.content.slice(start, result.content.length - suffix),
      caret: result.selection.end - start };
  }

  function getMultiCaretDeletion(range: CaretRange, direction: -1 | 1, word: boolean): EditorSelection | null {
    const selection = caretSelection(range);
    if (selection.start !== selection.end) return selection;
    if (shouldRenderHighlightLayer && !word) {
      const model = getRenderEditModel(range.head);
      if (model) return getRenderedDeletion(model, range.head, direction);
    }
    const adjacent = adjacentTextOffset(fileContent, range.head, direction, word);
    return { start: Math.min(range.head, adjacent), end: Math.max(range.head, adjacent) };
  }

  function handleMultiCaretCopy(event: ClipboardEvent) {
    const text = multiCaretController.copyText();
    if (text === null || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', text);
  }

  function handleMultiCaretCut(event: ClipboardEvent) {
    const text = multiCaretController.copyText();
    if (text === null || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', text);
    multiCaretController.cut();
  }

  function handleMultiCaretPaste(event: ClipboardEvent) {
    if (!multiCaret || !event.clipboardData) return;
    event.preventDefault();
    multiCaretController.insert(event.clipboardData.getData('text/plain'), null, true);
  }

  function syncMultiCaretDecorations() {
    multiCaretDecorations = [];
    multiSourceSelectionDecorations = [];
    if (!multiCaret || !textareaEl || !editorViewportEl || !isEditorFocused) return;
    const viewport = editorViewportEl.getBoundingClientRect();
    const scroll = editorViewportEl.scrollTop;
    const geometry = createMultiCaretGeometry();
    if (!geometry) return;
    try {
      multiCaretDecorations = multiCaret.ranges.flatMap((range, index) => {
        const rect = geometry.rectAt(range.head);
        if (!rect || rect.bottom <= viewport.top || rect.top >= viewport.bottom) return [];
        return [{ left: rect.left - viewport.left, top: rect.top - viewport.top + scroll,
          height: rect.height, offset: range.head, primary: index === multiCaret?.primary }];
      });
      if (!shouldRenderHighlightLayer) {
        const index = getTextOffsetIndex(fileContent);
        const ranges = multiCaret.ranges.filter((_, index) => index !== multiCaret?.primary).map(caretSelection);
        multiSourceSelectionDecorations = measureTextareaMatches(textareaEl, ranges.map(range => ({
          start: contentOffsetToTextareaOffset(index, range.start), end: contentOffsetToTextareaOffset(index, range.end)
        }))).flat().filter(rect => rect.width > 0 && rect.top < viewport.bottom && rect.top + rect.height > viewport.top)
          .map(rect => ({ ...rect, left: rect.left - viewport.left, top: rect.top - viewport.top + scroll }));
      }
    } finally { geometry.dispose(); }
  }

  $effect(() => {
    void [multiCaret, fileContent, isEditorFocused, scrollTop, scrollLeft, measuredLineHeight, liveEditorViewportWidth];
    untrack(scheduleRenderedHighlights);
  });

  function setLastEditorSnapshot(snapshot: EditorSnapshot) {
    lastEditorSnapshot = {
      content: snapshot.content,
      selection: { ...snapshot.selection },
      ...(snapshot.multiCaret ? { multiCaret: cloneMultiCaret(snapshot.multiCaret) } : {})
    };
  }

  function closeActiveUndoGroup() {
    getActiveUndoHistory().closeGroup();
  }

  function captureActiveEditorView() {
    if (pendingInlineColorEditBefore) {
      finishInlineColorPickerEdit();
    }

    const tab = getActiveTab();
    if (!tab) return;

    const nextFileName = filePath
      ? fileName
      : getUnsavedDocumentTitle(fileContent, selectedDocumentFormatId);
    const nextIsDirty = getUndoHistoryForTab(tab).isDirty();
    const selection = getCurrentEditorSelection();
    const scrollElement = isRenderMode && isEnhancedDocumentWithinBudget
      ? editorViewportEl
      : textareaEl;

    updateActiveTab({
      fileName: nextFileName,
      isDirty: nextIsDirty,
      scrollTop: scrollElement?.scrollTop ?? tab.scrollTop,
      scrollLeft: scrollElement?.scrollLeft ?? tab.scrollLeft,
      selectionStart: selection.start,
      selectionEnd: selection.end,
      selectionDirection: selection.direction
    });
  }

  function restoreEditorView(tab: EditorTab, activationGeneration: number) {
    editorCursorStyle = 'text';
    clearInlineColorPickerState();

    requestAnimationFrame(() => {
      if (
        !textareaEl
        || editorActivationGeneration !== activationGeneration
        || activeTabId !== tab.id
      ) return;
      const selectionStart = Math.min(tab.selectionStart, fileContent.length);
      const selectionEnd = Math.min(tab.selectionEnd, fileContent.length);

      textareaEl.focus({ preventScroll: true });
      setTextareaSelectionFromContent(selectionStart, selectionEnd, fileContent, tab.selectionDirection);
      if (isRenderMode && isEnhancedDocumentWithinBudget) {
        textareaEl.scrollTop = 0;
        if (editorViewportEl) editorViewportEl.scrollTop = tab.scrollTop;
      } else {
        textareaEl.scrollTop = tab.scrollTop;
      }
      textareaEl.scrollLeft = tab.scrollLeft;
      syncCursorState(false);
    });
  }

  function loadTabIntoEditor(tab: EditorTab) {
    multiCaretController.reset();
    multiCaret = null;
    const history = getUndoHistoryForTab(tab);
    const nextIsDirty = history.isDirty();
    const nextTab = nextIsDirty === tab.isDirty
      ? tab
      : { ...tab, isDirty: nextIsDirty };
    if (nextTab !== tab) updateTabById(tab.id, { isDirty: nextTab.isDirty });
    editorSession = activateEditorSessionTab(editorSession, tab.id);
    editorActivationGeneration += 1;
    const activationGeneration = editorActivationGeneration;
    setLastEditorSnapshot(getTabSnapshot(nextTab));
    latestContentChange = null;
    textOffsetIndex = createTextOffsetIndex(nextTab.fileContent);
    delimitedTableSelectionCount = null;
    selectionCharacterCountCache.clear();
    isNewDocumentFormatPickerOpen = false;
    enforceUndoWindowBudget();
    errorMsg = null;
    restoreEditorView(nextTab, activationGeneration);
  }

  function updateTabStripMetrics() {
    const tabList = tabListEl;
    if (!tabList || tabList.clientWidth <= 0) return;

    const viewportWidth = tabList.clientWidth;
    const contentWidth = tabList.scrollWidth;
    const maxScrollLeft = Math.max(0, contentWidth - viewportWidth);
    const nextIsOverflowing = maxScrollLeft > 1;

    isTabStripOverflowing = nextIsOverflowing;
    if (!nextIsOverflowing) {
      isTabOverflowMenuOpen = false;
      hiddenTabIds = [];
      tabScrollThumbWidth = viewportWidth;
      tabScrollThumbLeft = 0;
      return;
    }

    const nextThumbWidth = Math.max(32, viewportWidth * (viewportWidth / contentWidth));
    const scrollProgress = Math.min(1, Math.max(0, tabList.scrollLeft / maxScrollLeft));
    tabScrollThumbWidth = nextThumbWidth;
    tabScrollThumbLeft = scrollProgress * (viewportWidth - nextThumbWidth);

    const visibleLeft = tabList.scrollLeft;
    const visibleRight = visibleLeft + viewportWidth;
    const nextHiddenTabIds = Array.from(tabList.querySelectorAll<HTMLElement>('[data-tab-id]'))
      .filter((tabItem) => (
        tabItem.offsetLeft < visibleLeft - 0.5
        || tabItem.offsetLeft + tabItem.offsetWidth > visibleRight + 0.5
      ))
      .map((tabItem) => tabItem.dataset.tabId)
      .filter((tabId): tabId is string => !!tabId);

    if (
      nextHiddenTabIds.length !== hiddenTabIds.length
      || nextHiddenTabIds.some((tabId, index) => tabId !== hiddenTabIds[index])
    ) {
      hiddenTabIds = nextHiddenTabIds;
    }
  }

  function scrollTabIntoView(tabId: string) {
    const tabList = tabListEl;
    if (!tabList) return;

    const tabItem = Array.from(tabList.querySelectorAll<HTMLElement>('[data-tab-id]'))
      .find((item) => item.dataset.tabId === tabId);
    if (!tabItem) return;

    const tabLeft = tabItem.offsetLeft;
    const tabRight = tabLeft + tabItem.offsetWidth;
    if (tabLeft < tabList.scrollLeft) {
      tabList.scrollLeft = tabLeft;
    } else if (tabRight > tabList.scrollLeft + tabList.clientWidth) {
      tabList.scrollLeft = tabRight - tabList.clientWidth;
    }
    updateTabStripMetrics();
  }

  function handleTabListWheel(event: WheelEvent) {
    if (!isTabStripOverflowing || !tabListEl) return;

    const rawDelta = event.deltaX !== 0
      ? event.deltaX
      : event.deltaY;
    if (rawDelta === 0) return;

    event.preventDefault();
    const deltaScale = event.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? 16
      : (event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? tabListEl.clientWidth : 1);
    tabListEl.scrollLeft += rawDelta * deltaScale;
    updateTabStripMetrics();
  }

  function toggleTabOverflowMenu(event: MouseEvent) {
    event.stopPropagation();
    openDropdown = null;
    isTabOverflowMenuOpen = !isTabOverflowMenuOpen;
  }

  function selectTabFromOverflowMenu(tabId: string) {
    isTabOverflowMenuOpen = false;
    if (tabId !== activeTabId) activateTab(tabId);
    requestAnimationFrame(() => scrollTabIntoView(tabId));
  }

  function createTabTransferId(): string {
    const randomPart = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
    return `tab-transfer-${Date.now().toString(36)}-${randomPart}`;
  }


  function getActiveOutgoingTabTransfer(): OutgoingTabTransfer | null {
    if (!draggedTabId) return null;
    return Array.from(outgoingTabTransfers.values())
      .find((transfer) => transfer.tab.id === draggedTabId) ?? null;
  }

  function clearTabDropTarget() {
    tabDropIndex = null;
    tabDropIndicatorLeft = 0;
    isTabDockDropTarget = false;
  }

  function updateTabDropTarget(pointerX: number) {
    const tabList = tabListEl;
    if (!tabList) return;

    const listRect = tabList.getBoundingClientRect();
    if (isTabStripOverflowing) {
      if (pointerX < listRect.left + 28) {
        tabList.scrollLeft -= 16;
      } else if (pointerX > listRect.right - 28) {
        tabList.scrollLeft += 16;
      }
      updateTabStripMetrics();
    }

    const tabItems = Array.from(tabList.querySelectorAll<HTMLElement>('[data-tab-id]'));
    const tabRects = tabItems.map((item) => {
      const rect = item.getBoundingClientRect();
      return { left: rect.left, width: rect.width };
    });
    const nextDropIndex = getTabDropIndex(pointerX, tabRects);
    const indicatorClientX = nextDropIndex < tabItems.length
      ? tabItems[nextDropIndex].getBoundingClientRect().left
      : (tabItems.at(-1)?.getBoundingClientRect().right ?? listRect.left);

    tabDropIndex = nextDropIndex;
    tabDropIndicatorLeft = Math.max(
      0,
      Math.min(indicatorClientX - listRect.left, tabList.clientWidth)
    );
    isTabDockDropTarget = true;
  }

  function scheduleOutgoingTransferExpiry(transfer: OutgoingTabTransfer) {
    if (transfer.expiryTimer) clearTimeout(transfer.expiryTimer);
    transfer.expiryTimer = setTimeout(() => {
      if (transfer.detachTimer) clearTimeout(transfer.detachTimer);
      outgoingTabTransfers.delete(transfer.transferId);
      if (tabDragPreview?.transferId === transfer.transferId) tabDragPreview = null;
    }, 30_000);
  }

  function createOutgoingTabTransfer(
    tabId: string,
    screenX: number,
    screenY: number,
    previewWidth: number,
    previewOffsetX: number,
    previewOffsetY: number
  ): OutgoingTabTransfer | null {
    captureActiveEditorView();
    const tab = tabs.find((item) => item.id === tabId);
    if (!tab) return null;

    const transferId = createTabTransferId();
    const sourceWindowLabel = getCurrentEditorWindowLabel();
    const transfer: OutgoingTabTransfer = {
      transferId,
      sourceWindowLabel,
      tab: { ...tab },
      undoHistory: getUndoHistoryForTab(tab).exportState(),
      receiverRequested: false,
      handledInCurrentWindow: false,
      hasLeftDock: false,
      screenX,
      screenY,
      previewTitle: getDisplayFileName(tab),
      previewIsDirty: tab.isDirty,
      previewWidth,
      previewOffsetX,
      previewOffsetY,
      detachTimer: null,
      expiryTimer: null
    };
    outgoingTabTransfers.set(transferId, transfer);
    scheduleOutgoingTransferExpiry(transfer);
    draggedTabId = tabId;
    closeAllDropdown();
    return transfer;
  }

  function getTabDockPointFromClient(clientX: number, clientY: number) {
    const dock = titlebarTabsEl;
    if (!dock) return null;
    const rect = dock.getBoundingClientRect();
    if (!isPointInsideTabDock(clientX, clientY, rect)) return null;
    return { clientX, clientY };
  }

  function getTabDockPointFromScreen(screenX: number, screenY: number) {
    return getTabDockPointFromClient(
      screenX - window.screenX,
      screenY - window.screenY
    );
  }

  function getTabPointerPayload(transfer: OutgoingTabTransfer): TabPointerDragPayload {
    return {
      transferId: transfer.transferId,
      sourceWindowLabel: transfer.sourceWindowLabel,
      screenX: transfer.screenX,
      screenY: transfer.screenY,
      previewTitle: transfer.previewTitle,
      previewIsDirty: transfer.previewIsDirty,
      previewWidth: transfer.previewWidth,
      previewOffsetX: transfer.previewOffsetX,
      previewOffsetY: transfer.previewOffsetY
    };
  }
  function updateTabDragPreview(
    transferId: string,
    presentation: TabDragPreviewPresentation,
    pointerX: number,
    pointerY: number
  ) {
    const position = getTabDragPreviewPosition(
      pointerX,
      pointerY,
      presentation.previewOffsetX,
      presentation.previewOffsetY,
      window.innerWidth,
      window.innerHeight
    );
    tabDragPreview = position.visible
      ? { transferId, ...presentation, left: position.left, top: position.top }
      : null;
  }


  function broadcastTabPointerEvent(
    eventName: typeof tabPointerDragMoveEvent | typeof tabPointerDragDropEvent,
    transfer: OutgoingTabTransfer
  ) {
    if (!hasTauriRuntime()) return;
    void desktopWindows.emit(eventName, getTabPointerPayload(transfer)).catch((error) => {
      console.error('Failed to broadcast tab pointer event:', error);
    });
  }

  function handleTabPointerDown(event: PointerEvent, tabId: string) {
    if (event.button !== 0 || !event.isPrimary) return;

    const pointerTarget = event.currentTarget as HTMLElement;
    const tabItem = pointerTarget.closest<HTMLElement>('[data-tab-id]') ?? pointerTarget;
    const tabRect = tabItem.getBoundingClientRect();

    pendingPointerTabDrag = {
      pointerId: event.pointerId,
      tabId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      lastScreenX: event.screenX,
      lastScreenY: event.screenY,
      previewWidth: tabRect.width,
      previewOffsetX: Math.max(0, Math.min(event.clientX - tabRect.left, tabRect.width)),
      previewOffsetY: Math.max(0, Math.min(event.clientY - tabRect.top, tabRect.height)),
      transferId: null
    };
    pointerTarget.setPointerCapture(event.pointerId);
  }

  function handleTabPointerMove(event: PointerEvent) {
    const pointerDrag = pendingPointerTabDrag;
    if (!pointerDrag || pointerDrag.pointerId !== event.pointerId) return;

    pointerDrag.lastScreenX = event.screenX;
    pointerDrag.lastScreenY = event.screenY;
    if (!pointerDrag.transferId) {
      const distance = Math.hypot(
        event.clientX - pointerDrag.startClientX,
        event.clientY - pointerDrag.startClientY
      );
      if (distance < 5) return;

      const transfer = createOutgoingTabTransfer(
        pointerDrag.tabId,
        event.screenX,
        event.screenY,
        pointerDrag.previewWidth,
        pointerDrag.previewOffsetX,
        pointerDrag.previewOffsetY
      );
      if (!transfer) return;
      pointerDrag.transferId = transfer.transferId;
    }

    event.preventDefault();
    const transfer = outgoingTabTransfers.get(pointerDrag.transferId);
    if (!transfer) return;
    transfer.screenX = event.screenX;
    transfer.screenY = event.screenY;

    updateTabDragPreview(transfer.transferId, transfer, event.clientX, event.clientY);
    const dockPoint = getTabDockPointFromClient(event.clientX, event.clientY);
    if (dockPoint) {
      updateTabDropTarget(dockPoint.clientX);
    } else {
      transfer.hasLeftDock = true;
      clearTabDropTarget();
    }
    broadcastTabPointerEvent(tabPointerDragMoveEvent, transfer);
  }

  function reorderTabWithinCurrentWindow(tabId: string, dropIndex: number) {
    captureActiveEditorView();
    const sourceIndex = tabs.findIndex((tab) => tab.id === tabId);
    if (sourceIndex === -1) return;

    const nextTabs = reorderTabItems(tabs, sourceIndex, dropIndex);
    if (nextTabs.every((tab, index) => tab.id === tabs[index]?.id)) return;
    replaceSessionTabs(nextTabs);
    requestAnimationFrame(() => scrollTabIntoView(tabId));
  }

  function insertTransferredTab(delivery: TabTransferDelivery): boolean {
    if (receivedTabTransferIds.has(delivery.transferId)) return true;

    captureActiveEditorView();
    const hasSingleCleanUntitledTab = tabs.length === 1 && isCleanUntitledTab(tabs[0]);
    const shouldReplaceBlank = shouldReplaceDetachedWindowPlaceholder(
      startupTabTransferMetadata?.transferId ?? null,
      delivery.transferId,
      hasSingleCleanUntitledTab
    );
    const receivedTab: EditorTab = {
      ...delivery.tab,
      id: shouldReplaceBlank ? tabs[0].id : `tab-${nextTabId++}`
    };
    const receivedHistory = EditorUndoHistory.fromState(
      getTabSnapshot(receivedTab),
      delivery.undoHistory
    );
    receivedTab.isDirty = receivedHistory.isDirty();

    if (shouldReplaceBlank) {
      undoWindowBudget.remove(tabs[0].id);
      undoHistories.delete(tabs[0].id);
      characterCountCache.deleteTab(tabs[0].id);
      replaceSessionTabs([receivedTab], receivedTab.id);
    } else {
      replaceSessionTabs(insertTabItem(tabs, receivedTab, delivery.dropIndex));
    }

    undoHistories.set(receivedTab.id, receivedHistory);
    undoWindowBudget.touch(receivedTab.id);
    closeAllDropdown();
    loadTabIntoEditor(receivedTab);
    receivedTabTransferIds.add(delivery.transferId);
    requestAnimationFrame(() => scrollTabIntoView(receivedTab.id));
    return true;
  }

  function requestIncomingTabTransfer(
    metadata: TabDragMetadata,
    dropIndex: number
  ): Promise<boolean> {
    if (!hasTauriRuntime()) return Promise.resolve(false);

    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        pendingIncomingTransferResolvers.delete(metadata.transferId);
        resolve(false);
      }, 3_000);
      pendingIncomingTransferResolvers.set(metadata.transferId, (received) => {
        clearTimeout(timeout);
        pendingIncomingTransferResolvers.delete(metadata.transferId);
        resolve(received);
      });

      void desktopWindows.emitTo(metadata.sourceWindowLabel, tabTransferRequestEvent, {
        ...metadata,
        targetWindowLabel: getCurrentEditorWindowLabel(),
        dropIndex
      } satisfies TabTransferRequest).catch((error) => {
        console.error('Failed to request tab transfer:', error);
        const resolver = pendingIncomingTransferResolvers.get(metadata.transferId);
        resolver?.(false);
      });
    });
  }

  async function handleTabTransferRequest(event: TauriEvent<TabTransferRequest>) {
    const request = event.payload;
    const transfer = outgoingTabTransfers.get(request.transferId);
    if (!transfer || transfer.sourceWindowLabel !== request.sourceWindowLabel) return;

    transfer.receiverRequested = true;
    if (transfer.detachTimer) {
      clearTimeout(transfer.detachTimer);
      transfer.detachTimer = null;
    }

    const currentTab = tabs.find((tab) => tab.id === transfer.tab.id);
    if (!currentTab) return;

    try {
      await desktopWindows.emitTo(request.targetWindowLabel, tabTransferDeliveryEvent, {
        transferId: transfer.transferId,
        sourceWindowLabel: transfer.sourceWindowLabel,
        tab: transfer.tab,
        undoHistory: transfer.undoHistory,
        dropIndex: request.dropIndex
      } satisfies TabTransferDelivery);
    } catch (error) {
      console.error('Failed to deliver tab transfer:', error);
    }
  }

  async function handleTabTransferDelivery(event: TauriEvent<TabTransferDelivery>) {
    const delivery = event.payload;
    try {
      if (!insertTransferredTab(delivery)) return;
      await desktopWindows.emitTo(delivery.sourceWindowLabel, tabTransferAcceptedEvent, {
        transferId: delivery.transferId,
        targetWindowLabel: getCurrentEditorWindowLabel()
      } satisfies TabTransferAccepted);
      pendingIncomingTransferResolvers.get(delivery.transferId)?.(true);
    } catch (error) {
      console.error('Failed to receive tab transfer:', error);
      pendingIncomingTransferResolvers.get(delivery.transferId)?.(false);
    }
  }

  async function removeTransferredTabFromSource(tabId: string) {
    if (!tabs.some((tab) => tab.id === tabId)) return;

    if (tabs.length === 1 && hasTauriRuntime()) {
      try {
        await desktopWindows.current().destroy();
      } catch (error) {
        console.error('Failed to close empty tab window:', error);
      }
      return;
    }

    closeTabWithoutPrompt(tabId);
  }

  async function handleTabTransferAccepted(event: TauriEvent<TabTransferAccepted>) {
    const accepted = event.payload;
    const transfer = outgoingTabTransfers.get(accepted.transferId);
    if (!transfer) return;

    transfer.handledInCurrentWindow = true;
    if (transfer.detachTimer) clearTimeout(transfer.detachTimer);
    if (transfer.expiryTimer) clearTimeout(transfer.expiryTimer);
    outgoingTabTransfers.delete(transfer.transferId);
    await removeTransferredTabFromSource(transfer.tab.id);
  }

  async function createDetachedTabWindow(transfer: OutgoingTabTransfer) {
    if (
      !hasTauriRuntime()
      || transfer.receiverRequested
      || transfer.handledInCurrentWindow
      || !outgoingTabTransfers.has(transfer.transferId)
    ) {
      return;
    }

    const label = `editor-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const searchParams = new URLSearchParams({
      [tabTransferIdQueryKey]: transfer.transferId,
      [tabTransferSourceQueryKey]: transfer.sourceWindowLabel
    });
    const hasScreenPosition = transfer.screenX !== 0 || transfer.screenY !== 0;
    const detachedWindow = desktopWindows.create(label, {
      url: `${window.location.origin}/?${searchParams.toString()}`,
      title: getDisplayFileName(transfer.tab),
      width: 800,
      height: 600,
      ...(hasScreenPosition
        ? { x: Math.round(transfer.screenX - 120), y: Math.round(transfer.screenY - 16) }
        : {}),
      visible: false,
      decorations: false,
      shadow: true
    });

    void detachedWindow.once('tauri://error', (creationEvent) => {
      console.error('Failed to create detached tab window:', creationEvent.payload);
    });
  }

  function cleanupOutgoingTabTransfer(transfer: OutgoingTabTransfer) {
    if (transfer.detachTimer) clearTimeout(transfer.detachTimer);
    if (transfer.expiryTimer) clearTimeout(transfer.expiryTimer);
    outgoingTabTransfers.delete(transfer.transferId);
    if (tabDragPreview?.transferId === transfer.transferId) tabDragPreview = null;
  }

  function suppressDraggedTabClick(tabId: string) {
    suppressedTabClickId = tabId;
    setTimeout(() => {
      if (suppressedTabClickId === tabId) suppressedTabClickId = null;
    }, 0);
  }

  function finishTabPointerDrag(event: PointerEvent, cancelled: boolean) {
    const pointerDrag = pendingPointerTabDrag;
    if (!pointerDrag || pointerDrag.pointerId !== event.pointerId) return;
    pendingPointerTabDrag = null;

    const pointerTarget = event.currentTarget as HTMLElement;
    if (pointerTarget.hasPointerCapture(event.pointerId)) {
      pointerTarget.releasePointerCapture(event.pointerId);
    }
    if (!pointerDrag.transferId) return;

    event.preventDefault();
    suppressDraggedTabClick(pointerDrag.tabId);
    const transfer = outgoingTabTransfers.get(pointerDrag.transferId);
    draggedTabId = null;
    tabDragPreview = null;
    if (!transfer) {
      clearTabDropTarget();
      return;
    }

    transfer.screenX = event.screenX || pointerDrag.lastScreenX;
    transfer.screenY = event.screenY || pointerDrag.lastScreenY;
    if (cancelled) {
      transfer.handledInCurrentWindow = true;
      cleanupOutgoingTabTransfer(transfer);
      clearTabDropTarget();
      return;
    }

    const dockPoint = getTabDockPointFromClient(event.clientX, event.clientY);
    if (dockPoint) {
      updateTabDropTarget(dockPoint.clientX);
      const nextDropIndex = tabDropIndex ?? tabs.length;
      transfer.handledInCurrentWindow = true;
      reorderTabWithinCurrentWindow(transfer.tab.id, nextDropIndex);
      cleanupOutgoingTabTransfer(transfer);
      clearTabDropTarget();
      return;
    }

    transfer.hasLeftDock = true;
    clearTabDropTarget();
    if (!hasTauriRuntime()) {
      cleanupOutgoingTabTransfer(transfer);
      return;
    }

    broadcastTabPointerEvent(tabPointerDragDropEvent, transfer);
    transfer.detachTimer = setTimeout(() => {
      transfer.detachTimer = null;
      void createDetachedTabWindow(transfer);
    }, tabDetachTargetClaimDelayMs);
  }

  function handleTabPointerUp(event: PointerEvent) {
    finishTabPointerDrag(event, false);
  }

  function handleTabPointerCancel(event: PointerEvent) {
    finishTabPointerDrag(event, true);
  }

  function handleForeignTabPointerMove(event: TauriEvent<TabPointerDragPayload>) {
    const pointer = event.payload;
    if (pointer.sourceWindowLabel === getCurrentEditorWindowLabel()) return;
    foreignTabDragTransferId = pointer.transferId;
    updateTabDragPreview(
      pointer.transferId,
      pointer,
      pointer.screenX - window.screenX,
      pointer.screenY - window.screenY
    );
    const dockPoint = getTabDockPointFromScreen(pointer.screenX, pointer.screenY);
    if (dockPoint) {
      updateTabDropTarget(dockPoint.clientX);
    } else {
      clearTabDropTarget();
    }
  }

  function handleForeignTabPointerDrop(event: TauriEvent<TabPointerDragPayload>) {
    const pointer = event.payload;
    if (pointer.sourceWindowLabel === getCurrentEditorWindowLabel()) return;
    if (foreignTabDragTransferId === pointer.transferId) {
      foreignTabDragTransferId = null;
    }

    if (tabDragPreview?.transferId === pointer.transferId) tabDragPreview = null;
    const dockPoint = getTabDockPointFromScreen(pointer.screenX, pointer.screenY);
    if (!dockPoint) {
      clearTabDropTarget();
      return;
    }

    updateTabDropTarget(dockPoint.clientX);
    const nextDropIndex = tabDropIndex ?? tabs.length;
    clearTabDropTarget();
    void requestIncomingTabTransfer(pointer, nextDropIndex);
  }

  function handleTabClick(tabId: string) {
    if (suppressedTabClickId === tabId) {
      suppressedTabClickId = null;
      return;
    }
    activateTab(tabId);
  }

  function ensureTabTransferListeners(): Promise<UnlistenFn[]> {
    if (tabTransferListenersPromise) return tabTransferListenersPromise;
    const eventWindow = desktopWindows.current();
    tabTransferListenersPromise = Promise.all([
      eventWindow.listen<TabTransferRequest>(tabTransferRequestEvent, handleTabTransferRequest),
      eventWindow.listen<TabTransferDelivery>(tabTransferDeliveryEvent, handleTabTransferDelivery),
      eventWindow.listen<TabTransferAccepted>(tabTransferAcceptedEvent, handleTabTransferAccepted),
      eventWindow.listen<TabPointerDragPayload>(tabPointerDragMoveEvent, handleForeignTabPointerMove),
      eventWindow.listen<TabPointerDragPayload>(tabPointerDragDropEvent, handleForeignTabPointerDrop)
    ]);
    return tabTransferListenersPromise;
  }

  $effect(() => {
    if (!isBrowser || !hasTauriRuntime() || isSettingsWindow) return;

    let disposed = false;
    const listeners = ensureTabTransferListeners();
    return () => {
      disposed = true;
      void listeners.then((unlisteners) => {
        if (!disposed) return;
        unlisteners.forEach((unlisten) => unlisten());
      });
      for (const transfer of outgoingTabTransfers.values()) {
        if (transfer.detachTimer) clearTimeout(transfer.detachTimer);
        if (transfer.expiryTimer) clearTimeout(transfer.expiryTimer);
      }
      outgoingTabTransfers.clear();
      receivedTabTransferIds.clear();
      for (const resolve of pendingIncomingTransferResolvers.values()) {
        resolve(false);
      }
      pendingIncomingTransferResolvers.clear();
    };
  });
  function activateTab(tabId: string) {
    if (tabId === activeTabId) return;
    captureActiveEditorView();
    const nextTab = tabs.find((tab) => tab.id === tabId);
    if (!nextTab) return;
    closeAllDropdown();
    loadTabIntoEditor(nextTab);
  }

  function addTab(tab: EditorTab) {
    captureActiveEditorView();
    resetUndoHistoryForTab(tab);
    replaceSessionTabs([...tabs, tab]);
    closeAllDropdown();
    loadTabIntoEditor(tab);
  }

  function handleAddTab() {
    addTab(createEditorTab());
  }

  function selectNewDocumentFormat(formatId: DocumentFormatId) {
    if (filePath !== null || fileContent.length > 0) return;

    isNewDocumentFormatPickerOpen = false;
    updateActiveTab({ selectedDocumentFormatId: formatId });

    const initialContent = getNewDocumentInitialContent(formatId);
    if (initialContent.length > 0) {
      commitManualEditorEdit(initialContent, { start: 0, end: 0 });
    }
  }

  function toggleNewDocumentFormatPicker() {
    isNewDocumentFormatPickerOpen = !isNewDocumentFormatPickerOpen;
    if (!isNewDocumentFormatPickerOpen) return;

    void tick().then(() => {
      const selectedButton = newDocumentFormatPickerEl
        ?.querySelector<HTMLButtonElement>('.new-document-format-button.active');
      const firstButton = newDocumentFormatPickerEl
        ?.querySelector<HTMLButtonElement>('.new-document-format-button');
      (selectedButton ?? firstButton)?.focus();
    });
  }

  function closeNewDocumentFormatPicker(restoreFocus = true) {
    isNewDocumentFormatPickerOpen = false;
    if (restoreFocus) {
      void tick().then(() => newDocumentFormatTriggerEl?.focus());
    }
  }

  function handleNewDocumentFormatPickerKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeNewDocumentFormatPicker();
  }

  function isCleanUntitledTab(tab: EditorTab): boolean {
    const initialContent = tab.selectedDocumentFormatId
      ? getNewDocumentInitialContent(tab.selectedDocumentFormatId)
      : '';
    return !tab.filePath && !tab.isDirty && tab.fileContent === initialContent;
  }

  function replaceActiveTabWith(tab: EditorTab) {
    captureActiveEditorView();
    const activeIndex = getActiveTabIndex();
    if (activeIndex === -1) {
      addTab(tab);
      return;
    }

    const activeId = tabs[activeIndex].id;
    const nextTab = { ...tab, id: activeId };
    resetUndoHistoryForTab(nextTab);
    replaceSessionTabs(tabs.map((item) => item.id === activeId ? nextTab : item));
    loadTabIntoEditor(nextTab);
  }

  function closeTabWithoutPrompt(tabId: string) {
    const closingIndex = tabs.findIndex((tab) => tab.id === tabId);
    if (closingIndex === -1) return;

    if (tabs.length === 1) {
      undoWindowBudget.remove(tabId);
      undoHistories.delete(tabId);
      characterCountCache.deleteTab(tabId);
      const blankTab = createEditorTab();
      resetUndoHistoryForTab(blankTab);
      replaceSessionTabs([blankTab], blankTab.id);
      loadTabIntoEditor(blankTab);
      return;
    }

    const nextTabs = tabs.filter((tab) => tab.id !== tabId);
    undoWindowBudget.remove(tabId);
    undoHistories.delete(tabId);
    characterCountCache.deleteTab(tabId);

    if (activeTabId === tabId) {
      const nextIndex = Math.min(closingIndex, nextTabs.length - 1);
      const nextTab = nextTabs[nextIndex];
      replaceSessionTabs(nextTabs, nextTab.id);
      loadTabIntoEditor(nextTab);
    } else {
      replaceSessionTabs(nextTabs);
    }
  }

  async function handleCloseTab(tabId: string, event?: MouseEvent) {
    event?.stopPropagation();
    const canClose = await confirmCloseTab(tabId);
    if (!canClose) return;
    closeTabWithoutPrompt(tabId);
  }

  $effect(() => {
    if (!isBrowser || !tabListEl) return;

    const tabList = tabListEl;
    const resizeObserver = new ResizeObserver(updateTabStripMetrics);
    resizeObserver.observe(tabList);
    tabList.addEventListener('wheel', handleTabListWheel, { passive: false });
    const frame = requestAnimationFrame(updateTabStripMetrics);

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      tabList.removeEventListener('wheel', handleTabListWheel);
    };
  });

  $effect(() => {
    if (!isBrowser) return;
    // 본문·선택 영역 갱신으로 바뀐 탭 배열은 수동 스크롤을 되돌리지 않는다.
    void tabOrderKey;
    const nextActiveTabId = activeTabId;
    const frame = requestAnimationFrame(() => {
      scrollTabIntoView(nextActiveTabId);
      updateTabStripMetrics();
    });
    return () => cancelAnimationFrame(frame);
  });

  // 시스템 테마 변경 감지
  $effect(() => {
    if (!isBrowser) return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    systemIsDark = mediaQuery.matches;
    const listener = (e: MediaQueryListEvent) => systemIsDark = e.matches;
    mediaQuery.addEventListener('change', listener);
    return () => mediaQuery.removeEventListener('change', listener);
  });

  // body 클래스 업데이트
  $effect(() => {
    if (isBrowser) {
      document.documentElement.style.colorScheme = currentTheme;
      if (currentTheme === 'dark') {
        document.body.classList.add('theme-dark');
        document.body.classList.remove('theme-light');
      } else {
        document.body.classList.add('theme-light');
        document.body.classList.remove('theme-dark');
      }
    }
  });

  $effect(() => {
    if (!isBrowser) return;
    document.documentElement.lang = locale;
    document.documentElement.dir = isRtlLocale(locale) ? 'rtl' : 'ltr';
  });

  // 마운트 시 버전된 설정 스냅샷을 로드하고 이전 개별 키를 한 번만 이관한다.
  $effect(() => {
    if (!isBrowser) return;
    systemLocale = resolveSystemLocale(navigator.languages);
    if (settingsRepository) {
      const loadedSettings = untrack(() => settingsRepository.load(getCurrentSettingsSnapshot(), {
        legacySystemIsDark: systemIsDark
      }));
      applySettingsSnapshot(loadedSettings);
    }

    requestAnimationFrame(() => {
      setTimeout(() => {
        canPersistPreferences = true;
      }, 0);
    });
  });

  // 설정 전체를 한 번 정규화한 뒤 단일 저장 단위로 기록한다.
  $effect(() => {
    if (!isBrowser || !canPersistPreferences || !settingsRepository) return;
    settingsRepository.save(getCurrentSettingsSnapshot());
  });

  function syncWindowRouting(enabled: boolean): Promise<void> {
    windowRoutingUpdate = windowRoutingUpdate
      .then(() => desktopFiles.setSeparateVirtualDesktopWindows(enabled))
      .catch(error => console.error('Failed to update virtual desktop window routing:', error));
    return windowRoutingUpdate;
  }

  $effect(() => {
    if (!supportsVirtualDesktopWindows || !canPersistPreferences || !isSettingsWindow || !hasTauriRuntime()) return;
    void syncWindowRouting(separateVirtualDesktopWindows);
  });

  // 마운트 시 독립 설정창 감지 및 메인 창 종료 시퀀스
  $effect(() => {
    if (!isBrowser || !hasTauriRuntime()) return;
    const label = desktopWindows.current().label;
    isSettingsWindow = label === 'settings';
    if (isSettingsWindow) {
      desktopWindows.current().onCloseRequested((event) => {
        event.preventDefault();
        desktopWindows.current().hide();
      });
    } else {
      let unlistenClose: (() => void) | undefined;
      desktopWindows.current().onCloseRequested(async (event) => {
        event.preventDefault();

        if (isHandlingCloseRequest) return;
        isHandlingCloseRequest = true;
        try {
          const canClose = await shouldCloseEditorWindow();
          if (!canClose) return;

          try {
            const editorWindows = (await desktopWindows.getAll())
              .filter((window) => window.label !== 'settings' && window.label !== label);
            if (editorWindows.length === 0) {
              const settingsWin = await desktopWindows.getByLabel('settings');
              if (settingsWin) {
                await settingsWin.destroy();
              }
            }
          } catch {}

          await desktopWindows.current().destroy();
        } finally {
          isHandlingCloseRequest = false;
        }
      }).then(unlisten => {
        unlistenClose = unlisten;
      });
      return () => {
        if (unlistenClose) unlistenClose();
      };
    }
  });

  async function shouldCloseEditorWindow(): Promise<boolean> {
    captureActiveEditorView();
    const dirtyTabs = untrack(() => tabs.filter((tab) => tab.isDirty));
    if (dirtyTabs.length === 0) return true;

    for (const tab of dirtyTabs) {
      const canCloseTab = await confirmCloseTab(tab.id);
      if (!canCloseTab) return false;
    }

    return true;
  }

  async function refreshWindowMaximizedState() {
    if (!hasTauriRuntime()) return;

    try {
      isWindowMaximized = await desktopWindows.current().isMaximized();
    } catch {}
  }

  $effect(() => {
    if (!isBrowser || !hasTauriRuntime() || isSettingsWindow) return;

    let unlistenResized: UnlistenFn | undefined;
    void refreshWindowMaximizedState();
    desktopWindows.current().onResized(() => {
      void refreshWindowMaximizedState();
    }).then((unlisten) => {
      unlistenResized = unlisten;
    });

    return () => {
      if (unlistenResized) unlistenResized();
    };
  });

  async function confirmCloseTab(tabId: string): Promise<boolean> {
    captureActiveEditorView();
    const tab = tabs.find((item) => item.id === tabId);
    if (!tab || !tab.isDirty || (!tab.filePath && tab.fileContent.length === 0)) return true;

    if (activeTabId !== tabId) {
      activateTab(tabId);
    }
    closeAllDropdown();

    const closeSaveButtons = getCloseSaveButtons();
    let result: string;
    try {
      result = await message(t('dialog.saveChanges.prompt', { fileName: getDisplayFileName(tab) }), {
        title: t('dialog.saveChanges.title'),
        kind: "warning",
        buttons: closeSaveButtons
      });
    } catch (err: any) {
      errorMsg = localizeError('error.unexpected', err);
      return false;
    }

    if (result === closeSaveButtons.yes || result === "Yes") {
      return runSaveOperation(() => saveTabFile(tabId));
    }

    if (result === closeSaveButtons.no || result === "No") {
      return true;
    }

    return false;
  }

  async function runSaveOperation(saveOperation: () => Promise<boolean>): Promise<boolean> {
    try {
      isLoading = true;
      errorMsg = null;
      closeAllDropdown();
      return await saveOperation();
    } catch (err: any) {
      errorMsg = localizeError('error.saveFile', err);
      return false;
    } finally {
      isLoading = false;
    }
  }

  function applySavedFile(tabId: string, savedFile: SavedFile) {
    const nextFileName = getFileNameFromPath(savedFile.path);
    markTabHistorySaved(tabId);
    updateTabById(tabId, {
      filePath: savedFile.path,
      fileName: nextFileName,
      selectedDocumentFormatId: null,
      encoding: savedFile.encoding,
      isDirty: false
    });
  }

  async function writeTabContent(tabId: string, targetPath: string) {
    captureActiveEditorView();
    const tab = tabs.find((item) => item.id === tabId);
    if (!tab) return;

    await desktopFiles.writeFileContent({
      path: targetPath,
      content: tab.fileContent,
      encoding: tab.encoding
    });
    applySavedFile(tabId, { path: targetPath, encoding: tab.encoding });
  }

  async function saveTabFile(tabId: string): Promise<boolean> {
    captureActiveEditorView();
    const tab = tabs.find((item) => item.id === tabId);
    if (!tab) return false;

    if (tab.filePath) {
      await writeTabContent(tabId, tab.filePath);
      return true;
    }

    const savedFile = await desktopFiles.saveFileDialog({
      defaultName: getSuggestedSaveFileName(tab),
      content: tab.fileContent,
      encoding: null,
      filters: getSaveFileDialogFilters(locale)
    });
    if (!savedFile) return false;

    applySavedFile(tabId, savedFile);
    return true;
  }

  async function saveCurrentFile(): Promise<boolean> {
    return saveTabFile(activeTabId);
  }

  async function saveCurrentFileAs(): Promise<boolean> {
    captureActiveEditorView();
    const tab = getActiveTab();
    if (!tab) return false;

    const savedFile = await desktopFiles.saveFileDialog({
      defaultName: getSuggestedSaveFileName(tab),
      content: tab.fileContent,
      encoding: tab.filePath ? tab.encoding : null,
      filters: getSaveFileDialogFilters(locale)
    });
    if (!savedFile) {
      return false;
    }

    applySavedFile(activeTabId, savedFile);
    return true;
  }

  // 완성된 설정 스냅샷만 창 사이에 동기화한다.
  function handleStorageChange(e: StorageEvent) {
    if (!settingsRepository || e.key !== settingsRepository.storageKey) return;
    const settings = settingsRepository.parseStorageValue(e.newValue);
    if (settings) applySettingsSnapshot(settings);
  }

  $effect(() => {
    if (!isBrowser) return;
    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
    };
  });

  function getCurrentSettingsSnapshot(): AppSettingsSnapshot {
    return {
      general: {
        language: languagePreference,
        theme: themeMode,
        defaultNewDocumentFormat,
        separateVirtualDesktopWindows
      },
      source: {
        fontSize: sourceFontSize
      },
      render: {
        fontSize: renderFontSize,
        indentWidth: tabSize,
        fontFamily: renderFontFamily,
        editing: {
          autoPair: renderAutoPairEditing,
          autoPairAllowedFollowingStrings: [...renderAutoPairAllowedFollowingStrings],
          autoSymbols: renderAutoSymbolSubstitution,
          preserveIndent: renderPreserveIndentOnEnter
        },
        colors: {
          light: { ...lightColors },
          dark: { ...darkColors }
        },
        formats: {
          features: normalizeDocumentFeatureSettings(documentFeatureSettings),
          markdown: normalizeMarkdownRenderSettings(markdownRenderSettings),
          table: {
            highlightHeader: delimitedTableHighlightHeader,
            showRowIndices: delimitedTableShowRowIndices,
            animateReorder: delimitedTableAnimateReorder,
            reorderDurationMs: delimitedTableReorderDurationMs
          }
        }
      }
    };
  }

  function applySettingsSnapshot(settings: AppSettingsSnapshot) {
    languagePreference = settings.general.language;
    themeMode = settings.general.theme;
    defaultNewDocumentFormat = settings.general.defaultNewDocumentFormat;
    separateVirtualDesktopWindows = settings.general.separateVirtualDesktopWindows;
    sourceFontSize = settings.source.fontSize;
    renderFontSize = settings.render.fontSize;
    tabSize = settings.render.indentWidth;
    renderFontFamily = settings.render.fontFamily;
    renderAutoPairEditing = settings.render.editing.autoPair;
    renderAutoPairAllowedFollowingStrings = [...settings.render.editing.autoPairAllowedFollowingStrings];
    renderAutoSymbolSubstitution = settings.render.editing.autoSymbols;
    renderPreserveIndentOnEnter = settings.render.editing.preserveIndent;
    lightColors = { ...settings.render.colors.light };
    darkColors = { ...settings.render.colors.dark };
    documentFeatureSettings = normalizeDocumentFeatureSettings(settings.render.formats.features);
    markdownRenderSettings = normalizeMarkdownRenderSettings(settings.render.formats.markdown);
    delimitedTableHighlightHeader = settings.render.formats.table.highlightHeader;
    delimitedTableShowRowIndices = settings.render.formats.table.showRowIndices;
    delimitedTableAnimateReorder = settings.render.formats.table.animateReorder;
    delimitedTableReorderDurationMs = normalizeDelimitedTableReorderDuration(
      settings.render.formats.table.reorderDurationMs
    );
  }

  function getSettingsImportErrorMessage(reason: SettingsImportErrorReason): string {
    const keys: Record<SettingsImportErrorReason, TranslationKey> = {
      invalid_json: 'settings.transfer.error.invalidJson',
      invalid_structure: 'settings.transfer.error.invalidStructure',
      unsupported_format: 'settings.transfer.error.unsupportedFormat',
      file_too_large: 'settings.transfer.error.fileTooLarge'
    };
    return t(keys[reason]);
  }

  async function handleExportSettings() {
    if (isSettingsTransferBusy) return;
    isSettingsTransferBusy = true;
    settingsTransferStatus = null;
    try {
      const savedFile = await desktopFiles.saveFileDialog({
        defaultName: 'text-pad-settings.json',
        content: serializeSettingsFile(getCurrentSettingsSnapshot(), installedAppVersion),
        encoding: 'utf8',
        filters: [{ name: t('settings.transfer.jsonFilter'), extensions: ['json'] }]
      });
      if (savedFile) {
        settingsTransferStatus = {
          kind: 'success',
          message: t('settings.transfer.exportSuccess')
        };
      }
    } catch (error) {
      settingsTransferStatus = {
        kind: 'error',
        message: localizeError('error.saveFile', error)
      };
    } finally {
      isSettingsTransferBusy = false;
    }
  }

  async function handleImportSettings() {
    if (isSettingsTransferBusy) return;
    isSettingsTransferBusy = true;
    settingsTransferStatus = null;
    try {
      const openedFile = await desktopFiles.openFileDialog([
        { name: t('settings.transfer.jsonFilter'), extensions: ['json'] }
      ]);
      if (!openedFile) return;

      const result = parseSettingsFile(openedFile.content, getCurrentSettingsSnapshot());
      if (!result.ok) {
        settingsTransferStatus = {
          kind: 'error',
          message: getSettingsImportErrorMessage(result.reason)
        };
        return;
      }

      applySettingsSnapshot(result.settings);
      await tick();
      settingsTransferStatus = result.newerVersion
        ? { kind: 'warning', message: t('settings.transfer.importNewer', { count: result.applied }) }
        : result.skipped > 0
          ? { kind: 'warning', message: t('settings.transfer.importPartial', { count: result.applied, skipped: result.skipped }) }
          : { kind: 'success', message: t('settings.transfer.importSuccess', { count: result.applied }) };
    } catch (error) {
      settingsTransferStatus = {
        kind: 'error',
        message: localizeError('error.readFile', error)
      };
    } finally {
      isSettingsTransferBusy = false;
    }
  }



  function getLineTextForLayout(content: string, offsets: number[], lineIndex: number): string {
    const lineStart = offsets[lineIndex] ?? 0;
    const nextLineStart = offsets[lineIndex + 1];
    let lineEnd = nextLineStart ?? content.length;

    if (nextLineStart !== undefined && content[lineEnd - 1] === '\n') {
      lineEnd -= 1;
      if (lineEnd > lineStart && content[lineEnd - 1] === '\r') {
        lineEnd -= 1;
      }
    }

    return content.slice(lineStart, lineEnd);
  }

  function measureEditorTextEndWidth(text: string, startWidth = 0): number {
    if (!isBrowser || text.length === 0) return startWidth;

    if (!text.includes('\t')) {
      return startWidth + measureEditorPlainTextWidth(text);
    }

    const context = getEditorTextMeasureContext();
    if (!context) return startWidth;

    const tabWidth = context.measureText(' '.repeat(tabSize)).width || 1;
    let width = startWidth;
    let segmentStart = 0;

    for (let i = 0; i < text.length; i += 1) {
      if (text[i] !== '\t') continue;

      if (segmentStart < i) {
        width += measureEditorPlainTextWidth(text.slice(segmentStart, i));
      }

      const tabRemainder = width % tabWidth;
      width += tabRemainder === 0 ? tabWidth : tabWidth - tabRemainder;
      segmentStart = i + 1;
    }

    if (segmentStart < text.length) {
      width += measureEditorPlainTextWidth(text.slice(segmentStart));
    }

    return width;
  }

  function getRenderLineTop(lineIndex: number): number {
    return renderLineLayout.getLineTop(lineIndex);
  }

  function getRenderLineHeight(lineIndex: number): number {
    return renderLineLayout.getLineHeight(lineIndex);
  }

  function parseDelimitedTableWithinBudget(
    content: string,
    separator: DelimitedTableSeparator
  ): DelimitedTableDocument | null {
    return parseDelimitedTableWithinCellLimit(content, separator, MAX_INTERACTIVE_TABLE_CELLS);
  }

  // 반응형 상태
  let lineStartOffsets = $derived(textOffsetIndex.lineStartOffsets);
  let isEnhancedDocumentWithinBudget = $derived(
    fileContent.length <= MAX_ENHANCED_RENDER_CHARS
    && lineStartOffsets.length <= MAX_ENHANCED_RENDER_LINES
  );
  let fencedCodeBlocks = $derived(
    isRenderMode && isEnhancedDocumentWithinBudget
      ? getFencedCodeBlockRanges(
          fencedCodeBlockCache,
          fileContent,
          lineStartOffsets,
          latestContentChange
        )
      : []
  );
  let lineCount = $derived(lineStartOffsets.length);
  let charCount = $derived(characterCountCache.get(activeTabId, fileContent));
  let characterCountFormatter = $derived(new Intl.NumberFormat(locale));
  let formattedCharCount = $derived(characterCountFormatter.format(charCount));
  let textareaDisplayContent = $derived(textOffsetIndex.textareaValue);
  let editorViewportWidth = $state<number>(500);
  let liveEditorViewportWidth = $state<number>(500);
  const renderViewportController = isBrowser
    ? new RenderViewportController({
        scheduler: createBrowserRenderViewportScheduler(),
        resizeDebounceMs: editorResizeDebounceMs,
        caretRevealSettleDelayMs: renderCaretRevealSettleDelayMs,
        isWrapSettlingEnabled: () => isRenderMode,
        onViewportWidthChange: (width) => {
          editorViewportWidth = width;
        },
        onViewportHeightChange: (height) => {
          clientHeight = height;
        },
        onWrapSettlingChange: (isSettling) => {
          isRenderWrapSettling = isSettling;
        },
        onCaretSync: (revealCaret) => {
          syncSteadyEditorCaretPosition(revealCaret);
        }
      })
    : null;

  function getEditorTextPaddingLeft(): number {
    if (!isBrowser || !textareaEl) return editorHorizontalPadding / 2;

    const textareaStyle = getComputedStyle(textareaEl);
    return Number.parseFloat(textareaStyle.paddingLeft) || (editorHorizontalPadding / 2);
  }

  function getEditorWrapContentWidth(): number {
    const fallbackWidth = Math.max(1, editorViewportWidth - editorHorizontalPadding);
    if (!isBrowser || !textareaEl) return fallbackWidth;

    const textareaStyle = getComputedStyle(textareaEl);
    const paddingLeft = Number.parseFloat(textareaStyle.paddingLeft) || 0;
    const paddingRight = Number.parseFloat(textareaStyle.paddingRight) || 0;
    return Math.max(1, editorViewportWidth - paddingLeft - paddingRight);
  }

  let selectedDocumentFormat = $derived(
    filePath === null ? getDocumentFormatById(selectedDocumentFormatId) : null
  );
  let activeDocumentFormat = $derived(
    selectedDocumentFormat ?? getDocumentFormatForContent(fileContent, filePath || fileName)
  );
  let shouldShowNewDocumentFormatToolbar = $derived(
    !isSettingsWindow && filePath === null && fileContent.length === 0
  );
  let isActiveDocumentRenderEnabled = $derived(
    isEnhancedDocumentWithinBudget
    && isDocumentFormatRenderEnabled(activeDocumentFormat, documentFeatureSettings)
  );
  let isActiveDocumentEditEnabled = $derived(isDocumentFormatEditEnabled(activeDocumentFormat, documentFeatureSettings));

  let renderWrapContentWidth = $derived(getEditorWrapContentWidth());
  const markdownPresentationCache = new MarkdownPresentationCache();
  let markdownPresentation = $derived(isRenderMode && isActiveDocumentRenderEnabled && activeDocumentFormat.id === 'markdown'
    ? markdownPresentationCache.get(fileContent, lineStartOffsets, latestContentChange) : markdownPresentationCache.clear());
  let markdownRichBlocks = $derived(
    markdownSyntaxEditRange && markdownSyntaxEditRange.tabId === activeTabId
      ? markdownPresentation.blocks.filter((block) =>
          markdownSyntaxEditRange!.end < block.start || markdownSyntaxEditRange!.start > block.end
        )
      : markdownPresentation.blocks
  );
  let markdownRichByLine = $derived.by(() => {
    const lines = new Map<number, MarkdownRichBlock>();
    for (const block of markdownRichBlocks) {
      for (let line = block.startLine; line <= block.endLine; line += 1) lines.set(line, block);
    }
    return lines;
  });
  let markdownTableBlocks = $derived(markdownPresentation.tables);
  let markdownTableByLine = $derived.by(() => {
    const lines = new Map<number, MarkdownTableBlock>();
    for (const block of markdownTableBlocks) {
      for (let line = block.startLine; line <= block.endLine; line += 1) lines.set(line, block);
    }
    return lines;
  });
  let blockLineHeightOverrides = $derived.by(() => {
    const heights = new Map<number, number>();
    for (const block of markdownRichBlocks) {
      const lines = block.endLine - block.startLine + 1;
      heights.set(block.startLine, measuredLineHeight * (block.listChunk ? lines : Math.min(6, lines)));
      for (let line = block.startLine + 1; line <= block.endLine; line += 1) heights.set(line, 0);
    }
    for (const block of markdownTableBlocks) {
      heights.set(block.startLine, 48 + block.document.rows.length * 31);
      for (let line = block.startLine + 1; line <= block.endLine; line += 1) heights.set(line, 0);
    }
    return heights;
  });
  let renderedLineMeasurementContext = $derived([
    renderWrapContentWidth.toFixed(3),
    measuredLineHeight.toFixed(3),
    currentFontSize,
    currentRenderFontFamilyCSS,
    activeColors.renderFontWeight,
    tabSize,
    activeDocumentFormat.id,
    JSON.stringify(documentFeatureSettings),
    JSON.stringify(markdownRenderSettings),
    markdownTableBlocks.map((block) => `${block.startLine}:${block.endLine}`).join(','),
    markdownRichBlocks.map((block) => `${block.startLine}:${block.endLine}`).join(','),
    delimitedTableHighlightHeader,
    delimitedTableShowRowIndices
  ].join('|'));
  let renderLineLayout = $derived(getEditorLineLayout(editorLineLayoutCache, {
    content: fileContent,
    lineStartOffsets,
    contentWidth: renderWrapContentWidth,
    tabSize,
    fencedCodeRanges: fencedCodeBlocks,
    wrapEnabled: isRenderMode && isEnhancedDocumentWithinBudget,
    measurements: renderedLineHeightMeasurements,
    measurementContext: renderedLineMeasurementContext,
    measuredLineHeight,
    fencedCodeHorizontalPadding,
    measureTextEndWidth: measureEditorTextEndWidth,
    measureTextWidth: measureEditorTextWidth,
    getListContinuationIndent: getMeasuredListContinuationIndent,
    lineHeightOverrides: blockLineHeightOverrides,
    change: latestContentChange
  }));
  let renderEditorScrollHeight = $derived(getEditorScrollHeight({
    baseBottomPadding: editorBottomPadding,
    clientHeight,
    renderedContentHeight: renderLineLayout.totalHeight,
    topPadding: editorTopPadding
  }));
  let shouldRenderHighlightLayer = $derived(isRenderMode && isEnhancedDocumentWithinBudget);

  function syncRenderedLineHeightMeasurements() {
    if (!shouldRenderHighlightLayer || !editorViewportEl) return;
    const hasCurrentMeasurements = renderedLineHeightMeasurements.content === fileContent
      && renderedLineHeightMeasurements.context === renderedLineMeasurementContext;
    let nextHeights = hasCurrentMeasurements ? renderedLineHeightMeasurements.heights : {};
    const observedHeights: Record<number, number> = hasCurrentMeasurements ? nextHeights : {};
    let hasChanged = false;

    // 보이는 줄의 실측 높이가 현재 배치와 달라졌을 때만 높이 표를 갱신한다.
    for (const lineElement of editorViewportEl.querySelectorAll<HTMLElement>('.backdrop-line')) {
      const lineIndex = Number(lineElement.dataset.lineIndex);
      if (!Number.isFinite(lineIndex)) continue;

      const observedHeight = lineElement.getBoundingClientRect().height;
      const height = Math.max(measuredLineHeight, observedHeight);
      const previousHeight = hasCurrentMeasurements
        ? nextHeights[lineIndex]
        : renderLineLayout.getLineHeight(lineIndex);
      if (!hasCurrentMeasurements) {
        observedHeights[lineIndex] = height;
      }
      if (previousHeight !== undefined && Math.abs(previousHeight - height) <= 0.25) {
        continue;
      }

      if (!hasChanged) {
        nextHeights = hasCurrentMeasurements ? { ...nextHeights } : observedHeights;
        hasChanged = true;
      }
      nextHeights[lineIndex] = height;
    }

    if (!hasChanged) {
      // 높이가 같아도 줄바꿈 위치와 글자 좌표는 달라질 수 있다.
      renderViewportController?.syncCaretAfterLayout();
      scheduleRenderedHighlights();
      return;
    }
    const viewport = editorViewportEl;
    const previousScrollTop = viewport.scrollTop;
    const wasAtBottom = previousScrollTop > 0
      && Math.abs(viewport.scrollHeight - viewport.clientHeight - previousScrollTop) <= 1;
    renderedLineHeightMeasurements = {
      content: fileContent,
      context: renderedLineMeasurementContext,
      heights: nextHeights
    };
    void tick().then(() => {
      // 끝에서 새 표시 줄을 실측해 높이가 늘어나도 사용자가 도달한 끝을 유지한다.
      if (wasAtBottom && editorViewportEl === viewport && viewport.scrollTop >= previousScrollTop) {
        viewport.scrollTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
        updateActiveTab({ scrollTop: viewport.scrollTop });
      }
      renderViewportController?.syncCaretAfterLayout();
      scheduleRenderedHighlights();
    });
  }

  $effect(() => {
    void [fileContent, renderedLineMeasurementContext, shouldRenderHighlightLayer];
    let cancelled = false;
    void tick().then(() => {
      if (!cancelled) syncRenderedLineHeightMeasurements();
    });
    return () => { cancelled = true; };
  });

  function observeRenderedLine(node: HTMLElement) {
    if (!isBrowser) return;

    renderedLineResizeObserver ??= new ResizeObserver(syncRenderedLineHeightMeasurements);
    renderedLineResizeObserver.observe(node);

    return {
      destroy() {
        renderedLineResizeObserver?.unobserve(node);
      }
    };
  }

  // 가상화 범위 계산
  let startLine = $derived(Math.max(
    0,
    renderLineLayout.findLineIndex(scrollTop - editorTopPadding) - virtualLineOverscan
  ));
  let endLine = $derived(Math.min(
    lineCount - 1,
    renderLineLayout.findLineIndex(scrollTop + clientHeight - editorTopPadding) + virtualLineOverscan
  ));

  // 렌더 모드 텍스트 및 가상화 파싱 라인 생성
  let pairedDelimiterHighlight = $derived(
    isEditorFocused && !hasEditorSelection && isRenderMode && isActiveDocumentRenderEnabled
      ? getLocalPairedDelimiterHighlight(fileContent, caretOffset)
      : null
  );
  let activeDelimitedTableSeparator = $derived<DelimitedTableSeparator | null>(
    activeDocumentFormat.id === 'csv' ? ',' : activeDocumentFormat.id === 'tsv' ? '\t' : null
  );
  let activeDelimitedTableDocument = $derived(
    activeDelimitedTableSeparator && isRenderMode && isActiveDocumentRenderEnabled
      ? parseDelimitedTableWithinBudget(fileContent, activeDelimitedTableSeparator)
      : null
  );
  let shouldShowDelimitedTableEditor = $derived(
    isRenderMode && isActiveDocumentRenderEnabled && activeDelimitedTableDocument !== null
  );
  let activeSelectionStart = $derived(activeTab?.selectionStart ?? 0);
  let activeSelectionEnd = $derived(activeTab?.selectionEnd ?? 0);
  let selectedCharCount = $derived.by<number | null>(() => {
    if (shouldShowDelimitedTableEditor) {
      selectionCharacterCountCache.clear();
      return delimitedTableSelectionCount;
    }
    if (multiCaret) {
      selectionCharacterCountCache.clear();
      const result = countMultiCaretSelectedCharacters(fileContent, multiCaret.ranges, charCount);
      return result.hasSelection ? result.count : null;
    }
    const start = Math.max(0, Math.min(activeSelectionStart, activeSelectionEnd, fileContent.length));
    const end = Math.max(start, Math.min(Math.max(activeSelectionStart, activeSelectionEnd), fileContent.length));
    if (start === end) {
      selectionCharacterCountCache.clear();
      return null;
    }
    return selectionCharacterCountCache.getSingleRange(fileContent, start, end, charCount);
  });
  let statusCharacterCountText = $derived(
    selectedCharCount !== null
      ? t('status.selectedCharacterCount', { count: characterCountFormatter.format(selectedCharCount) })
      : t('status.characterCount', { count: formattedCharCount })
  );
  let shouldShowDocumentSyntaxStatus = $derived(activeDocumentFormat.validatesSyntax && isActiveDocumentRenderEnabled);
  let documentDiagnostic = $state<DocumentDiagnostic | null>(null);
  let documentRender = $derived(parseDocumentForRender(fileContent, {
    pathOrName: filePath || fileName,
    formatId: selectedDocumentFormat?.id,
    tabSize,
    lineStartOffsets,
    lineRange: { startLine, endLine },
    renderEnabled: isActiveDocumentRenderEnabled,
    featureSettings: documentFeatureSettings,
    markdownSettings: markdownRenderSettings,
    renderCache: documentRenderCache,
    contentChange: latestContentChange
  }));
  let parsedLines = $derived(documentRender.lines);


  function getTokenTextLength(token: Token): number {
    if (token.children?.length) {
      return token.children.reduce((length, child) => length + getTokenTextLength(child), 0);
    }
    return token.text?.length ?? 0;
  }

  interface RenderListTokenParts {
    prefixTokens: Token[];
    bodyTokens: Token[];
  }

  const listRenderTokenPartsCache = new WeakMap<Token[], Map<number, RenderListTokenParts | null>>();

  function getListRenderTokenParts(tokens: Token[], prefixLength: number): RenderListTokenParts | null {
    let byPrefix = listRenderTokenPartsCache.get(tokens);
    if (byPrefix?.has(prefixLength)) {
      return byPrefix.get(prefixLength) ?? null;
    }
    const result = computeListRenderTokenParts(tokens, prefixLength);
    if (!byPrefix) {
      byPrefix = new Map();
      listRenderTokenPartsCache.set(tokens, byPrefix);
    }
    byPrefix.set(prefixLength, result);
    return result;
  }

  function computeListRenderTokenParts(tokens: Token[], prefixLength: number): RenderListTokenParts | null {
    if (prefixLength === 0) {
      return { prefixTokens: [], bodyTokens: tokens };
    }

    const prefixTokens: Token[] = [];
    let remaining = prefixLength;
    for (let index = 0; index < tokens.length; index += 1) {
      const token = tokens[index];
      const tokenLength = getTokenTextLength(token);
      if (tokenLength <= remaining) {
        prefixTokens.push(token);
        remaining -= tokenLength;
        if (remaining === 0) {
          return { prefixTokens, bodyTokens: tokens.slice(index + 1) };
        }
        continue;
      }

      if (token.children?.length) return null;
      const tokenText = token.text ?? '';
      const tokenStart = token.start;
      const prefixText = tokenText.slice(0, remaining);
      const bodyText = tokenText.slice(remaining);
      if (prefixText) {
        prefixTokens.push({
          ...token,
          text: prefixText,
          end: tokenStart === undefined ? token.end : tokenStart + remaining
        });
      }
      const bodyToken: Token = {
        ...token,
        text: bodyText,
        start: tokenStart === undefined ? token.start : tokenStart + remaining
      };
      return {
        prefixTokens,
        bodyTokens: bodyText ? [bodyToken, ...tokens.slice(index + 1)] : tokens.slice(index + 1)
      };
    }

    return remaining === 0 ? { prefixTokens, bodyTokens: [] } : null;
  }

  let renderListLineLayouts = $derived(
    renderLineLayout.listLayouts.slice(startLine, endLine + 1)
  );

  const syntaxDiagnosticDelayMs = 500;

  $effect(() => {
    const content = fileContent;
    const pathOrName = filePath || fileName;
    const format = activeDocumentFormat;
    const featureSettings = normalizeDocumentFeatureSettings(documentFeatureSettings);
    const requestLocale = locale;
    const requestId = ++documentDiagnosticRequestId;
    documentDiagnosticWorkerClient?.cancel();

    if (
      !isEnhancedDocumentWithinBudget
      || !format.validatesSyntax
      || !isDocumentFormatRenderEnabled(format, featureSettings)
    ) {
      documentDiagnostic = null;
      return;
    }

    const timer = setTimeout(() => {
      if (!documentDiagnosticWorkerClient) {
        documentDiagnostic = getDocumentDiagnostic(content, {
          pathOrName,
          featureSettings,
          locale: requestLocale
        });
        return;
      }

      void documentDiagnosticWorkerClient.diagnose({
        requestId,
        content,
        pathOrName,
        featureSettings,
        locale: requestLocale
      }).then((response) => {
        if (response.requestId === documentDiagnosticRequestId) {
          documentDiagnostic = response.diagnostic;
        }
      }).catch((error) => {
        if (error instanceof DocumentDiagnosticCancelledError) return;
        if (requestId !== documentDiagnosticRequestId) return;
        console.error('Document diagnostic worker failed:', error);
        documentDiagnostic = getDocumentDiagnostic(content, {
          pathOrName,
          featureSettings,
          locale: requestLocale
        });
      });
    }, syntaxDiagnosticDelayMs);

    return () => {
      clearTimeout(timer);
      documentDiagnosticWorkerClient?.cancel();
    };
  });

  // 줄 높이 실측 로직
  function measureLineHeight() {
    if (!isBrowser) return;
    const testEl = document.createElement('div');
    const fontFamilyVal = isRenderMode ? currentRenderFontFamilyCSS : 'var(--font-notepad)';
    testEl.style.fontFamily = fontFamilyVal;
    testEl.style.fontSize = `${currentFontSize}pt`;
    testEl.style.lineHeight = '1.5';
    testEl.style.position = 'absolute';
    testEl.style.visibility = 'hidden';
    testEl.style.whiteSpace = 'pre';
    testEl.innerText = 'A';
    document.body.appendChild(testEl);
    const rect = testEl.getBoundingClientRect();
    measuredLineHeight = rect.height || testEl.clientHeight || 22;
    document.body.removeChild(testEl);
  }

  function getEditorTextMeasureContext(): CanvasRenderingContext2D | null {
    if (!isBrowser) return null;

    if (!editorTextMeasureCanvas) {
      editorTextMeasureCanvas = document.createElement('canvas');
      editorTextMeasureContext = editorTextMeasureCanvas.getContext('2d');
    }

    if (!editorTextMeasureContext) return null;

    const fontFamily = isRenderMode ? currentRenderFontFamilyCSS : notepadFontFamilyCSS;
    const fontWeight = isRenderMode ? activeColors.renderFontWeight : '400';
    const font = `${fontWeight} ${currentFontSize}pt ${fontFamily}`;
    if (font !== editorTextMeasureFont) {
      editorTextMeasureFont = font;
      editorTextMeasureContext.font = font;
      editorTextWidthCache.clear();
    }

    return editorTextMeasureContext;
  }

  function measureEditorPlainTextWidth(text: string): number {
    if (!isBrowser || text.length === 0) return 0;

    const context = getEditorTextMeasureContext();
    if (!context) return 0;

    const cachedWidth = editorTextWidthCache.get(text);
    if (cachedWidth !== undefined) return cachedWidth;

    const width = context.measureText(text).width;
    editorTextWidthCache.set(text, width);
    return width;
  }

  function getIndentGuideLeft(indentIndex: number): number {
    const indentPrefix = ' '.repeat(Math.max(0, indentIndex) * tabSize);
    return (editorHorizontalPadding / 2) + measureEditorPlainTextWidth(indentPrefix);
  }

  function measureEditorTextWidth(text: string): number {
    return measureEditorTextEndWidth(text, 0);
  }

  function ensureRenderedCaretLineVisible(offset: number): boolean {
    if (!editorViewportEl || !isRenderMode || !isEnhancedDocumentWithinBudget) return false;
    // 복합 블록의 중간 원문 줄은 높이 0이다. 보이는 블록은 실제 글자 사각형으로 스크롤한다.
    if (getRichRoot(offset)) return false;

    const sourceLine = findLineIndexForOffset(offset);
    const table = markdownTableByLine.get(sourceLine);
    if (table && getMarkdownTableRoot(table)) return false;
    const lineIndex = table?.startLine ?? markdownRichByLine.get(sourceLine)?.startLine ?? sourceLine;
    const lineStart = lineStartOffsets[lineIndex] ?? 0;
    const lineEnd = getLineEndOffset(fileContent, lineStart);
    const lineTop = getRenderLineTop(lineIndex) + editorTopPadding;
    const lineBottom = lineTop + getRenderLineHeight(lineIndex);
    const viewportTop = editorViewportEl.scrollTop;
    const viewportBottom = viewportTop + editorViewportEl.clientHeight;
    let nextScrollTop = viewportTop;

    if (lineBottom <= viewportTop) {
      nextScrollTop = Math.max(0, lineTop - editorTopPadding);
    } else if (lineTop >= viewportBottom) {
      const bottomPadding = offset >= lineEnd ? editorBottomPadding : 0;
      nextScrollTop = lineBottom + bottomPadding - editorViewportEl.clientHeight;
    } else {
      return false;
    }

    const maximumScrollTop = Math.max(0, renderEditorScrollHeight - editorViewportEl.clientHeight);
    nextScrollTop = Math.max(0, Math.min(nextScrollTop, maximumScrollTop));
    if (Math.abs(nextScrollTop - viewportTop) <= 0.5) return false;

    steadyEditorCaretVisible = false;
    editorViewportEl.scrollTop = nextScrollTop;
    updateActiveTab({ scrollTop: nextScrollTop });
    requestAnimationFrame(() => syncSteadyEditorCaretPosition());
    return true;
  }

  function syncSteadyEditorCaretPosition(revealCaret = false) {
    if (!textareaEl) return;

    const textareaStart = textareaEl.selectionStart;
    const textareaEnd = textareaEl.selectionEnd;
    const { start } = getTextareaSelectionInContent();
    steadyEditorCaretCollapsed = textareaStart === textareaEnd;
    if (!steadyEditorCaretCollapsed) {
      if (isRenderMode) {
        steadyEditorCaretVisible = false;
      }
      return;
    }

    if (isRenderMode) {
      const editorHasFocus = isEditorFocused || document.activeElement === textareaEl;
      steadyEditorCaretVisible = editorHasFocus && isActiveDocumentRenderEnabled && shouldRenderHighlightLayer;
      if (!steadyEditorCaretVisible) return;
      if (getFenceInteriorDirection(start) !== undefined) {
        steadyEditorCaretVisible = false;
        return;
      }
      if (revealCaret && ensureRenderedCaretLineVisible(start)) return;

      const table = markdownTableByLine.get(findLineIndexForOffset(start));
      if (table && start > table.start && start < table.end) {
        steadyEditorCaretVisible = false;
        if (revealCaret && document.activeElement === textareaEl) {
          void tick().then(() => focusMarkdownTableCell(table, start));
        }
        return;
      }

      const caretRect = getRenderedCaretRectForOffset(start);
      if (!caretRect || !editorViewportEl) {
        steadyEditorCaretVisible = false;
        return;
      }

      const viewportRect = editorViewportEl.getBoundingClientRect();
      if (revealCaret && revealRenderedRect(caretRect, viewportRect)) {
        steadyEditorCaretVisible = false;
        requestAnimationFrame(() => syncSteadyEditorCaretPosition());
        return;
      }

      steadyEditorCaretLeft = caretRect.left - viewportRect.left;
      steadyEditorCaretTop = caretRect.top - viewportRect.top + editorViewportEl.scrollTop;
      steadyEditorCaretHeight = Math.max(1, caretRect.height);
      return;
    }

    // 원문 모드는 자동 줄바꿈 경계까지 아는 입력 요소의 기본 캐럿을 사용한다.
    steadyEditorCaretVisible = false;
  }

  function restartSteadyEditorCaretBlink() {
    steadyEditorCaretBlinkKey += 1;
  }

  function revealRenderedRect(rect: DOMRect, viewport = editorViewportEl?.getBoundingClientRect()): boolean {
    if (!editorViewportEl || !viewport) return false;
    const delta = Math.min(0, rect.top - viewport.top) || Math.max(0, rect.bottom - viewport.bottom);
    const next = clamp(editorViewportEl.scrollTop + delta, 0, Math.max(0, renderEditorScrollHeight - editorViewportEl.clientHeight));
    if (Math.abs(next - editorViewportEl.scrollTop) <= 0.5) return false;
    editorViewportEl.scrollTop = next;
    updateActiveTab({ scrollTop: next });
    return true;
  }

  function hideSteadyEditorCaret() {
    steadyEditorCaretVisible = false;
  }

  function keepEditorCaretVisibleDuringEdit() {
    if (isRenderMode) {
      renderViewportController?.requestCaretReveal();
      return;
    }

    hideSteadyEditorCaret();
  }

  function syncEditorCaretVisibilityForCurrentMode() {
    if (isRenderMode) {
      keepEditorCaretVisibleDuringEdit();
    } else {
      hideSteadyEditorCaret();
    }
  }

  // 폰트 변경 반응성
  $effect(() => {
    const _size = currentFontSize;
    const _mode = isRenderMode;
    const _family = renderFontFamily;
    measureLineHeight();
  });

  // 뷰포트 크기 변경 관찰
  $effect(() => {
    const viewport = editorViewportEl;
    if (!viewport || !renderViewportController) return;

    untrack(() => {
      liveEditorViewportWidth = viewport.clientWidth || editorViewportWidth;
      renderViewportController.connectViewport(
        liveEditorViewportWidth,
        viewport.clientHeight || clientHeight
      );
    });

    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;

      liveEditorViewportWidth = entry.contentRect.width;
      renderViewportController.observeViewportSize(
        entry.contentRect.width,
        entry.contentRect.height
      );
    });
    observer.observe(viewport);
    return () => {
      observer.disconnect();
      renderViewportController.disconnectViewport();
    };
  });

  function openFile(openedFile: OpenedFile, replaceCleanUntitled = true) {
    const existingTab = findOpenFileTab(tabs, openedFile.path);
    if (existingTab) {
      activateTab(existingTab.id);
      return;
    }

    const openedTab = createEditorTab({
      filePath: openedFile.path,
      fileName: getFileNameFromPath(openedFile.path),
      fileContent: openedFile.content,
      encoding: openedFile.encoding,
      isDirty: false
    });
    const activeTab = getActiveTab();

    if (replaceCleanUntitled && activeTab && isCleanUntitledTab(activeTab)) {
      replaceActiveTabWith(openedTab);
    } else {
      addTab(openedTab);
    }
  }

  async function openDroppedFiles(paths: string[]) {
    if (!paths.length || isSettingsWindow) return;

    try {
      isLoading = true;
      errorMsg = null;
      captureActiveEditorView();
      const openedFiles = await desktopFiles.openFilePaths(paths);
      for (const openedFile of openedFiles) {
        openFile(openedFile, false);
      }
    } catch (err: any) {
      errorMsg = localizeError('error.readFile', err);
    } finally {
      isLoading = false;
    }
  }

  $effect(() => {
    if (!isBrowser || !hasTauriRuntime() || isSettingsWindow) return;

    let isDisposed = false;
    let unlistenDragDrop: UnlistenFn | undefined;
    desktopWindows.current().onDragDropEvent((event) => {
      if (event.payload.type === 'drop') {
        void openDroppedFiles(event.payload.paths);
      }
    }).then((unlisten) => {
      if (isDisposed) {
        unlisten();
      } else {
        unlistenDragDrop = unlisten;
      }
    }).catch((err) => {
      console.error('Failed to listen for dropped files:', err);
    });

    return () => {
      isDisposed = true;
      if (unlistenDragDrop) unlistenDragDrop();
    };
  });

  async function loadStartupFiles() {
    if (hasLoadedStartupFiles || !hasTauriRuntime() || isSettingsWindow) return;
    hasLoadedStartupFiles = true;

    try {
      const startupFiles = await desktopFiles.getStartupFiles();
      if (!startupFiles.length) return;

      isLoading = true;
      errorMsg = null;
      captureActiveEditorView();
      for (const startupFile of startupFiles) {
        openFile(startupFile);
      }
    } catch (err: any) {
      errorMsg = localizeError('error.readFile', err);
    } finally {
      isLoading = false;
    }
  }

  function getOpenTabPaths(): string[] {
    return tabs.flatMap(tab => tab.filePath === null ? [] : [tab.filePath]);
  }

  function syncFileOpenRequests(replaceFirstBlank = false): Promise<void> {
    pendingFileOpenTask = pendingFileOpenTask.then(async () => {
      let requests = await desktopFiles.takePendingOpenFiles(getOpenTabPaths());
      while (requests.length > 0) {
        captureActiveEditorView();
        errorMsg = null;
        for (const request of requests) {
          if (request.kind === 'open') {
            openFile(request.file, replaceFirstBlank);
            replaceFirstBlank = false;
          } else if (request.kind === 'activate') {
            const tab = findOpenFileTab(tabs, request.path);
            if (tab) activateTab(tab.id);
          } else {
            errorMsg = localizeError('error.readFile', request.error);
          }
        }
        // 새 탭 목록을 보내고, 파일을 여는 동안 들어온 다음 요청도 가져온다.
        requests = await desktopFiles.takePendingOpenFiles(getOpenTabPaths());
      }
    }).catch(error => {
      errorMsg = localizeError('error.readFile', error);
    });
    return pendingFileOpenTask;
  }

  $effect(() => {
    if (!receivesFileOpenRequests) return;
    const paths = JSON.stringify(getOpenTabPaths());
    if (paths === lastScheduledOpenPaths) return;
    lastScheduledOpenPaths = paths;
    void syncFileOpenRequests();
  });

  function focusEditorOnStartup() {
    if (!textareaEl || hasFocusedEditorOnStartup) return;
    textareaEl.focus({ preventScroll: true });
    updateCursorPosition();
    hasFocusedEditorOnStartup = true;
  }

  async function showMainWindowAfterStartup() {
    const appWindow = desktopWindows.current();

    try {
      await Promise.all([
        appWindow.setTitle(getCurrentWindowTitle()),
        appWindow.show()
      ]);
      await appWindow.setFocus();
    } catch (err) {
      console.error('Failed to show main window:', err);
    } finally {
      requestAnimationFrame(focusEditorOnStartup);
    }
  }

  function showTransientStatus(messageText: string, durationMs = 4_000) {
    transientStatusMessage = messageText;
    if (transientStatusTimer) {
      clearTimeout(transientStatusTimer);
    }
    transientStatusTimer = setTimeout(() => {
      transientStatusMessage = null;
      transientStatusTimer = null;
    }, durationMs);
  }

  async function refreshInstalledAppVersion() {
    installedAppVersion = await getInstalledAppVersion();
  }

  function getUpdatePromptText(update: Update): string {
    const releaseNotes = update.body?.trim();
    const notes = releaseNotes
      ? `\n\n${t('update.releaseNotes', {
          notes: `${releaseNotes.slice(0, 600)}${releaseNotes.length > 600 ? '\n…' : ''}`
        })}`
      : '';
    return t('update.availablePrompt', {
      version: update.version,
      currentVersion: update.currentVersion,
      notes
    });
  }

  async function installAvailableAppUpdate(update: Update) {
    if (isInstallingUpdate) {
      showTransientStatus(t('update.installing'));
      return;
    }

    isInstallingUpdate = true;
    try {
      const canRestart = await shouldCloseEditorWindow();
      if (!canRestart) {
        showTransientStatus(t('update.cancelled'));
        return;
      }

      let downloadedBytes = 0;
      let contentLength: number | undefined;
      const handleDownloadEvent = (event: DownloadEvent) => {
        if (event.event === 'Started') {
          contentLength = event.data.contentLength;
          showTransientStatus(t('update.downloading'), 120_000);
        } else if (event.event === 'Progress') {
          downloadedBytes += event.data.chunkLength;
          if (contentLength && contentLength > 0) {
            const percent = Math.min(100, Math.round((downloadedBytes / contentLength) * 100));
            showTransientStatus(t('update.downloadingProgress', { percent }), 120_000);
          }
        } else if (event.event === 'Finished') {
          showTransientStatus(t('update.restarting'), 120_000);
        }
      };

      await installAppUpdate(update, handleDownloadEvent);
    } catch (err) {
      if (availableAppUpdate === update) {
        availableAppUpdate = null;
      }
      await closeAppUpdate(update);
      const detail = err instanceof Error ? err.message : String(err);
      console.error('Failed to update application:', err);
      showTransientStatus(t('update.failed', { detail }), 7_000);
    } finally {
      isInstallingUpdate = false;
    }
  }

  async function promptToInstallAppUpdate(update: Update) {
    const shouldInstall = await ask(getUpdatePromptText(update), {
      title: t('update.title'),
      kind: 'info',
      okLabel: t('update.install'),
      cancelLabel: t('update.later')
    });

    if (!shouldInstall) {
      showTransientStatus(t('update.postponed'));
      return;
    }

    await installAvailableAppUpdate(update);
  }

  async function checkForUpdates(source: 'startup' | 'manual') {
    const isManualCheck = source === 'manual';
    if (isCheckingForUpdate || isInstallingUpdate) {
      if (isManualCheck) {
        showTransientStatus(isInstallingUpdate ? t('update.installing') : t('update.checking'));
      }
      return;
    }

    isCheckingForUpdate = true;
    if (isManualCheck) {
      showTransientStatus(t('update.checking'), 20_000);
    }

    try {
      const update = availableAppUpdate ?? await checkForAppUpdate();
      if (!update) {
        if (isManualCheck) {
          showTransientStatus(t('update.latest', { version: installedAppVersion }));
        }
        return;
      }

      availableAppUpdate = update;
      if (isManualCheck) {
        await promptToInstallAppUpdate(update);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.error('Failed to check for application update:', err);
      if (isManualCheck) {
        showTransientStatus(t('update.failed', { detail }), 7_000);
      }
    } finally {
      isCheckingForUpdate = false;
    }
  }

  function scheduleStartupUpdateCheck() {
    if (hasCheckedForUpdateOnStartup || !hasTauriRuntime() || isSettingsWindow) return;
    hasCheckedForUpdateOnStartup = true;
    startupUpdateTimer = setTimeout(() => {
      startupUpdateTimer = null;
      void checkForUpdates('startup');
    }, 1_000);
  }

  function handleManualUpdateCheck() {
    closeAllDropdown();
    void checkForUpdates('manual');
  }

  function handleAvailableUpdateInstall() {
    closeAllDropdown();
    if (!availableAppUpdate) return;
    void installAvailableAppUpdate(availableAppUpdate);
  }

  function handleAboutDialogOpen() {
    closeAllDropdown();
    isAboutDialogOpen = true;
    void refreshInstalledAppVersion();
  }

  async function receiveStartupTabTransfer(): Promise<boolean> {
    if (!startupTabTransferMetadata) return true;

    try {
      await ensureTabTransferListeners();
      const received = await requestIncomingTabTransfer(startupTabTransferMetadata, 0);
      if (received) {
        const url = new URL(window.location.href);
        url.searchParams.delete(tabTransferIdQueryKey);
        url.searchParams.delete(tabTransferSourceQueryKey);
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
      return received;
    } catch (error) {
      console.error('Failed to initialize detached tab window:', error);
      return false;
    }
  }

  async function initializeMainWindowAfterStartup() {
    const label = getCurrentEditorWindowLabel();
    if (label !== 'main') {
      void desktopFiles.setupEditorWindowWheel().catch((error) => {
        console.error('Failed to initialize horizontal wheel for editor window:', error);
      });
    }
    const receivedStartupTransfer = await receiveStartupTabTransfer();
    if (startupTabTransferMetadata && !receivedStartupTransfer) {
      await desktopWindows.current().destroy().catch(() => {});
      return;
    }
    if (label === 'main') {
      if (supportsVirtualDesktopWindows) await syncWindowRouting(separateVirtualDesktopWindows);
      await loadStartupFiles();
    }
    try {
      await desktopWindows.current().listen('text-pad-open-files-requested', () => {
        if (receivesFileOpenRequests) void syncFileOpenRequests();
      });
      await syncFileOpenRequests(label.startsWith('editor-launch-'));
      receivesFileOpenRequests = true;
    } catch (error) {
      console.error('Failed to initialize file open requests:', error);
    }
    await showMainWindowAfterStartup();
    void refreshInstalledAppVersion();
    scheduleStartupUpdateCheck();
  }

  $effect(() => {
    if (!textareaEl || isSettingsWindow || hasShownMainWindowOnStartup) return;
    hasShownMainWindowOnStartup = true;

    if (!hasTauriRuntime()) {
      requestAnimationFrame(focusEditorOnStartup);
      return;
    }

    setTimeout(() => {
      void initializeMainWindowAfterStartup();
    }, 0);
  });

  // 창 제목 동기화 (Rune Effect)
  $effect(() => {
    if (!hasTauriRuntime()) return;
    const appWindow = desktopWindows.current();
    const title = getCurrentWindowTitle();
    appWindow.setTitle(title).catch(() => {});
  });

  // 커서 위치 업데이트
  function findLineIndexForOffset(offset: number): number {
    let low = 0;
    let high = lineStartOffsets.length - 1;

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const current = lineStartOffsets[mid] ?? 0;
      const next = lineStartOffsets[mid + 1] ?? Number.POSITIVE_INFINITY;

      if (offset >= current && offset < next) return mid;
      if (offset < current) high = mid - 1;
      else low = mid + 1;
    }

    return Math.max(0, lineStartOffsets.length - 1);
  }

  function updateEditorSelectionState() {
    hasEditorSelection = multiCaret?.ranges.some(range => range.anchor !== range.head) || (textareaEl
      ? textareaEl.selectionStart !== textareaEl.selectionEnd
      : false);
  }

  function clearRenderedSelectionHighlight() {
    if (renderedSelectionDecorations.length) renderedSelectionDecorations = [];
    if (!supportsRenderedHighlights) return;
    CSS.highlights.delete(renderedSelectionHighlightName);
  }

  function clearRenderedPairHighlight() {
    if (renderedPairDecorations.length > 0) renderedPairDecorations = [];
  }

  function getTextNodeBoundary(
    root: HTMLElement,
    targetOffset: number,
    preferNextTextNode = false
  ): { node: Text; offset: number } | null {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let remainingOffset = Math.max(0, targetOffset);
    let lastNonEmptyTextNode: Text | null = null;
    let textNode = walker.nextNode() as Text | null;

    while (textNode) {
      const textLength = textNode.data.length;
      if (textLength === 0) {
        textNode = walker.nextNode() as Text | null;
        continue;
      }

      lastNonEmptyTextNode = textNode;
      if (remainingOffset < textLength || (!preferNextTextNode && remainingOffset === textLength)) {
        return { node: textNode, offset: remainingOffset };
      }
      remainingOffset -= textLength;
      textNode = walker.nextNode() as Text | null;
    }

    return lastNonEmptyTextNode
      ? { node: lastNonEmptyTextNode, offset: lastNonEmptyTextNode.data.length }
      : null;
  }

  function getVisibleRenderedRange(rangeStart: number, rangeEnd: number): Range | null {
    if (!editorViewportEl || rangeEnd <= rangeStart) return null;

    const lineIndex = findLineIndexForOffset(rangeStart);
    if (lineIndex < startLine || lineIndex > endLine) return null;

    const lineStart = lineStartOffsets[lineIndex] ?? 0;
    const lineText = getLineTextForLayout(fileContent, lineStartOffsets, lineIndex);
    const lineEnd = lineStart + lineText.length;
    if (rangeStart < lineStart || rangeEnd > lineEnd) return null;

    const lineContent = editorViewportEl.querySelector(
      `.backdrop-line[data-line-index="${lineIndex}"] .line-content`
    ) as HTMLElement | null;
    if (!lineContent) return null;

    const startBoundary = getTextNodeBoundary(lineContent, rangeStart - lineStart);
    const endBoundary = getTextNodeBoundary(lineContent, rangeEnd - lineStart);
    if (!startBoundary || !endBoundary) return null;

    const range = document.createRange();
    range.setStart(startBoundary.node, startBoundary.offset);
    range.setEnd(endBoundary.node, endBoundary.offset);
    return range;
  }

  function getVisibleRenderedSelectionRanges(selection: EditorSelection): Range[] {
    if (!editorViewportEl || selection.start === selection.end) return [];

    const ranges: Range[] = [];
    for (const block of markdownRichBlocks) {
      if (selection.end <= block.start || selection.start >= block.end) continue;
      const root = getRichRoot(block.start);
      if (root) ranges.push(...getRichSelectionRanges(root, selection.start - block.start, selection.end - block.start));
    }
    if (isEditorFocused) {
      for (const block of markdownTableBlocks) {
        if (selection.end <= block.start || selection.start >= block.end
          || (selection.start <= block.start && selection.end >= block.end)) continue;
        const inputs = getMarkdownTableRoot(block)?.querySelectorAll<HTMLTextAreaElement>('textarea[data-table-column]');
        for (const input of inputs ?? []) {
          const row = Number(input.dataset.tableRow);
          const column = Number(input.dataset.tableColumn);
          const cell = block.cells[row]?.[column];
          const preview = input.previousElementSibling;
          if (!cell || !(preview instanceof HTMLElement) || !preview.classList.contains('table-cell-preview')) continue;
          const start = Math.max(selection.start, cell.start);
          const end = Math.min(selection.end, cell.end);
          if (start >= end) continue;
          if (preview.querySelector('[data-rich-offsets]')) {
            const localStart = getMarkdownCellPreviewSource(cell.start, start).length;
            const localEnd = getMarkdownCellPreviewSource(cell.start, end).length;
            ranges.push(...getRichSelectionRanges(preview, localStart, localEnd));
          } else {
            const from = getTextNodeBoundary(preview, lowerBound(cell.offsets, start));
            const to = getTextNodeBoundary(preview, lowerBound(cell.offsets, end));
            if (!from || !to) continue;
            const range = document.createRange();
            range.setStart(from.node, from.offset);
            range.setEnd(to.node, to.offset);
            ranges.push(range);
          }
        }
      }
    }
    for (let lineIndex = startLine; lineIndex <= endLine; lineIndex += 1) {
      if (fencedCodeByDelimiterLine.has(lineIndex) && !markdownRichByLine.has(lineIndex)) continue;
      const lineStart = lineStartOffsets[lineIndex] ?? 0;
      const lineText = getLineTextForLayout(fileContent, lineStartOffsets, lineIndex);
      const lineEnd = lineStart + lineText.length;
      const selectedStart = Math.max(selection.start, lineStart);
      const selectedEnd = Math.min(selection.end, lineEnd);
      if (selectedEnd <= selectedStart) continue;

      const range = getVisibleRenderedRange(selectedStart, selectedEnd);
      if (range) ranges.push(range);
    }

    return ranges;
  }

  function syncRenderedSelectionHighlight() {
    if (
      !editorViewportEl
      || !isRenderMode
      || !shouldRenderHighlightLayer
      || !hasEditorSelection
      || !textareaEl
    ) {
      clearRenderedSelectionHighlight();
      return;
    }

    const selections = multiCaret ? multiCaret.ranges.map(caretSelection) : [getTextareaSelectionInContent()];
    const ranges = selections.flatMap(getVisibleRenderedSelectionRanges);
    const rects = selections.flatMap(getRenderedSelectedLineBreakRects);
    if (supportsRenderedHighlights && ranges.length) {
      CSS.highlights.set(renderedSelectionHighlightName, new Highlight(...ranges));
    } else if (supportsRenderedHighlights) {
      CSS.highlights.delete(renderedSelectionHighlightName);
    } else {
      rects.push(...ranges.flatMap(range => Array.from(range.getClientRects())));
    }

    const viewport = editorViewportEl.getBoundingClientRect();
    const selectionScrollTop = editorViewportEl.scrollTop;
    const seenRects = new Set<string>();
    renderedSelectionDecorations = rects.filter(rect => {
      if (rect.width <= 0 || rect.height <= 0) return false;
      const key = `${rect.left}:${rect.top}:${rect.width}:${rect.height}`;
      if (seenRects.has(key)) return false;
      seenRects.add(key);
      return true;
    }).map(rect => ({
      left: rect.left - viewport.left,
      top: rect.top - viewport.top + selectionScrollTop,
      width: rect.width,
      height: rect.height
    }));
  }

  function getRenderedSelectedLineBreakRects(selection: EditorSelection): DOMRect[] {
    if (!editorViewportEl || selection.start === selection.end) return [];
    const first = Math.max(startLine, findLineIndexForOffset(selection.start));
    const last = Math.min(endLine, findLineIndexForOffset(selection.end) - 1);
    const width = Math.max(1, measureEditorPlainTextWidth(' '));
    const rects: DOMRect[] = [];
    for (let line = first; line <= last; line++) {
      if (fencedCodeByDelimiterLine.has(line) || markdownRichByLine.has(line) || markdownTableByLine.has(line)) continue;
      const row = editorViewportEl.querySelector<HTMLElement>(`.backdrop-line[data-line-index="${line}"]`);
      if (!row) continue;
      const text = getLineTextForLayout(fileContent, lineStartOffsets, line);
      const caret = getRenderedCaretRectFromLineText(row, text, text.length);
      if (caret) rects.push(new DOMRect(caret.left, caret.top, width, caret.height));
    }
    return rects;
  }

  function syncRenderedPairHighlight() {
    if (
      !isRenderMode
      || !shouldRenderHighlightLayer
      || !pairedDelimiterHighlight
      || !editorViewportEl
    ) {
      clearRenderedPairHighlight();
      return;
    }

    const viewportRect = editorViewportEl.getBoundingClientRect();
    const decorations: RenderPairDecoration[] = [];
    for (const offset of [pairedDelimiterHighlight.opening, pairedDelimiterHighlight.closing]) {
      const range = getVisibleRenderedRange(offset, offset + 1);
      if (!range) continue;

      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width <= 0 || rect.height <= 0) continue;
        decorations.push({
          offset,
          left: rect.left - viewportRect.left,
          top: rect.top - viewportRect.top + editorViewportEl.scrollTop,
          width: rect.width,
          height: rect.height
        });
      }
    }

    if (decorations.length === 0) {
      clearRenderedPairHighlight();
      return;
    }

    renderedPairDecorations = decorations;
  }

  function scheduleRenderedHighlights() {
    if (!isBrowser) return;
    if (renderedHighlightFrame !== null) return;

    renderedHighlightFrame = requestAnimationFrame(() => {
      renderedHighlightFrame = null;
      syncRenderedSelectionHighlight();
      syncRenderedPairHighlight();
      syncDocumentSearchHighlights();
      syncMultiCaretDecorations();
    });
  }

  async function openDocumentSearch() {
    multiCaretController.clear();
    closeAllDropdown();
    const selection = getCurrentEditorSelection();
    const selected = fileContent.slice(selection.start, selection.end);
    if (selected && !/[\r\n]/.test(selected)) searchQuery = selected;
    searchOffset = selection.start;
    isSearchOpen = true;
    await tick();
    searchPanel?.focus();
  }

  function closeDocumentSearch() {
    searchPanel?.closeReplacePopup(false);
    isSearchOpen = false;
    searchRevealGeneration++;
    searchDecorations = [];
    searchScrollbarTrack = null;
    searchScrollbarMarkers = [];
    sourceScrollbarCentersCache = null;
    textareaEl?.focus({ preventScroll: true });
  }

  function replaceAllDocumentSearchMatches(replacement: string) {
    if (!isSearchOpen || !searchQuery || !searchMatches.length) return;
    if (shouldShowDelimitedTableEditor && !isActiveDocumentEditEnabled) return;
    multiCaretController.clear();
    const activeIdx = searchIndex >= 0 ? searchIndex : 0;
    const result = replaceAllDocumentMatches(fileContent, searchMatches, replacement, activeIdx);
    if (result.replacedCount === 0) return;
    if (result.content === fileContent) {
      showTransientStatus(t('search.replacedAll', { count: result.replacedCount }));
      return;
    }
    searchOffset = result.targetStart;
    commitManualEditorEdit(
      result.content,
      { start: result.targetStart, end: result.targetEnd, direction: 'forward' },
      { keepRenderCaretVisible: isRenderMode && !shouldShowDelimitedTableEditor }
    );
    showTransientStatus(t('search.replacedAll', { count: result.replacedCount }));
    scheduleRenderedHighlights();
  }

  function moveDocumentSearch(direction: -1 | 1) {
    if (!searchMatches.length) return;
    const index = (searchIndex + direction + searchMatches.length) % searchMatches.length;
    searchOffset = searchMatches[index].start;
    // 한 결과만 있을 때도 사용자가 스크롤한 뒤 다시 결과로 이동할 수 있다.
    void revealDocumentSearchMatch();
  }

  function getSearchTableInputs() {
    if (shouldShowDelimitedTableEditor) {
      return delimitedSearchCells.map(cell => ({ ...cell,
        input: document.querySelector<HTMLTextAreaElement>(`.editor-area [data-table-row="${cell.row}"][data-table-column="${cell.column}"]`)
      }));
    }
    return markdownTableBlocks.flatMap(block => block.cells.flatMap((row, rowIndex) => row.map((cell, column) => ({
      offsets: cell.offsets,
      input: editorViewportEl?.querySelector<HTMLTextAreaElement>(`[data-markdown-table="${block.startLine}"] [data-table-row="${rowIndex}"][data-table-column="${column}"]`) ?? null
    }))));
  }

  let delimitedSearchCells = $derived(isSearchOpen && shouldShowDelimitedTableEditor && activeDelimitedTableDocument
    ? getDelimitedSearchCells(fileContent, activeDelimitedTableDocument.separator) : []);

  function getSearchTableRects(match: SearchMatch, cells = getSearchTableInputs()): SearchRect[] {
    return cells.flatMap(({ offsets, input }) => {
      if (!input || match.end <= offsets[0] || match.start >= offsets[offsets.length - 1]) return [];
      const start = offsets.findIndex(offset => offset >= match.start);
      let end = offsets.length - 1;
      while (end >= 0 && offsets[end] > match.end) end--;
      if (start < 0 || end <= start) return [];
      const preview = input.parentElement?.querySelector<HTMLElement>('.table-cell-preview');
      let rects: SearchRect[];
      if (preview) {
        const rich = preview.querySelector<HTMLElement>('.rich-content');
        if (rich) rects = getRichSelectionRanges(rich, start, end).flatMap(getSearchRangeRects);
        else {
          const text = preview.querySelector<HTMLElement>('span');
          if (!text?.firstChild) return [];
          const range = document.createRange();
          range.setStart(text.firstChild, start); range.setEnd(text.firstChild, end);
          rects = getSearchRangeRects(range);
        }
      } else rects = measureTextareaMatches(input, [{ start, end }])[0];
      const scroller = input.closest('.table-scroll-region');
      const clip = scroller ? getSearchClipRect(scroller) : null;
      return clip ? rects.flatMap(rect => clipSearchRect(rect, clip) ?? []) : rects;
    });
  }

  function getDocumentSearchRects(match: SearchMatch, cells = getSearchTableInputs()): SearchRect[] {
    if (shouldShowDelimitedTableEditor) return getSearchTableRects(match, cells);
    if (!textareaEl) return [];
    if (!shouldRenderHighlightLayer) {
      const index = getTextOffsetIndex(fileContent);
      return measureTextareaMatches(textareaEl, [{
        start: contentOffsetToTextareaOffset(index, match.start), end: contentOffsetToTextareaOffset(index, match.end)
      }])[0];
    }
    return [
      ...getVisibleRenderedSelectionRanges(match).flatMap(getSearchRangeRects),
      ...getSearchTableRects(match, cells)
    ].filter(rect => rect.width > 0 && rect.height > 0);
  }

  function syncDocumentSearchHighlights() {
    if (!isSearchOpen || !searchMatches.length) { searchDecorations = []; return; }
    const surface = shouldShowDelimitedTableEditor ? document.querySelector('.editor-area .table-scroll-region')
      : shouldRenderHighlightLayer ? editorViewportEl : textareaEl;
    if (!surface) return;
    const clip = getSearchClipRect(surface);
    let matches = searchMatches;
    if (!shouldShowDelimitedTableEditor && shouldRenderHighlightLayer) {
      const firstLine = startLine;
      const lastLine = endLine;
      let start = lineStartOffsets[firstLine] ?? 0;
      let end = lineStartOffsets[lastLine + 1] ?? fileContent.length;
      // 표·복합 서식은 첫 원문 줄에 전체 표시 높이를 모으므로 내부의 높이 0인 줄도 검색한다.
      if (shouldRenderHighlightLayer) {
        for (const block of [...markdownTableBlocks, ...markdownRichBlocks]) {
          if (block.startLine <= lastLine && block.endLine >= firstLine) {
            start = Math.min(start, block.start);
            end = Math.max(end, block.end);
          }
        }
      }
      const first = Math.max(0, findMatchFromOffset(matches, start) - 1);
      matches = matches.slice(first, findMatchFromOffset(matches, end));
    }
    const cells = getSearchTableInputs();
    const nativeIndex = getTextOffsetIndex(fileContent);
    const nativeRects = !shouldShowDelimitedTableEditor && !shouldRenderHighlightLayer && textareaEl
      ? measureTextareaMatches(textareaEl, matches.map(match => ({
        start: contentOffsetToTextareaOffset(nativeIndex, match.start), end: contentOffsetToTextareaOffset(nativeIndex, match.end)
      }))) : null;
    const seen = new Set<string>();
    searchDecorations = matches.flatMap((match, index) => (nativeRects?.[index] ?? getDocumentSearchRects(match, cells)).flatMap(rect => {
      const clipped = clipSearchRect(rect, clip);
      if (!clipped) return [];
      const key = `${match.start}:${clipped.left}:${clipped.top}:${clipped.width}:${clipped.height}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ ...clipped, start: match.start, active: match.start === currentSearchMatch?.start }];
    }));
  }

  async function revealDocumentSearchMatch() {
    const generation = ++searchRevealGeneration;
    await tick();
    if (generation !== searchRevealGeneration || !isSearchOpen) return;
    const match = currentSearchMatch;
    searchHiddenMatch = false;
    if (!match) { scheduleRenderedHighlights(); return; }
    setTextareaSelectionFromContent(match.start, match.end);
    updateActiveTab({ selectionStart: match.start, selectionEnd: match.end });
    updateEditorSelectionState();
    renderViewportController?.cancelCaretReveal();
    if (shouldRenderHighlightLayer && !shouldShowDelimitedTableEditor) {
      ensureRenderedCaretLineVisible(match.start);
    }
    await tick();
    if (generation !== searchRevealGeneration || !isSearchOpen) return;
    // 가상화된 Markdown 표를 먼저 표시한 다음 표 자체의 가로 스크롤도 이동한다.
    getSearchTableInputs().find(cell => match.start >= cell.offsets[0] && match.start < cell.offsets.at(-1)!)
      ?.input?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    await tick();
    if (generation !== searchRevealGeneration || !isSearchOpen) return;
    const rect = getDocumentSearchRects(match).find(rect => rect.width > 0 && rect.height > 0);
    searchHiddenMatch = !rect;
    const scroller = shouldRenderHighlightLayer ? editorViewportEl : textareaEl;
    if (rect && scroller && !shouldShowDelimitedTableEditor) {
      const bounds = scroller.getBoundingClientRect();
      if (rect.top < bounds.top + 8 || rect.top + rect.height > bounds.bottom - 8) {
        scroller.scrollTop += rect.top - bounds.top - Math.max(8, (scroller.clientHeight - rect.height) / 2);
      }
      if (!shouldRenderHighlightLayer && (rect.left < bounds.left + 12 || rect.left + rect.width > bounds.right - 12)) {
        scroller.scrollLeft += rect.left - bounds.left - 12;
      }
      updateActiveTab({ scrollTop: scroller.scrollTop, scrollLeft: scroller.scrollLeft });
    }
    scheduleRenderedHighlights();
  }

  function findDelimitedCellRowForOffset(
    cells: ReadonlyArray<{ row: number; offsets: number[] }>,
    offset: number
  ): number {
    if (!cells.length) return 0;
    let low = 0;
    let high = cells.length - 1;
    let best = 0;
    while (low <= high) {
      const mid = (low + high) >>> 1;
      const start = cells[mid].offsets[0] ?? 0;
      if (start <= offset) {
        best = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    return cells[best]?.row ?? 0;
  }

  function syncDocumentSearchScrollbarMarkers() {
    if (!isBrowser || !isSearchOpen || !searchMatches.length || !editorAreaEl) {
      searchScrollbarTrack = null;
      searchScrollbarMarkers = [];
      return;
    }
    const surface = shouldShowDelimitedTableEditor
      ? editorAreaEl.querySelector<HTMLElement>('.table-scroll-region')
      : shouldRenderHighlightLayer
        ? editorViewportEl
        : textareaEl;
    if (!surface || surface.clientHeight <= 0 || surface.scrollHeight <= surface.clientHeight + 1) {
      searchScrollbarTrack = null;
      searchScrollbarMarkers = [];
      return;
    }

    const areaBounds = editorAreaEl.getBoundingClientRect();
    const surfaceBounds = surface.getBoundingClientRect();
    const surfaceStyle = getComputedStyle(surface);
    const borderLeft = Number.parseFloat(surfaceStyle.borderLeftWidth) || 0;
    const borderRight = Number.parseFloat(surfaceStyle.borderRightWidth) || 0;
    const verticalScrollbarWidth = Math.max(
      0,
      surface.offsetWidth - surface.clientWidth - borderLeft - borderRight
    );
    const trackWidth = verticalScrollbarWidth > 0 ? verticalScrollbarWidth : 12;
    const isLeftScrollbar = surface.clientLeft > borderLeft + 1;
    const trackLeft = isLeftScrollbar
      ? surfaceBounds.left - areaBounds.left + borderLeft
      : surfaceBounds.right - areaBounds.left - borderRight - trackWidth;
    const trackTop = surfaceBounds.top - areaBounds.top + surface.clientTop;
    const trackHeight = surface.clientHeight;
    if (trackHeight <= 0) {
      searchScrollbarTrack = null;
      searchScrollbarMarkers = [];
      return;
    }

    const activeStart = currentSearchMatch?.start ?? -1;
    const totalScrollHeight = Math.max(1, surface.scrollHeight);
    let positions: Array<{ ratio: number; active: boolean }>;

    if (shouldShowDelimitedTableEditor) {
      const rowCenters = new Map<number, number>();
      for (const rowEl of surface.querySelectorAll<HTMLElement>('[data-table-row-container]')) {
        const rowIndex = Number(rowEl.dataset.tableRowContainer);
        if (!Number.isFinite(rowIndex)) continue;
        const rowRect = rowEl.getBoundingClientRect();
        rowCenters.set(
          rowIndex,
          (rowRect.top - surfaceBounds.top + surface.scrollTop + rowRect.height / 2) / totalScrollHeight
        );
      }
      const totalRows = Math.max(1, activeDelimitedTableDocument?.rows.length ?? 1);
      const cells = delimitedSearchCells;
      positions = searchMatches.map(match => {
        const rowIndex = findDelimitedCellRowForOffset(cells, match.start);
        const ratio = rowCenters.get(rowIndex) ?? (rowIndex + 0.5) / totalRows;
        return { ratio, active: match.start === activeStart };
      });
    } else if (shouldRenderHighlightLayer) {
      positions = searchMatches.map(match => {
        const lineIndex = findLineIndexForOffset(match.start);
        const tableBlock = markdownTableByLine.get(lineIndex);
        const richBlock = markdownRichByLine.get(lineIndex);
        const block = tableBlock ?? richBlock;
        let centerY: number;
        if (block) {
          const blockTop = getRenderLineTop(block.startLine) + editorTopPadding;
          const blockHeight = Math.max(measuredLineHeight, getRenderLineHeight(block.startLine));
          const span = Math.max(1, block.endLine - block.startLine + 1);
          centerY = blockTop + ((lineIndex - block.startLine + 0.5) / span) * blockHeight;
        } else {
          const lineTop = getRenderLineTop(lineIndex) + editorTopPadding;
          const lineHeight = Math.max(measuredLineHeight, getRenderLineHeight(lineIndex));
          if (lineHeight > measuredLineHeight * 1.25) {
            const lineStart = lineStartOffsets[lineIndex] ?? 0;
            const lineEnd = getLineEndOffset(fileContent, lineStart);
            const lineLen = Math.max(1, lineEnd - lineStart);
            const intraRatio = clamp((match.start - lineStart) / lineLen, 0, 1);
            centerY = lineTop + measuredLineHeight * 0.5 + intraRatio * Math.max(0, lineHeight - measuredLineHeight);
          } else {
            centerY = lineTop + lineHeight * 0.5;
          }
        }
        return { ratio: centerY / totalScrollHeight, active: match.start === activeStart };
      });
    } else if (textareaEl && fileContent.length <= 200_000 && searchMatches.length <= 2000) {
      const clientWidth = textareaEl.clientWidth;
      let cached = sourceScrollbarCentersCache;
      if (
        !cached
        || cached.content !== fileContent
        || cached.query !== searchQuery
        || cached.caseSensitive !== searchCaseSensitive
        || cached.clientWidth !== clientWidth
        || cached.fontSize !== currentFontSize
        || cached.tabSize !== tabSize
      ) {
        const nativeIndex = getTextOffsetIndex(fileContent);
        const nativeMatches = searchMatches.map(match => ({
          start: contentOffsetToTextareaOffset(nativeIndex, match.start),
          end: contentOffsetToTextareaOffset(nativeIndex, match.end)
        }));
        const measured = measureTextareaMatchCenters(textareaEl, nativeMatches);
        cached = {
          content: fileContent,
          query: searchQuery,
          caseSensitive: searchCaseSensitive,
          clientWidth,
          fontSize: currentFontSize,
          tabSize,
          centers: measured.centers,
          scrollHeight: measured.scrollHeight
        };
        sourceScrollbarCentersCache = cached;
      }
      const denom = Math.max(1, cached.scrollHeight, totalScrollHeight);
      positions = searchMatches.map((match, index) => ({
        ratio: (cached.centers[index] ?? 0) / denom,
        active: match.start === activeStart
      }));
    } else {
      const totalLines = Math.max(1, lineStartOffsets.length);
      positions = searchMatches.map(match => {
        const lineIndex = findLineIndexForOffset(match.start);
        return { ratio: (lineIndex + 0.5) / totalLines, active: match.start === activeStart };
      });
    }

    searchScrollbarTrack = { left: trackLeft, top: trackTop, width: trackWidth, height: trackHeight };
    searchScrollbarMarkers = buildSearchScrollbarMarkers(positions, trackHeight, 3);
  }

  $effect(() => {
    // 본문 입력 때 검색 결과를 다시 계산하되 사용자의 새 캐럿 위치를 빼앗지 않는다.
    void [searchQuery, searchCaseSensitive, searchOffset, activeTabId, isSearchOpen, isRenderMode];
    untrack(() => { void revealDocumentSearchMatch(); });
  });

  $effect(() => {
    void activeTabId;
    untrack(() => { searchPanel?.closeReplacePopup(false); });
  });

  $effect(() => {
    if (!isSearchOpen) return;
    const repaint = () => scheduleRenderedHighlights();
    window.addEventListener('scroll', repaint, true);
    return () => window.removeEventListener('scroll', repaint, true);
  });

  $effect(() => {
    if (!isBrowser || !isSearchOpen) {
      searchScrollbarTrack = null;
      searchScrollbarMarkers = [];
      return;
    }
    void [
      searchMatches,
      currentSearchMatch,
      fileContent,
      activeTabId,
      isRenderMode,
      shouldRenderHighlightLayer,
      shouldShowDelimitedTableEditor,
      renderEditorScrollHeight,
      editorViewportWidth,
      liveEditorViewportWidth,
      clientHeight,
      currentFontSize,
      tabSize,
      locale
    ];
    let frame = requestAnimationFrame(() => {
      frame = 0;
      syncDocumentSearchScrollbarMarkers();
    });
    const observer = editorAreaEl
      ? new ResizeObserver(() => {
          if (frame) cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => {
            frame = 0;
            syncDocumentSearchScrollbarMarkers();
          });
        })
      : null;
    if (observer && editorAreaEl) observer.observe(editorAreaEl);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  });

  let fencedCodeByDelimiterLine = $derived.by(() => {
    const lines = new Map<number, FencedCodeBlockRange>();
    for (const block of fencedCodeBlocks) {
      lines.set(block.openingLineIndex, block);
      if (block.closingLineIndex !== undefined) lines.set(block.closingLineIndex, block);
    }
    return lines;
  });

  function getFencedCodeBoundary(line: number): number | undefined {
    const block = fencedCodeByDelimiterLine.get(line);
    return line === block?.openingLineIndex ? block.openingLineStart : block?.closingLineEnd;
  }

  function getMarkdownHeadingMarkerRange(offset: number): { start: number; end: number } | null {
    if (activeDocumentFormat.id !== 'markdown' || !markdownRenderSettings.hideHeadingMarkers) return null;

    const lineIndex = findLineIndexForOffset(offset);
    const lineStart = lineStartOffsets[lineIndex] ?? 0;
    const lineEnd = getLineEndOffset(fileContent, lineStart);
    if (isLineInsideFencedCodeBlock(lineStart)) return null;

    const line = fileContent.slice(lineStart, lineEnd);
    const match = line.match(/^([ \t]{0,3})(#{1,6})([ \t]+)/u);
    if (!match) return null;
    const start = lineStart + (match[1]?.length ?? 0);
    const end = start + (match[2]?.length ?? 0) + (match[3]?.length ?? 0);
    return offset >= start && offset <= end ? { start, end } : null;
  }

  const markdownDisclosureStates = new WeakMap<MarkdownRichBlock, boolean[]>();

  function getRenderEditModel(offset: number) {
    if (!shouldRenderHighlightLayer || !isActiveDocumentRenderEnabled || activeDocumentFormat.id !== 'markdown') return null;
    const lineIndex = findLineIndexForOffset(offset);
    const rich = markdownRichByLine.get(lineIndex);
    if (rich) {
      try { return { start: rich.start, end: rich.end, rich,
        index: withDisclosureState(getMarkdownEditIndex(rich, !markdownRenderSettings.hideHeadingMarkers), markdownDisclosureStates.get(rich)) }; }
      catch { return null; } // 원문 대체 표시와 같은 경계를 사용한다.
    }
    if (fencedCodeBlocks.some(block => offset >= block.openingLineStart
      && offset <= (block.closingLineEnd ?? fileContent.length)) || markdownTableByLine.has(lineIndex)) return null;
    const start = lineStartOffsets[lineIndex] ?? 0;
    const end = getLineEndOffset(fileContent, offset);
    return { start, end, rich: null,
      index: getInlineEditIndex(fileContent.slice(start, end), markdownRenderSettings.hideHeadingMarkers) };
  }

  function getAdjacentListChunkModel(block: MarkdownRichBlock | null, direction: -1 | 1) {
    if (!block?.listChunk) return null;
    const line = direction < 0 ? block.startLine - 1 : block.endLine + 1;
    const adjacent = markdownRichByLine.get(line);
    return adjacent?.listChunk?.listStart === block.listChunk.listStart ? getRenderEditModel(adjacent.start) : null;
  }

  function getRenderedDeletion(model: NonNullable<ReturnType<typeof getRenderEditModel>>, offset: number, direction: -1 | 1) {
    if (model.rich?.listChunk && !model.index.deletion(offset - model.start, direction)) {
      const next = getAdjacentListChunkModel(model.rich, direction);
      const boundary = next?.index.deletion(direction < 0 ? next.end - next.start : 0, direction);
      if (next && boundary) return { start: next.start + boundary.start, end: next.start + boundary.end };
    }
    return renderedDeletion(fileContent, model, offset, direction);
  }

  function getSafeRenderedCaretOffset(offset: number, direction: -1 | 0 | 1): number {
    const lineIndex = findLineIndexForOffset(offset);
    const table = markdownTableByLine.get(lineIndex);
    if (table) return getMarkdownTableCaretIndex(table).boundary(offset, direction);
    const model = getRenderEditModel(offset);
    if (model?.rich) return model.start + model.index.boundary(offset - model.start, direction);
    if (markdownHeadingReplacementCaret === offset) return offset;

    const headingMarker = getMarkdownHeadingMarkerRange(offset);
    if (headingMarker && offset > headingMarker.start && offset < headingMarker.end) {
      return direction < 0 ? headingMarker.start : headingMarker.end;
    }

    if (headingMarker) return offset;

    const fence = fencedCodeByDelimiterLine.get(lineIndex);
    if (fence) {
      const boundary = getFencedCodeBoundary(lineIndex)!;
      if (offset === boundary) return offset;
      if (lineIndex === fence.openingLineIndex) {
        if (direction <= 0) return boundary;
        return fence.contentStart === fence.closingLineStart ? fence.closingLineEnd! : fence.contentStart;
      }
      return direction < 0 && fence.closingBoundaryStart !== undefined
        ? fence.contentStart === fence.closingLineStart ? fence.openingLineStart : fence.closingBoundaryStart
        : boundary;
    }

    const listLayout = getRenderListLineLayout(lineIndex);
    if (listLayout) {
      const bodyStart = getRenderListBodyStart(lineIndex, listLayout);
      if (offset < bodyStart) return bodyStart;
    }

    return model ? model.start + model.index.boundary(offset - model.start, direction) : offset;
  }

  function getFenceInteriorDirection(offset: number): -1 | 1 | undefined {
    const line = findLineIndexForOffset(offset);
    if (markdownRichByLine.has(line)) {
      const model = getRenderEditModel(offset);
      return model?.index.mapped.fencedCodeBoundaries?.get(offset - model.start);
    }
    const fence = fencedCodeByDelimiterLine.get(line);
    if (fence) return line === fence.openingLineIndex ? 1 : -1;
  }

  function findEditableCaretPastFence(offset: number, direction: -1 | 1): number | null {
    let position = offset;
    while (getFenceInteriorDirection(position) !== undefined) {
      const line = findLineIndexForOffset(position);
      const rich = markdownRichByLine.get(line);
      let next: number;
      if (rich) {
        const adjacent = getRenderEditModel(position)?.index.adjacent(position - rich.start, direction);
        next = adjacent != null ? rich.start + adjacent
          : adjacentTextOffset(fileContent, direction < 0 ? rich.start : rich.end, direction);
      } else {
        const start = lineStartOffsets[line + direction];
        if (start === undefined) return null;
        next = direction < 0 ? getLineEndOffset(fileContent, start) : start;
      }
      if ((next - position) * direction <= 0) return null;
      const safe = getSafeRenderedCaretOffset(next, direction);
      position = (safe - position) * direction > 0 ? safe : next;
    }
    return position;
  }

  function getEditableRenderedCaretOffset(offset: number, direction: -1 | 0 | 1): number | null {
    const safe = getSafeRenderedCaretOffset(offset, direction);
    const inside = getFenceInteriorDirection(safe);
    if (inside === undefined) return safe;
    const preferred = direction || inside;
    return findEditableCaretPastFence(safe, preferred)
      ?? findEditableCaretPastFence(safe, preferred === 1 ? -1 : 1);
  }

  function shouldBlockPartialFencedCodeSelectionEdit(start: number, end: number): boolean {
    if (start === end) return false;

    return fencedCodeBlocks.some((block) => {
      if (
        block.closingBoundaryStart === undefined
        || block.closingLineEnd === undefined
        || block.afterBlockStart === undefined
      ) return false;

      const touchesOpeningBoundary = start < block.contentStart && end > block.openingLineStart;
      const touchesClosingBoundary = start < block.closingLineEnd && end > block.closingBoundaryStart;
      const coversWholeBlock = start <= block.openingLineStart && end >= block.closingLineEnd;
      return (touchesOpeningBoundary || touchesClosingBoundary) && !coversWholeBlock;
    });
  }

  function syncCursorState(revealCaret: boolean) {
    if (!textareaEl) return;
    if (!revealCaret) renderViewportController?.cancelCaretReveal();
    const isCollapsed = textareaEl.selectionStart === textareaEl.selectionEnd;
    let selection = getTextareaSelectionInContent();
    let pos = selectionCaret(selection).head;
    const previousCaretOffset = caretOffset;
    if (isRenderMode && isActiveDocumentRenderEnabled && isCollapsed && !isComposingEditorText) {
      const safePosition = getEditableRenderedCaretOffset(pos, pendingRenderCaretMovementDirection) ?? pos;
      if (safePosition !== pos) {
        setTextareaSelectionFromContent(safePosition, safePosition);
        pos = safePosition;
        selection = { start: safePosition, end: safePosition };
      }
    }
    pendingRenderCaretMovementDirection = 0;
    updateEditorSelectionState();
    const lineIndex = findLineIndexForOffset(pos);
    updateActiveTab({
      selectionStart: selection.start,
      selectionEnd: selection.end,
      selectionDirection: selection.direction,
      caretOffset: pos,
      cursorLine: lineIndex + 1,
      cursorCol: pos - (lineStartOffsets[lineIndex] ?? 0) + 1
    });
    updateEditorCaretColor(pos);
    syncSteadyEditorCaretPosition(revealCaret);
    if (pos !== previousCaretOffset && (multiCaret || isRenderMode && isCollapsed && steadyEditorCaretVisible)) {
      restartSteadyEditorCaretBlink();
    }
    setLastEditorSnapshot(getCurrentEditorSnapshot());
    scheduleRenderedHighlights();
  }

  function updateCursorPosition() {
    syncCursorState(true);
  }

  function updateEditorStateForSnapshot(
    snapshot: EditorSnapshot,
    suppliedChange?: TextChange | null,
    suppliedOffsetIndex?: TextOffsetIndex
  ) {
    const previousContent = fileContent;
    multiCaret = cloneMultiCaret(snapshot.multiCaret) ?? null;
    const contentChange = suppliedChange === undefined
      ? getTextChange(previousContent, snapshot.content)
      : suppliedChange;
    latestContentChange = contentChange;
    textOffsetIndex = suppliedOffsetIndex
      ?? (contentChange ? createTextOffsetIndex(snapshot.content) : getTextOffsetIndex(snapshot.content));
    characterCountCache.applyChange(activeTabId, previousContent, snapshot.content, contentChange);
    if (snapshot.content.length > 0) isNewDocumentFormatPickerOpen = false;
    const nextFileName = filePath
      ? fileName
      : getUnsavedDocumentTitle(snapshot.content, selectedDocumentFormatId);
    const nextIsDirty = getActiveUndoHistory().isDirty();
    updateActiveTab({
      fileName: nextFileName,
      fileContent: snapshot.content,
      isDirty: nextIsDirty,
      selectionStart: snapshot.selection.start,
      selectionEnd: snapshot.selection.end,
      selectionDirection: snapshot.selection.direction
    });
    errorMsg = null;
    reconcileInlineColorPickerState();
    setLastEditorSnapshot(snapshot);
  }

  function applyEditorSnapshot(
    snapshot: EditorSnapshot,
    selectionAlreadyApplied = false,
    change?: TextChange | null,
    offsetIndex?: TextOffsetIndex
  ) {
    const editedTabId = activeTabId;
    const activationGeneration = editorActivationGeneration;
    updateEditorStateForSnapshot(snapshot, change, offsetIndex);

    if (selectionAlreadyApplied) {
      updateCursorPosition();
      return;
    }

    // 수동 편집 직후의 다음 키 입력도 새 원문과 캐럿을 사용한다.
    // 다음 프레임까지 선택 복원을 미루면 빠른 입력이 문서 끝에 적용될 수 있다.
    if (textareaEl) {
      textareaEl.value = getTextOffsetIndex(snapshot.content).textareaValue;
      setTextareaSelectionFromContent(snapshot.selection.start, snapshot.selection.end, snapshot.content, snapshot.selection.direction);
      const primary = snapshot.multiCaret?.ranges[snapshot.multiCaret.primary];
      if (primary) textareaEl.setSelectionRange(textareaEl.selectionStart, textareaEl.selectionEnd,
        primary.head < primary.anchor ? 'backward' : 'forward');
      textareaEl.focus({ preventScroll: true });
    }
    void tick().then(() => {
      if (
        !textareaEl
        || activeTabId !== editedTabId
        || editorActivationGeneration !== activationGeneration
      ) return;
      updateCursorPosition();
    });
  }

  function commitEditorEdit(
    before: EditorSnapshot,
    after: EditorSnapshot,
    options: {
      mergeKey?: string | null;
      selectionAlreadyApplied?: boolean;
      keepRenderCaretVisible?: boolean;
      syncRenderCaretAfterUpdate?: boolean;
      change?: TextChange | null;
      offsetIndex?: TextOffsetIndex;
    } = {}
  ) {
    const editedTabId = activeTabId;
    const activationGeneration = editorActivationGeneration;
    const change = options.change === undefined
      ? getTextChange(before.content, after.content)
      : options.change;
    const offsetIndex = options.offsetIndex
      ?? (change ? createTextOffsetIndex(after.content) : getTextOffsetIndex(after.content));
    const history = getActiveUndoHistory();
    history.record(before, after, { mergeKey: options.mergeKey ?? null, change });
    enforceUndoWindowBudget();

    if (
      options.syncRenderCaretAfterUpdate
      && options.selectionAlreadyApplied
      && isRenderMode
      && isActiveDocumentRenderEnabled
    ) {
      updateEditorStateForSnapshot(after, change, offsetIndex);
      void tick().then(() => {
        if (
          activeTabId !== editedTabId
          || editorActivationGeneration !== activationGeneration
        ) return;
        updateCursorPosition();
        if (isRenderMode) {
          renderViewportController?.requestCaretReveal(false);
        } else {
          hideSteadyEditorCaret();
        }
      });
      return;
    }
    applyEditorSnapshot(after, options.selectionAlreadyApplied ?? false, change, offsetIndex);
    if (options.keepRenderCaretVisible) {
      keepEditorCaretVisibleDuringEdit();
    } else {
      syncEditorCaretVisibilityForCurrentMode();
    }
  }

  function commitManualEditorEdit(
    nextContent: string,
    nextSelection: EditorSelection,
    options: { mergeKey?: string | null; keepRenderCaretVisible?: boolean } = {}
  ) {
    if (!options.mergeKey) {
      closeActiveUndoGroup();
    }
    const before = getCurrentEditorSnapshot();
    const after = { content: nextContent, selection: nextSelection };
    commitEditorEdit(before, after, options);
  }

  function commitRenderEditorEdit(nextContent: string, nextSelection: EditorSelection) {
    commitManualEditorEdit(nextContent, nextSelection, { keepRenderCaretVisible: true });
  }

  function duplicateEditorSelectionOrLine(): boolean {
    if (!textareaEl || document.activeElement !== textareaEl) return false;

    const selection = getTextareaSelectionInContent();
    const edit = getEditorDuplicationEdit(
      fileContent,
      selection,
      getPreferredNewline(fileContent, selection.start)
    );
    commitManualEditorEdit(edit.content, edit.selection, {
      keepRenderCaretVisible: isRenderMode
    });
    return true;
  }

  function applyEditorTextFormattingShortcut(event: KeyboardEvent): boolean {
    if (!textareaEl || document.activeElement !== textareaEl) return false;
    if (multiCaret || isComposingEditorText || event.isComposing) return false;

    const command = getTextFormattingCommandFromEvent(event);
    if (!command) return false;
    if (!isFormattingCommandSupportedForFormat(
      command,
      activeDocumentFormat.id,
      activeDocumentFormat.commentSyntax
    )) {
      return false;
    }

    const selection = getTextareaSelectionInContent();
    if (
      isRenderMode
      && isActiveDocumentRenderEnabled
      && shouldBlockPartialFencedCodeSelectionEdit(selection.start, selection.end)
    ) {
      return true;
    }

    const edit = applyTextFormattingEdit(fileContent, selection, command, {
      formatId: activeDocumentFormat.id,
      commentSyntax: activeDocumentFormat.commentSyntax,
      isLineFencedCode: isLineInsideFencedCodeBlock,
      tabSize
    });
    if (edit) {
      markdownHeadingReplacementCaret = null;
      const inMarkdownRender = isRenderMode && isActiveDocumentRenderEnabled && activeDocumentFormat.id === 'markdown';
      if (inMarkdownRender && command === 'link' && edit.selection.start < edit.selection.end) {
        markdownSyntaxEditRange = {
          tabId: activeTabId,
          start: edit.selection.start,
          end: edit.selection.end,
          mode: 'link-url'
        };
      } else if (
        inMarkdownRender
        && command === 'bold'
        && edit.selection.start === edit.selection.end
        && edit.content.slice(edit.selection.start - 2, edit.selection.start + 2) === '****'
      ) {
        markdownSyntaxEditRange = {
          tabId: activeTabId,
          start: edit.selection.start,
          end: edit.selection.end,
          mode: 'empty-marker'
        };
      } else {
        markdownSyntaxEditRange = null;
      }
      commitManualEditorEdit(edit.content, edit.selection, {
        keepRenderCaretVisible: isRenderMode
      });
    }
    return true;
  }

  function commitDelimitedTableEdit(
    nextDocument: DelimitedTableDocument,
    options: { mergeKey?: string | null } = {}
  ) {
    const nextContent = serializeDelimitedTable(nextDocument);
    if (nextContent === fileContent) return;
    if (!options.mergeKey) closeActiveUndoGroup();

    const before = getCurrentEditorSnapshot();
    const selectionOffset = Math.min(before.selection.start, nextContent.length);
    commitEditorEdit(before, {
      content: nextContent,
      selection: { start: selectionOffset, end: selectionOffset }
    }, {
      mergeKey: options.mergeKey ?? null,
      selectionAlreadyApplied: true
    });
  }

  function updateMarkdownTableSelection(block: MarkdownTableBlock, selection: TableCellSelection) {
    multiCaretController.reset();
    multiCaret = null;
    const { start, end, direction } = getMarkdownTableSourceSelection(block, selection);
    if (!textareaEl) return;
    setTextareaSelectionFromContent(start, end, fileContent, direction);
    updateActiveTab({ selectionStart: start, selectionEnd: end, selectionDirection: direction });
    setLastEditorSnapshot({ content: fileContent, selection: { start, end, direction } });
    hideSteadyEditorCaret();
    clearRenderedSelectionHighlight();
  }

  function getMarkdownTableSourceSelection(block: MarkdownTableBlock, selection: TableCellSelection): EditorSelection {
    const row = block.cells[selection.row];
    const cell = row?.[selection.column];
    const fallback = row?.at(-1)?.end ?? block.start;
    return {
      start: cell?.offsets[Math.min(selection.start, cell.offsets.length - 1)] ?? fallback,
      end: cell?.offsets[Math.min(selection.end, cell.offsets.length - 1)] ?? fallback,
      direction: selection.direction
    };
  }

  function getMarkdownTableRoot(block: MarkdownTableBlock) {
    return editorViewportEl?.querySelector<HTMLElement>(`[data-markdown-table="${block.startLine}"]`);
  }

  function getMarkdownCellPreviewSource(start: number, end: number) {
    return fileContent.slice(start, end).replace(/\\\|/gu, '|');
  }

  function getMarkdownTableInput(block: MarkdownTableBlock, row: number, column: number) {
    return getMarkdownTableRoot(block)?.querySelector<HTMLTextAreaElement>(`[data-table-row="${row}"][data-table-column="${column}"]`);
  }

  function focusMarkdownTableCell(block: MarkdownTableBlock, offset: number) {
    const selection = getTextareaSelectionInContent();
    if (document.activeElement !== textareaEl || selection.start !== offset || selection.end !== offset) return;
    const position = getMarkdownTableCaretIndex(block).cellAt(offset);
    if (!position) return;
    const cell = getMarkdownTableInput(block, position.row, position.column);
    if (!cell) return;
    cell.setSelectionRange(position.offset, position.offset);
    cell.focus({ preventScroll: true });
    revealKeyboardSelectionHead(offset);
  }

  function commitMarkdownTableEdit(
    block: MarkdownTableBlock,
    nextDocument: TableDocument,
    options: TableDocumentChangeOptions = {}
  ) {
    if (!isActiveDocumentEditEnabled) return;
    const nextContent = replaceMarkdownTable(fileContent, block, nextDocument, options.cell);
    if (nextContent === fileContent) return;
    if (!options.mergeKey) closeActiveUndoGroup();
    const before = getCurrentEditorSnapshot();
    const offsetIndex = createTextOffsetIndex(nextContent);
    const nextBlock = parseMarkdownTables(nextContent, offsetIndex.lineStartOffsets, MAX_INTERACTIVE_TABLE_CELLS)
      .find((candidate) => candidate.start === block.start);
    const cell = options.cell && nextBlock?.cells[options.cell.row]?.[options.cell.column];
    const start = cell && options.cell
      ? cell.offsets[Math.min(options.cell.start, cell.offsets.length - 1)] : block.start;
    const end = cell && options.cell
      ? cell.offsets[Math.min(options.cell.end, cell.offsets.length - 1)] : start;
    const direction = options.cell?.direction;
    commitEditorEdit(before, { content: nextContent, selection: { start, end, direction } }, {
      mergeKey: options.mergeKey === 'composition' ? 'composition' : options.mergeKey ? `markdown:${block.start}:${options.mergeKey}` : null,
      selectionAlreadyApplied: true,
      syncRenderCaretAfterUpdate: true,
      offsetIndex
    });
    if (textareaEl) textareaEl.value = offsetIndex.textareaValue;
    setTextareaSelectionFromContent(start, end, nextContent, direction);
  }

  function leaveMarkdownTable(block: MarkdownTableBlock, direction: -1 | 1) {
    let offset = direction < 0
      ? (block.startLine > 0 ? getLineEndOffset(fileContent, lineStartOffsets[block.startLine - 1]) : 0)
      : (lineStartOffsets[block.endLine + 1] ?? fileContent.length);
    if (direction < 0 && block.start === 0) {
      commitManualEditorEdit(block.lineEnding + fileContent, { start: 0, end: 0 });
    } else if (direction > 0 && block.end === fileContent.length) {
      offset = fileContent.length + block.lineEnding.length;
      commitManualEditorEdit(fileContent + block.lineEnding, { start: offset, end: offset });
    } else if (textareaEl) {
      closeActiveUndoGroup();
      setTextareaSelectionFromContent(offset, offset);
      textareaEl.focus({ preventScroll: true });
      updateCursorPosition();
    }
  }

  function getNativeInputMergeKey(inputType: string, before: EditorSnapshot, isComposing: boolean): string | null {
    return getEditorInputMergeKey(inputType, before.selection.start !== before.selection.end, isComposing);
  }

  function getFenceInsertionSite(offset: number) {
    const editable = getEditableRenderedCaretOffset(offset, pendingRenderCaretMovementDirection);
    if (editable !== null) return { offset: editable, prefix: '', suffix: '' };
    const fence = fencedCodeByDelimiterLine.get(findLineIndexForOffset(offset));
    if (!fence) return null;
    const newline = getPreferredNewline(fileContent, fence.contentStart);
    if (fence.contentStart === fence.closingLineStart) return { offset: fence.contentStart, prefix: '', suffix: newline };
    if (fence.openingLineEnd === fileContent.length) return { offset: fileContent.length, prefix: newline, suffix: '' };
    return null;
  }

  function insertAtFence(content: string, selection: EditorSelection,
    site: ReturnType<typeof getFenceInsertionSite>, text: string): EditorSnapshot {
    if (!site || !text) return { content, selection };
    const { offset, prefix, suffix } = site;
    const head = offset + prefix.length + text.length;
    return {
      content: content.slice(0, offset) + prefix + text + suffix + content.slice(offset),
      selection: { start: head, end: head }
    };
  }

  function getFencedInsertionEdit(content: string, selection: EditorSelection, text: string): EditorSnapshot | null {
    if (selection.start !== selection.end || !text || getFenceInteriorDirection(selection.start) === undefined) return null;
    return insertAtFence(content, selection, getFenceInsertionSite(selection.start), text);
  }

  function getSelectionBoundaryModel(offset: number) {
    if (markdownRichByLine.has(findLineIndexForOffset(offset))) return getRenderEditModel(offset);
    const start = getLineStartOffset(fileContent, offset);
    const end = getLineEndOffset(fileContent, offset);
    const line = fileContent.slice(start, end);
    if (!line.includes('`')) return null;
    if (activeDocumentFormat.id !== 'plain') return getRenderEditModel(offset);
    if (isLineInsideFencedCodeBlock(start)) return null;
    return { start, end, index: getInlineEditIndex(line, false, false) };
  }

  function getRenderSelectionEdit(content: string, selection: EditorSelection, text: string, selected = true): EditorSnapshot {
    if (isRenderMode && isActiveDocumentRenderEnabled) {
      const fenced = getFencedInsertionEdit(content, selection, text);
      if (fenced) return fenced;
      if (selected && !text && selection.start < selection.end
        && (activeDocumentFormat.id === 'markdown' || activeDocumentFormat.id === 'plain')) {
        return deleteRenderedSelection(content, selection, markdownPresentation.regions,
          !markdownRenderSettings.hideHeadingMarkers, getSelectionBoundaryModel);
      }
      if (activeDocumentFormat.id === 'markdown') {
        return replaceMarkdownSelection(content, selection, text, markdownPresentation.regions, !markdownRenderSettings.hideHeadingMarkers);
      }
    }
    return { content: content.slice(0, selection.start) + text + content.slice(selection.end),
      selection: { start: selection.start + text.length, end: selection.start + text.length } };
  }

  function applyRenderOrderedListSync(
    beforeContent: string,
    after: EditorSnapshot,
    inputType?: string
  ): EditorSnapshot | null {
    if (!isRenderMode || !isActiveDocumentRenderEnabled || multiCaret) return null;
    const change = getTextChange(beforeContent, after.content);
    if (!change) return null;

    const afterDelta = change.afterText.length - change.beforeText.length;
    const afterChangeEnd = change.rangeStart + change.afterText.length;
    const isAfterLineFenced = (afterLineStart: number) => {
      const beforeOffset = afterLineStart <= change.rangeStart
        ? afterLineStart
        : afterLineStart >= afterChangeEnd
          ? afterLineStart - afterDelta
          : change.rangeStart;
      return isLineInsideFencedCodeBlock(beforeOffset);
    };

    return syncOrderedListsAfterEdit(beforeContent, after.content, after.selection, {
      change,
      inputType,
      tabSize,
      isLineFencedCode: isAfterLineFenced,
      isBeforeLineFencedCode: isLineInsideFencedCodeBlock
    });
  }

  // 변경 감지
  function handleInput(event: Event) {
    const target = event.target as HTMLTextAreaElement;
    const pendingInput = pendingNativeInput;
    pendingNativeInput = null;

    const before = pendingInput?.before ?? lastEditorSnapshot;
    let inputResult = getSnapshotFromTextareaInput(
      before,
      getTextOffsetIndex(before.content),
      target.value,
      target.selectionStart,
      target.selectionEnd,
      target.selectionDirection
    );
    inputResult.snapshot = multiCaretController.compositionSnapshot(inputResult.snapshot);
    let listSynced = false;
    if (!isComposingEditorText && !pendingInput?.isComposing && isRenderMode && isActiveDocumentRenderEnabled) {
      const change = inputResult.change;
      const activeSyntaxRange = markdownSyntaxEditRange && markdownSyntaxEditRange.tabId === activeTabId
        ? markdownSyntaxEditRange
        : null;
      const isEditingSyntaxRange = Boolean(
        activeSyntaxRange
        && before.selection.start >= activeSyntaxRange.start
        && before.selection.end <= activeSyntaxRange.end
      );
      if (activeSyntaxRange) {
        if (
          activeSyntaxRange.mode === 'link-url'
          && isEditingSyntaxRange
          && change
          && !change.afterText.includes('\n')
          && !change.afterText.includes('\r')
        ) {
          const nextEnd = activeSyntaxRange.end + (change.afterText.length - change.beforeText.length);
          const nextSel = inputResult.snapshot.selection;
          markdownSyntaxEditRange = nextSel.start >= activeSyntaxRange.start && nextSel.end <= nextEnd
            ? { ...activeSyntaxRange, end: nextEnd }
            : null;
        } else {
          markdownSyntaxEditRange = null;
        }
      }
      const deletingSelection = !isEditingSyntaxRange && before.selection.start < before.selection.end
        && pendingInput?.inputType.startsWith('delete') && change && !change.afterText;
      let safe = deletingSelection ? getRenderSelectionEdit(before.content, before.selection, '')
        : (change && !change.beforeText ? getFencedInsertionEdit(before.content, before.selection, change.afterText) : null)
        ?? (!isEditingSyntaxRange && activeDocumentFormat.id === 'markdown' ? repairMarkdownInput(before, inputResult.snapshot, change,
          markdownPresentation.regions, !markdownRenderSettings.hideHeadingMarkers) : inputResult.snapshot);
      if (pendingInput && pendingInput.inputType !== 'insertFromPaste') {
        const synced = applyRenderOrderedListSync(before.content, safe, pendingInput.inputType);
        if (synced) {
          safe = synced;
          listSynced = true;
        }
      }
      if (safe.content !== inputResult.snapshot.content) {
        const offsetIndex = createTextOffsetIndex(safe.content);
        target.value = offsetIndex.textareaValue;
        setTextareaSelectionFromContent(safe.selection.start, safe.selection.end, safe.content, safe.selection.direction);
        inputResult = { ...inputResult, snapshot: safe, offsetIndex, change: getTextChange(before.content, safe.content) };
      }
    }
    const inputType = pendingInput?.inputType ?? 'input';
    const mergeKey = listSynced
      ? null
      : getNativeInputMergeKey(inputType, before, pendingInput?.isComposing ?? isComposingEditorText);

    commitEditorEdit(before, inputResult.snapshot, {
      mergeKey,
      selectionAlreadyApplied: true,
      syncRenderCaretAfterUpdate: true,
      change: inputResult.change,
      offsetIndex: inputResult.offsetIndex
    });
  }

  function syncInputWidthBeforeEditing() {
    if (!isRenderMode) return;
    const needsScrollSync = shouldRenderHighlightLayer && !!editorViewportEl && (
      editorViewportEl.scrollTop !== scrollTop || editorViewportEl.scrollLeft !== scrollLeft
    );
    const needsWidthSync = renderViewportController?.hasPendingViewportWidth() ?? false;
    if (!needsScrollSync && !needsWidthSync) return;
    // scroll 이벤트가 아직 전달되지 않았어도 현재 화면과 가상화 범위를 먼저 맞춘다.
    // 이전 화면의 줄을 클릭하거나 빠른 연속 키 입력을 누락하지 않도록 한다.
    flushSync(() => {
      if (needsScrollSync && editorViewportEl) {
        updateActiveTab({ scrollTop: editorViewportEl.scrollTop, scrollLeft: editorViewportEl.scrollLeft });
      }
      if (needsWidthSync) {
        renderViewportController?.flushPendingViewportWidth();
      }
    });
  }

  function handleEditorBeforeInput(event: InputEvent) {
    if (!event.isComposing && !isComposingEditorText) {
      syncInputWidthBeforeEditing();
    }
    if (event.inputType === 'historyUndo') {
      event.preventDefault();
      performUndo();
      return;
    }

    if (event.inputType === 'historyRedo') {
      event.preventDefault();
      performRedo();
      return;
    }
    if (multiCaretController.beforeInput(event)) { pendingNativeInput = null; return; }

    if (isRenderMode && isActiveDocumentRenderEnabled && textareaEl) {
      const { start, end } = getTextareaSelectionInContent();
      if (shouldBlockPartialFencedCodeSelectionEdit(start, end)) {
        event.preventDefault();
        pendingNativeInput = null;
        return;
      }
    }

    pendingNativeInput = {
      before: getCurrentEditorSnapshot(),
      inputType: event.inputType,
      isComposing: event.isComposing || isComposingEditorText
    };
  }

  function handleEditorCompositionStart() {
    syncInputWidthBeforeEditing();
    closeActiveUndoGroup();
    const { start, end } = getTextareaSelectionInContent();
    const atFence = isRenderMode && isActiveDocumentRenderEnabled
      && start === end && getFenceInteriorDirection(start) !== undefined;
    const site = atFence ? getFenceInsertionSite(start) : null;
    const needsFenceRepair = atFence && (!site || !!site.prefix || !!site.suffix);
    if (site && !needsFenceRepair) {
      setTextareaSelectionFromContent(site.offset, site.offset);
    }
    multiCaretController.startComposition();
    isComposingEditorText = true;
    pendingNativeInput = null;
    const before = getCurrentEditorSnapshot();
    renderCompositionRepair = null;
    if (needsFenceRepair) {
      renderCompositionRepair = { tabId: activeTabId, repair(after) {
        const length = after.content.length - before.content.length;
        const text = length > 0 ? after.content.slice(start, start + length) : '';
        return insertAtFence(before.content, before.selection, site, text);
      } };
    } else if (isRenderMode && isActiveDocumentRenderEnabled && activeDocumentFormat.id === 'markdown'
      && before.selection.start !== before.selection.end) {
      const regions = markdownPresentation.regions;
      const showHeadingMarkers = !markdownRenderSettings.hideHeadingMarkers;
      renderCompositionRepair = { tabId: activeTabId, repair: after =>
        repairMarkdownInput(before, after, getTextChange(before.content, after.content), regions, showHeadingMarkers) };
    }
  }

  function handleEditorCompositionEnd() {
    isComposingEditorText = false;
    if (multiCaretController.finishComposition()) {
      renderCompositionRepair = null;
      closeActiveUndoGroup();
      return;
    }
    const composition = renderCompositionRepair;
    renderCompositionRepair = null;
    if (composition && composition.tabId === activeTabId) {
      const after = getCurrentEditorSnapshot();
      const safe = composition.repair(after);
      if (safe.content !== after.content) commitEditorEdit(after, safe, { mergeKey: 'composition' });
    }
    closeActiveUndoGroup();
  }

  function handleEditorFocus() {
    isEditorFocused = true;
    if (isRenderMode && pendingRenderCaretPointerDown && !pendingRenderCaretPointerDown.moved) return;
    // 창 이동 뒤 포커스만 복원된 경우에는 사용자가 보고 있던 스크롤을 유지한다.
    syncCursorState(false);
  }

  function handleEditorBlur() {
    isEditorFocused = false;
    renderViewportController?.cancelCaretReveal();
    markdownHeadingReplacementCaret = null;
    markdownSyntaxEditRange = null;
    closeActiveUndoGroup();
    updateEditorSelectionState();
    hideSteadyEditorCaret();
    scheduleRenderedHighlights();
  }

  function getRichRoot(offset: number): HTMLElement | null {
    const block = markdownRichByLine.get(findLineIndexForOffset(offset));
    if (!block || !editorViewportEl) return null;
    const root = editorViewportEl.querySelector<HTMLElement>(`[data-markdown-rich="${block.startLine}"]`);
    // 입력 직후에는 이전 DOM의 위치 정보를 새 원문에 사용하지 않는다.
    return root?.dataset.richSource === block.source ? root : null;
  }

  function handleRichPointerDown(event: PointerEvent) {
    const target = event.target as Element;
    if (target.closest('button') || ((event.ctrlKey || event.metaKey) && target.closest('a, summary'))) return;
    handleEditorPointerDown(event);
  }

  function handleRichDoubleClick(event: MouseEvent) {
    if ((event.target as Element).closest('button') || event.ctrlKey || event.metaKey) return;
    handleEditorDoubleClick(event);
  }

  function getRenderedHorizontalTarget(offset: number, direction: -1 | 1): number | null {
    const line = findLineIndexForOffset(offset);
    const table = markdownTableByLine.get(line);
    if (table) {
      return getMarkdownTableCaretIndex(table).adjacent(offset, direction)
        ?? getSafeRenderedCaretOffset(adjacentTextOffset(fileContent, offset, direction), direction);
    }

    const model = getRenderEditModel(offset);
    const layout = getRenderListLineLayout(line);
    if (!model?.rich && layout && direction < 0 && offset === getRenderListBodyStart(line, layout)) {
      const previous = getPreviousLineBounds(fileContent, lineStartOffsets[line]);
      return previous ? getSafeRenderedCaretOffset(previous.end, direction) : offset;
    }

    const fence = fencedCodeByDelimiterLine.get(line);
    if (fence) {
      if (offset === fence.openingLineStart && direction > 0) {
        return fence.contentStart === fence.closingLineStart ? fence.closingLineEnd! : fence.contentStart;
      }
      if (offset === fence.closingLineEnd && direction < 0) {
        return fence.contentStart === fence.closingLineStart ? fence.openingLineStart : fence.closingBoundaryStart!;
      }
    }
    if (!model && !layout && !fence) {
      // 일반 텍스트 줄에서도 구조 앞뒤의 줄바꿈을 넘을 때는 같은 경계 규칙을 사용한다.
      const nextLine = direction > 0 ? getNextLineStartOffset(fileContent, offset)
        : offset === lineStartOffsets[line] ? getPreviousLineBounds(fileContent, offset)?.end : null;
      if (nextLine == null) return null;
      const target = getSafeRenderedCaretOffset(nextLine, direction);
      return target === nextLine ? null : target;
    }
    const adjacent = model?.index.adjacent(offset - model.start, direction);
    if (model && adjacent != null) return getSafeRenderedCaretOffset(model.start + adjacent, direction);
    const next = model && getAdjacentListChunkModel(model.rich, direction);
    if (next) return next.start + next.index.boundary(direction < 0 ? next.end - next.start : 0, direction);
    const edge = model ? direction < 0 ? model.start : model.end : offset;
    return getSafeRenderedCaretOffset(adjacentTextOffset(fileContent, edge, direction), direction);
  }

  function getHorizontalNavigationTarget(selection: EditorSelection, direction: -1 | 1, extend: boolean): number | null {
    if (!extend && selection.start !== selection.end) {
      return getSafeRenderedCaretOffset(direction < 0 ? selection.start : selection.end, direction);
    }
    return getRenderedHorizontalTarget(selectionCaret(selection).head, direction);
  }

  function handleRenderedTextKey(event: KeyboardEvent): boolean {
    if (!textareaEl || event.isComposing || isComposingEditorText || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (!['ArrowLeft', 'ArrowRight', 'Backspace', 'Delete', 'Enter'].includes(event.key)) return false;
    const selection = getTextareaSelectionInContent();
    const caret = selectionCaret(selection);
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      if (!shouldRenderHighlightLayer) return false;
      const direction = event.key === 'ArrowLeft' ? -1 : 1;
      const target = getHorizontalNavigationTarget(selection, direction, event.shiftKey);
      if (target === null) return false;
      event.preventDefault();
      setRenderedKeyboardSelection(event.shiftKey ? caret.anchor : target, target);
      return true;
    }
    const model = getRenderEditModel(caret.head);
    if (!model) return false;
    const lineStart = getLineStartOffset(fileContent, selection.start);
    const lineEnd = getLineEndOffset(fileContent, selection.start);
    const line = fileContent.slice(lineStart, lineEnd);
    const quote = line.match(/^(?: {0,3}>[ \t]?)+/u)?.[0] ?? '';
    if (event.key === 'Enter') {
      if (!model.rich) return false;
      if (selection.start === selection.end && /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/u.test(line)) {
        const position = selection.start <= lineStart ? lineStart : lineEnd;
        const newline = getPreferredNewline(fileContent, position);
        const head = position + newline.length;
        event.preventDefault();
        commitRenderEditorEdit(fileContent.slice(0, position) + newline + fileContent.slice(position), { start: head, end: head });
        return true;
      }
      const local = selection.start - model.start;
      const inCode = model.index.mapped.codeRanges?.some(range => local >= range.start && local <= range.end);
      // 일반 문단은 원문 개행을 그대로 표시한다. 목록 명령은 이 경로보다 먼저 실행한다.
      const inserted = /^\s*</u.test(model.rich.source) && !inCode ? '<br>'
        : (quote && !inCode ? '  ' : '') + getPreferredNewline(fileContent, selection.start) + (inCode ? '' : quote);
      event.preventDefault();
      const edit = getRenderSelectionEdit(fileContent, selection, inserted);
      commitRenderEditorEdit(edit.content, edit.selection);
      return true;
    }
    if (selection.start !== selection.end) return false;
    const range = getRenderedDeletion(model, caret.head, event.key === 'Backspace' ? -1 : 1);
    event.preventDefault();
    if (range.start !== range.end) {
      const rawEdit: EditorSnapshot = {
        content: fileContent.slice(0, range.start) + fileContent.slice(range.end),
        selection: { start: range.start, end: range.start }
      };
      const synced = applyRenderOrderedListSync(
        fileContent,
        rawEdit,
        event.key === 'Backspace' ? 'deleteContentBackward' : 'deleteContentForward'
      );
      const finalEdit = synced ?? rawEdit;
      commitManualEditorEdit(finalEdit.content, finalEdit.selection, {
        mergeKey: synced ? null : `render-${event.key}`,
        keepRenderCaretVisible: true
      });
    }
    return true;
  }

  async function editMarkdownRichBlock(block: MarkdownRichBlock) {
    if (!textareaEl) return;
    // 미리보기 DOM의 글자 수를 원문 오프셋으로 추측하지 않는다.
    // 동일한 원문 편집기로 돌아가 정확한 블록 범위를 선택한다.
    if (isRenderMode) toggleRenderMode();
    await tick();
    textareaEl.focus();
    setTextareaSelectionFromContent(block.listChunk?.listStart ?? block.start, block.listChunk?.listEnd ?? block.end);
    updateEditorSelectionState();
  }

  async function openMarkdownRichLink(href: string) {
    if (href.startsWith('#')) {
      const line = findMarkdownAnchorLine(fileContent, href);
      if (line !== null && editorViewportEl) editorViewportEl.scrollTop = getRenderLineTop(line);
      return;
    }
    if (!/^(https?:\/\/|mailto:)/iu.test(href)) return;
    try {
      if (desktopWindows.isAvailable()) await openUrl(href);
      else window.open(href, '_blank', 'noopener,noreferrer');
    } catch (error) { console.error('링크를 열 수 없습니다', error); }
  }

  function handleEditorSelectionChange() {
    if (!textareaEl) return;
    if (document.activeElement !== textareaEl) {
      // 표 셀에서 전달한 원문 선택은 상태 표시만 갱신한다.
      syncCursorState(false);
      return;
    }
    if (pendingRenderCaretPointerDown && !pendingRenderCaretPointerDown.moved) return;

    const selection = getTextareaSelectionInContent();
    if (markdownSyntaxEditRange) {
      if (
        markdownSyntaxEditRange.tabId !== activeTabId
        || selection.start < markdownSyntaxEditRange.start
        || selection.end > markdownSyntaxEditRange.end
      ) {
        markdownSyntaxEditRange = null;
      }
    }
    if (multiCaret && !isComposingEditorText) {
      const primary = caretSelection(multiCaret.ranges[multiCaret.primary]);
      if (selection.start !== primary.start || selection.end !== primary.end) {
        multiCaretController.reset();
        multiCaret = null;
      }
    }
    // 가상화로 DOM이 바뀌어도 selectionchange가 발생할 수 있다.
    // 원문 선택이 그대로라면 사용자 이동으로 취급해 캐럿까지 스크롤하지 않는다.
    if (selection.start === activeTab?.selectionStart && selection.end === activeTab?.selectionEnd) return;
    updateCursorPosition();
  }

  $effect(() => {
    if (!isBrowser || !textareaEl) return;

    const handleDocumentSelectionChange = () => {
      if (document.activeElement === textareaEl) handleEditorSelectionChange();
    };
    document.addEventListener('selectionchange', handleDocumentSelectionChange);
    return () => document.removeEventListener('selectionchange', handleDocumentSelectionChange);
  });

  $effect(() => {
    void [
      isRenderMode,
      shouldRenderHighlightLayer,
      hasEditorSelection,
      isEditorFocused,
      pairedDelimiterHighlight,
      fileContent,
      startLine,
      endLine,
      scrollTop,
      scrollLeft,
      editorViewportWidth,
      liveEditorViewportWidth,
      measuredLineHeight,
      currentFontSize,
      currentRenderFontFamilyCSS,
      activeColors.renderFontWeight,
      tabSize
    ];
    scheduleRenderedHighlights();
  });

  onDestroy(() => {
    multiCaretController.reset();
    stopRenderDragScroll();
    renderViewportController?.dispose();
    documentDiagnosticWorkerClient?.dispose();
    renderedLineResizeObserver?.disconnect();
    renderedLineResizeObserver = null;
    if (renderedHighlightFrame !== null) {
      cancelAnimationFrame(renderedHighlightFrame);
    }
    if (startupUpdateTimer) {
      clearTimeout(startupUpdateTimer);
      startupUpdateTimer = null;
    }
    if (transientStatusTimer) {
      clearTimeout(transientStatusTimer);
      transientStatusTimer = null;
    }
    if (availableAppUpdate && !isInstallingUpdate) {
      void closeAppUpdate(availableAppUpdate);
      availableAppUpdate = null;
    }
    clearRenderedSelectionHighlight();
    clearRenderedPairHighlight();
  });

  function getRenderOutdentCount(indent: string): number {
    if (indent.startsWith('\t')) return 1;
    return Math.min(indent.match(/^ {1,4}/)?.[0].length ?? 0, editorIndentUnit.length);
  }

  function getRenderListLineLayout(lineIndex: number): RenderListLineLayout | null {
    return renderLineLayout.listLayouts[lineIndex] ?? null;
  }

  function getRenderListBodyStart(lineIndex: number, layout: RenderListLineLayout): number {
    return (lineStartOffsets[lineIndex] ?? 0) + layout.prefixLength;
  }

  function getRenderListLineStyle(layout: RenderListLineLayout): string {
    return `--list-visual-indent: ${layout.visualIndentWidth}px; --list-prefix-width: ${layout.prefixWidth}px;`;
  }

  function handleRenderListMarkerBackspace(event: KeyboardEvent): boolean {
    if (!textareaEl || event.isComposing || event.key !== 'Backspace') return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;

    const { start, end } = getTextareaSelectionInContent();
    if (start !== end) return false;

    const lineStart = getLineStartOffset(fileContent, start);
    const lineEnd = getLineEndOffset(fileContent, start);
    if (isLineInsideFencedCodeBlock(lineStart)) return false;
    const edit = getListMarkerBackspaceEdit(
      fileContent.slice(lineStart, lineEnd),
      start - lineStart
    );
    if (!edit) return false;

    event.preventDefault();
    const nextCaret = lineStart + edit.caret;
    const marker = getListMarkerAtStart(fileContent.slice(lineStart, lineEnd));
    const nextContent = marker ? renumberAfterRemovedListMarker(lineStart, lineEnd, marker) : fileContent;
    commitRenderEditorEdit(
      `${nextContent.slice(0, lineStart)}${edit.text}${nextContent.slice(lineEnd)}`,
      { start: nextCaret, end: nextCaret }
    );
    return true;
  }

  function handleRenderListContinuationBackspace(event: KeyboardEvent): boolean {
    if (!textareaEl || event.isComposing || event.key !== 'Backspace') return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;

    const { start, end } = getTextareaSelectionInContent();
    if (start !== end) return false;

    const lineIndex = findLineIndexForOffset(start);
    const layout = getRenderListLineLayout(lineIndex);
    if (!layout || layout.ownerLineIndex === lineIndex) return false;
    if (start !== getRenderListBodyStart(lineIndex, layout)) return false;

    const lineStart = lineStartOffsets[lineIndex] ?? 0;
    const previousLine = getPreviousLineBounds(fileContent, lineStart);
    if (!previousLine) return false;

    event.preventDefault();
    const nextContent = `${fileContent.slice(0, previousLine.end)}${fileContent.slice(start)}`;
    commitRenderEditorEdit(nextContent, {
      start: previousLine.end,
      end: previousLine.end
    });
    return true;
  }

  function handleRenderTabIndent(event: KeyboardEvent): boolean {
    if (!textareaEl || event.isComposing) return false;
    if (event.key !== 'Tab') return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;

    event.preventDefault();

    const selection = getTextareaSelectionInContent();
    const result = indentRenderLines(fileContent, selection, event.shiftKey, {
      indentUnit: editorIndentUnit,
      tabSize,
      isLineFencedCode: isLineInsideFencedCodeBlock
    });
    if (!result) return true;

    commitRenderEditorEdit(result.content, result.selection);
    return true;
  }

  function handleRenderIndentBackspace(event: KeyboardEvent): boolean {
    if (!textareaEl || event.isComposing) return false;
    if (event.key !== 'Backspace') return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;

    const { start, end } = getTextareaSelectionInContent();
    if (start !== end || start === 0) return false;

    const lineStart = fileContent.lastIndexOf('\n', start - 1) + 1;
    if (start === lineStart) return false;

    const linePrefix = fileContent.slice(lineStart, start);
    if (!/^[ \t]+$/.test(linePrefix)) return false;

    const trailingSpaces = linePrefix.match(/ +$/)?.[0].length ?? 0;
    const removeCount = trailingSpaces > 0
      ? ((trailingSpaces - 1) % editorIndentUnit.length) + 1
      : 1;
    const nextStart = start - removeCount;
    const nextContent = `${fileContent.slice(0, nextStart)}${fileContent.slice(start)}`;

    event.preventDefault();
    commitRenderEditorEdit(nextContent, {
      start: nextStart,
      end: nextStart
    });
    return true;
  }

  function getLineStartOffset(text: string, offset: number): number {
    if (offset <= 0) return 0;
    return text.lastIndexOf('\n', offset - 1) + 1;
  }

  function getLineEndOffset(text: string, offset: number): number {
    const nextLineBreak = text.indexOf('\n', offset);
    if (nextLineBreak === -1) return text.length;
    return text[nextLineBreak - 1] === '\r' ? nextLineBreak - 1 : nextLineBreak;
  }

  function getNextLineStartOffset(text: string, lineEnd: number): number | null {
    if (lineEnd >= text.length) return null;
    if (text.startsWith('\r\n', lineEnd)) return lineEnd + 2;
    if (text[lineEnd] === '\n' || text[lineEnd] === '\r') return lineEnd + 1;
    return null;
  }


  function getLineEndingLabel(text: string): string {
    const lineEndings = new Set<string>();
    for (let index = 0; index < text.length; index += 1) {
      if (text[index] === '\r') {
        if (text[index + 1] === '\n') {
          lineEndings.add('CRLF');
          index += 1;
        } else {
          lineEndings.add('CR');
        }
      } else if (text[index] === '\n') {
        lineEndings.add('LF');
      }
    }
    return lineEndings.size > 0 ? [...lineEndings].join('/') : 'LF';
  }

  function getTextEncodingLabel(encoding: TextEncoding): string {
    switch (encoding) {
      case 'utf8Bom':
        return 'UTF-8 BOM';
      case 'utf16Le':
        return 'UTF-16 LE';
      case 'utf16Be':
        return 'UTF-16 BE';
      default:
        return 'UTF-8';
    }
  }

  function getPreviousLineBounds(text: string, lineStart: number): { start: number; end: number } | null {
    if (lineStart <= 0 || text[lineStart - 1] !== '\n') return null;

    const previousLineEnd = lineStart > 1 && text[lineStart - 2] === '\r'
      ? lineStart - 2
      : lineStart - 1;
    const previousLineStart = previousLineEnd <= 0 ? 0 : text.lastIndexOf('\n', previousLineEnd - 1) + 1;

    return { start: previousLineStart, end: previousLineEnd };
  }

  function getLeadingWhitespace(text: string): string {
    return text.match(/^[ \t]*/)?.[0] ?? '';
  }

  function handleRenderFencedCodeSelectionEdit(event: KeyboardEvent): boolean {
    if (!textareaEl || event.isComposing) return false;
    if (event.key !== 'Backspace' && event.key !== 'Delete' && event.key !== 'Enter') return false;

    const { start, end } = getTextareaSelectionInContent();
    if (!shouldBlockPartialFencedCodeSelectionEdit(start, end)) return false;

    event.preventDefault();
    return true;
  }

  function handleRenderFencedCodeBlockBackspace(event: KeyboardEvent): boolean {
    if (!textareaEl || event.isComposing || event.key !== 'Backspace') return false;

    const { start, end } = getTextareaSelectionInContent();
    if (start !== end) return false;

    const lineStart = getLineStartOffset(fileContent, start);
    if (!/^[ \t]*$/.test(fileContent.slice(lineStart, start))) return false;

    const block = fencedCodeBlocks.find((candidate) => (
      candidate.closingLineStart !== undefined
      && candidate.closingLineEnd !== undefined
      && candidate.afterBlockStart === lineStart
      && candidate.afterBlockStart > candidate.closingLineEnd
    ));
    const closingLineStart = block?.closingLineStart;
    const closingLineEnd = block?.closingLineEnd;
    if (!block || closingLineStart === undefined || closingLineEnd === undefined) return false;

    const openingLine = fileContent.slice(block.openingLineStart, block.openingLineEnd);
    const closingLine = fileContent.slice(closingLineStart, closingLineEnd);
    const openingFence = openingLine.match(/^([ \t]*)(`{3,})/);
    const closingFence = closingLine.match(/^([ \t]*)(`{3,})([ \t]*)$/);
    if (!openingFence?.[2] || !closingFence?.[2]) return false;

    const openingFenceStart = block.openingLineStart + openingFence[1].length;
    const openingFenceEnd = openingFenceStart + openingFence[2].length;
    const closingFenceStart = closingLineStart + closingFence[1].length;
    const closingFenceEnd = closingFenceStart + closingFence[2].length;
    const openingRemovedBacktickCount = openingFence[2].length - 2;
    const nextContent = `${fileContent.slice(0, openingFenceStart)}\`\`${fileContent.slice(openingFenceEnd, closingFenceStart)}\`\`${fileContent.slice(closingFenceEnd)}`;

    event.preventDefault();
    const nextCaret = closingFenceStart - openingRemovedBacktickCount + 2;
    commitRenderEditorEdit(nextContent, { start: nextCaret, end: nextCaret });
    return true;
  }

  function handleRenderFencedCodeBoundaryDeletion(event: KeyboardEvent): boolean {
    if (!textareaEl || event.isComposing) return false;
    if (event.key !== 'Backspace' && event.key !== 'Delete') return false;

    const { start, end } = getTextareaSelectionInContent();
    if (start !== end) return false;

    const crossesProtectedBoundary = fencedCodeBlocks.some((block) => {
      if (start === block.openingLineStart || start === block.closingLineEnd) return true;
      if (event.key === 'Backspace') {
        return block.contentStart > block.openingLineEnd && start === block.contentStart;
      }

      if (block.closingBoundaryStart !== undefined && start === block.closingBoundaryStart) {
        return true;
      }

      const previousLine = getPreviousLineBounds(fileContent, block.openingLineStart);
      return previousLine?.end === start;
    });
    if (!crossesProtectedBoundary) return false;

    event.preventDefault();
    return true;

  }

  function getPreviousListMarkerMatch(
    text: string,
    lineStart: number,
    currentMarker: ListMarker
  ) {
    return findPreviousConnectedListMarker(
      text,
      lineStart,
      getTextColumns(currentMarker.indent, 0, tabSize),
      {
        tabSize,
        separator: currentMarker.separator,
        isLineFencedCode: isLineInsideFencedCodeBlock
      }
    );
  }

  function getPreviousListMarker(
    text: string,
    lineStart: number,
    currentMarker: ListMarker
  ): ListMarker | null {
    return getPreviousListMarkerMatch(text, lineStart, currentMarker)?.marker ?? null;
  }

  function renumberAfterRemovedListMarker(lineStart: number, lineEnd: number, marker: ListMarker): string {
    const nextStart = getNextLineStartOffset(fileContent, lineEnd);
    if (marker.separator === 'unordered' || nextStart === null) return fileContent;
    const previousMatch = getPreviousListMarkerMatch(fileContent, lineStart, marker);
    const previous = previousMatch?.marker ?? null;
    const previousPrevious = previousMatch
      ? getPreviousListMarker(fileContent, previousMatch.lineStart, previousMatch.marker)
      : null;
    if (previous && getNextListMarkerLabel(previous.label, previousPrevious?.label ?? null) !== marker.label) {
      return fileContent;
    }
    return renumberFollowingListMarkerSequence(
      fileContent,
      nextStart,
      marker,
      previous?.label ?? null,
      previous?.label ?? marker.label,
      { tabSize, isLineFencedCode: isLineInsideFencedCodeBlock, operation: 'remove' }
    );
  }

  function getMeasuredListContinuationIndent(marker: ListMarker): string {
    const fallbackIndent = getListContinuationIndent(marker, tabSize);
    const indentWidth = measureEditorTextWidth(marker.indent);
    const bodyStartWidth = measureEditorTextWidth(`${marker.indent}${marker.marker}`);
    const spaceWidth = measureEditorPlainTextWidth(' ');
    if (spaceWidth <= 0 || bodyStartWidth <= indentWidth) return fallbackIndent;

    const additionalSpaceCount = Math.max(
      1,
      Math.round((bodyStartWidth - indentWidth) / spaceWidth)
    );
    return `${marker.indent}${' '.repeat(additionalSpaceCount)}`;
  }

  function handleNestedListMarkerSpace(event: KeyboardEvent): boolean {
    if (event.key !== ' ' || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return false;
    const { start, end } = getTextareaSelectionInContent();
    if (start !== end || start !== getLineEndOffset(fileContent, start)) return false;
    const line = findLineIndexForOffset(start);
    const owner = renderLineLayout.getListOwner(line);
    if (!owner?.parent || owner.lineIndex !== line) return false;
    const lineStart = lineStartOffsets[line];
    const replacement = getNestedMarkerReplacement(fileContent.slice(lineStart, start), owner.marker);
    if (!replacement) return false;

    event.preventDefault();
    const caret = lineStart + replacement.length;
    const rawEdit = {
      content: fileContent.slice(0, lineStart) + replacement + fileContent.slice(end),
      selection: { start: caret, end: caret }
    };
    const edit = applyRenderOrderedListSync(fileContent, rawEdit, 'insertText') ?? rawEdit;
    commitRenderEditorEdit(edit.content, edit.selection);
    return true;
  }

  function commitRenderNextListItem(
    event: KeyboardEvent,
    split: number,
    currentLineEnd: number,
    ownerLineStart: number,
    currentMarker: ListMarker
  ): boolean {
    const previousMarker = getPreviousListMarker(fileContent, ownerLineStart, currentMarker);
    const nextLabel = getNextListMarkerLabel(currentMarker.label, previousMarker?.label ?? null);
    if (!nextLabel) return false;

    const nextMarker = formatListMarker(nextLabel, currentMarker.separator, currentMarker.spacing);
    const insertText = `${getPreferredNewline(fileContent, split)}${currentMarker.indent}${nextMarker}`;
    const followingLineStart = getNextLineStartOffset(fileContent, currentLineEnd);
    const renumberedContent = followingLineStart === null
      ? fileContent
      : renumberFollowingListMarkerSequence(
          fileContent,
          followingLineStart,
          currentMarker,
          previousMarker?.label ?? null,
          nextLabel,
          { tabSize, isLineFencedCode: isLineInsideFencedCodeBlock }
        );

    event.preventDefault();
    commitRenderEditorEdit(`${renumberedContent.slice(0, split)}${insertText}${renumberedContent.slice(split)}`, {
      start: split + insertText.length,
      end: split + insertText.length
    });
    return true;
  }

  function commitRenderEmptyListExit(
    event: KeyboardEvent,
    lineStart: number,
    lineEnd: number,
    currentMarker: ListMarker,
    { replacement, promoted }: EmptyListExit
  ): boolean {
    let nextContent = fileContent;
    const followingLineStart = getNextLineStartOffset(fileContent, lineEnd);
    if (!promoted) {
      nextContent = renumberAfterRemovedListMarker(lineStart, lineEnd, currentMarker);
    } else if (followingLineStart !== null) {
      const options = { tabSize, isLineFencedCode: isLineInsideFencedCodeBlock };
      if (currentMarker.separator !== 'unordered') {
        const previous = getPreviousListMarker(fileContent, lineStart, currentMarker)?.label ?? null;
        const kind = inferOrderedListMarkerKind(currentMarker.label, previous);
        if (kind) {
          nextContent = renumberFollowingListMarkerSequence(
            nextContent, followingLineStart, currentMarker, previous, currentMarker.label,
            { ...options, operation: 'remove', firstNewLabelOverride: getInitialLabelForKind(kind) }
          );
        }
      }
      nextContent = renumberFollowingListMarkerSequence(
        nextContent, followingLineStart, promoted.marker, promoted.previousLabel, promoted.nextLabel, options
      );
    }

    event.preventDefault();
    const nextCaret = lineStart + replacement.length;
    commitRenderEditorEdit(`${nextContent.slice(0, lineStart)}${replacement}${nextContent.slice(lineEnd)}`, {
      start: nextCaret,
      end: nextCaret
    });
    return true;
  }

  function handleRenderListEnter(event: KeyboardEvent): boolean {
    if (!textareaEl || event.isComposing || event.key !== 'Enter') return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;

    const { start, end } = getTextareaSelectionInContent();
    if (start !== end) return false;

    const line = findLineIndexForOffset(start);
    const owner = renderLineLayout.getListOwner(line);
    if (!owner) return false;
    const lineStart = lineStartOffsets[line];
    const lineEnd = getLineEndOffset(fileContent, start);
    const marker = owner.marker;
    const isItem = owner.lineIndex === line;
    const prefixLength = isItem ? getListMarkerBodyStart(marker)
      : getRenderListLineLayout(line)?.prefixLength ?? getLeadingWhitespace(fileContent.slice(lineStart, lineEnd)).length;
    if (start < lineStart + prefixLength) return false;

    if (!event.shiftKey && isItem) {
      const exit = getEmptyListExit(fileContent.slice(lineStart, lineEnd), owner, editorIndentUnit.length,
        parent => getPreviousListMarker(fileContent, lineStartOffsets[parent.lineIndex], parent.marker)?.label ?? null);
      if (exit) return commitRenderEmptyListExit(event, lineStart, lineEnd, marker, exit);
    }

    const split = start === lineEnd ? start : getListBreakOffset(fileContent,
      activeDocumentFormat.id === 'plain' ? getSelectionBoundaryModel(start) : getRenderEditModel(start), start, lineEnd);
    if (!event.shiftKey) {
      return commitRenderNextListItem(event, split, lineEnd, lineStartOffsets[owner.lineIndex], marker);
    }

    const indent = isItem ? getMeasuredListContinuationIndent(marker) : fileContent.slice(lineStart, lineStart + prefixLength);
    const insertText = getPreferredNewline(fileContent, split) + indent;
    event.preventDefault();
    commitRenderEditorEdit(fileContent.slice(0, split) + insertText + fileContent.slice(split), {
      start: split + insertText.length,
      end: split + insertText.length
    });
    return true;
  }

  function handleRenderCheckboxEnter(event: KeyboardEvent): boolean {
    if (
      (activeDocumentFormat.id !== 'plain' && activeDocumentFormat.id !== 'markdown')
      || !isActiveDocumentRenderEnabled
      || !isActiveDocumentEditEnabled
    ) return false;
    if (!textareaEl || event.isComposing || event.key !== 'Enter') return false;
    if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;

    const { start, end } = getTextareaSelectionInContent();
    if (start !== end) return false;

    const lineStart = getLineStartOffset(fileContent, start);
    const lineEnd = getLineEndOffset(fileContent, start);
    if (isLineInsideFencedCodeBlock(lineStart)) return false;
    const edit = getCheckboxEnterEdit(
      fileContent.slice(lineStart, lineEnd),
      start - lineStart,
      getPreferredNewline(fileContent, start)
    );
    if (!edit) return false;

    event.preventDefault();
    const nextCaret = lineStart + edit.caret;
    commitRenderEditorEdit(
      `${fileContent.slice(0, lineStart)}${edit.text}${fileContent.slice(lineEnd)}`,
      { start: nextCaret, end: nextCaret }
    );
    return true;
  }

  function handleRenderJsonPairEnter(event: KeyboardEvent): boolean {
    if (
      (activeDocumentFormat.id !== 'json' && activeDocumentFormat.id !== 'jsonc')
      || !isActiveDocumentRenderEnabled
      || !isActiveDocumentEditEnabled
    ) return false;
    if (!textareaEl || event.isComposing || event.key !== 'Enter') return false;
    if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;

    const { start, end } = getTextareaSelectionInContent();
    if (start !== end) return false;

    const edit = getJsonPairEnterEdit(
      fileContent,
      start,
      getPreferredNewline(fileContent, start),
      editorIndentUnit
    );
    if (!edit) return false;

    event.preventDefault();
    commitRenderEditorEdit(edit.content, { start: edit.caret, end: edit.caret });
    return true;
  }

  function handleRenderPreserveIndentEnter(event: KeyboardEvent): boolean {
    if (!renderPreserveIndentOnEnter) return false;
    if (!textareaEl || event.isComposing) return false;
    if (event.key !== 'Enter') return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;

    const { start, end } = getTextareaSelectionInContent();
    const lineStart = getLineStartOffset(fileContent, start);
    const lineEnd = getLineEndOffset(fileContent, start);
    const lineIndent = getLeadingWhitespace(fileContent.slice(lineStart, lineEnd));
    if (lineIndent.length === 0) return false;

    if (!event.shiftKey && start === end && start === lineEnd && lineStart + lineIndent.length === lineEnd) {
      const nextIndent = lineIndent.slice(getRenderOutdentCount(lineIndent));
      const nextCaret = lineStart + nextIndent.length;
      event.preventDefault();
      commitRenderEditorEdit(`${fileContent.slice(0, lineStart)}${nextIndent}${fileContent.slice(lineEnd)}`, {
        start: nextCaret, end: nextCaret
      });
      return true;
    }

    const insertText = `${getPreferredNewline(fileContent, start)}${lineIndent}`;

    event.preventDefault();
    commitRenderEditorEdit(`${fileContent.slice(0, start)}${insertText}${fileContent.slice(end)}`, {
      start: start + insertText.length,
      end: start + insertText.length
    });
    return true;
  }

  function handleRenderEmptyIndentedLineBackspace(event: KeyboardEvent): boolean {
    if (!renderPreserveIndentOnEnter) return false;
    if (!textareaEl || event.isComposing) return false;
    if (event.key !== 'Backspace') return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;

    const { start, end } = getTextareaSelectionInContent();
    if (start !== end || start === 0) return false;

    const lineStart = getLineStartOffset(fileContent, start);
    if (lineStart === 0 || start === lineStart) return false;

    const lineEnd = getLineEndOffset(fileContent, start);
    if (start !== lineEnd) return false;

    const currentLine = fileContent.slice(lineStart, lineEnd);
    if (!/^[ \t]+$/.test(currentLine)) return false;

    const previousLineBounds = getPreviousLineBounds(fileContent, lineStart);
    if (!previousLineBounds) return false;

    const previousLine = fileContent.slice(previousLineBounds.start, previousLineBounds.end);
    if (currentLine !== getLeadingWhitespace(previousLine)) return false;

    event.preventDefault();
    commitRenderEditorEdit(`${fileContent.slice(0, previousLineBounds.end)}${fileContent.slice(start)}`, {
      start: previousLineBounds.end,
      end: previousLineBounds.end
    });
    return true;
  }

  function handleRenderAutoPairInput(event: KeyboardEvent): boolean {
    if (!renderAutoPairEditing) return false;
    if (!textareaEl || event.isComposing || isComposingEditorText) return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;

    const selection = getTextareaSelectionInContent();
    const { start, end } = selection;
    if (start !== end) {
      const closingChar = renderAutoClosingPairs[event.key];
      if (!closingChar) return false;
      if (shouldBlockPartialFencedCodeSelectionEdit(start, end)) {
        event.preventDefault();
        return true;
      }

      const edit = getAutoPairSelectionWrapEdit(fileContent, selection, event.key, closingChar);
      if (!edit) return false;

      event.preventDefault();
      markdownHeadingReplacementCaret = null;
      markdownSyntaxEditRange = null;
      commitRenderEditorEdit(edit.content, edit.selection);
      return true;
    }

    // 여러 언어의 글자·결합 문자·숫자 뒤에서는 아포스트로피를 한 번만 입력한다.
    if (event.key === "'" && hasWordCharacterBefore(fileContent, start)) return false;

    const lineStart = getLineStartOffset(fileContent, start);
    const line = fileContent.slice(lineStart, getLineEndOffset(fileContent, start));
    const localCaret = start - lineStart;
    // 열린 블록의 닫는 줄은 입력한 백틱만 받는다. 짧은 묶음은 코드 내용으로 남는다.
    if (event.key === '`' && /^[ \t]*`*$/u.test(line.slice(0, localCaret))
      && isLineInsideFencedCodeBlock(lineStart)) return false;
    const adjacentPair = renderAutoClosingCharacters.has(event.key) && fileContent[start] === event.key
      ? getPairedDelimiterHighlightAtCaret(line, localCaret, createPairedDelimiterIndex(line)) : null;
    const isExistingCloser = adjacentPair?.closing === localCaret
      || (event.key === '`' && hasOpenQuoteBeforeCaret(fileContent, start, '`'));
    if (renderAutoClosingCharacters.has(event.key) && fileContent[start] === event.key && isExistingCloser) {
      event.preventDefault();
      closeActiveUndoGroup();
      const nextCaret = start + event.key.length;
      setTextareaSelectionFromContent(nextCaret, nextCaret);
      updateCursorPosition();
      keepEditorCaretVisibleDuringEdit();
      return true;
    }

    if ((event.key === '"' || event.key === "'" || event.key === '`')
      && hasOpenQuoteBeforeCaret(fileContent, start, event.key)) return false;

    if (!canInsertAutoPairAt(fileContent, start, renderAutoPairAllowedFollowingStrings)) return false;

    if (
      event.key === '`'
      && start >= 2
      && fileContent.slice(start - 2, start) === '``'
      && fileContent[start] !== '`'
    ) {
      const lineIndent = fileContent.slice(lineStart, start - 2);
      if (/^[ \t]*$/.test(lineIndent)) {
        event.preventDefault();

        const newline = getPreferredNewline(fileContent, start);
        const replacementStart = start - 2;
        const codeBlock = `\`\`\`${newline}${lineIndent}${newline}${lineIndent}\`\`\`${newline}${lineIndent}`;
        const nextContent = `${fileContent.slice(0, replacementStart)}${codeBlock}${fileContent.slice(end)}`;
        const nextCaret = replacementStart + 3 + newline.length + lineIndent.length;
        commitRenderEditorEdit(nextContent, {
          start: nextCaret,
          end: nextCaret
        });
        return true;
      }
    }

    const closingChar = renderAutoClosingPairs[event.key];
    if (!closingChar) return false;

    event.preventDefault();

    const nextContent = `${fileContent.slice(0, start)}${event.key}${closingChar}${fileContent.slice(end)}`;
    commitRenderEditorEdit(nextContent, {
      start: start + 1,
      end: start + 1
    });

    return true;
  }

  function handleRenderAutoPairBackspace(event: KeyboardEvent): boolean {
    if (!renderAutoPairEditing) return false;
    if (!textareaEl || event.isComposing) return false;
    if (event.key !== 'Backspace') return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;

    const { start, end } = getTextareaSelectionInContent();
    if (start !== end || start === 0) return false;

    const openingChar = fileContent[start - 1];
    const closingChar = renderAutoClosingPairs[openingChar];
    if (!closingChar || fileContent[start] !== closingChar) return false;
    const lineStart = getLineStartOffset(fileContent, start);
    const lineEnd = getLineEndOffset(fileContent, start);
    const line = fileContent.slice(lineStart, lineEnd);
    const index = createPairedDelimiterIndex(line);
    const pair = getPairedDelimiterHighlightAtCaret(line, start - lineStart, index);
    const repeatedQuote = (openingChar === '"' || openingChar === "'")
      && hasSymmetricRepeatedQuoteAtCaret(fileContent, start, openingChar);
    if (openingChar !== '`' && !repeatedQuote
      && (pair?.opening !== start - lineStart - 1 || pair.closing !== start - lineStart)) return false;

    event.preventDefault();

    const nextContent = `${fileContent.slice(0, start - 1)}${fileContent.slice(start + 1)}`;
    commitRenderEditorEdit(nextContent, {
      start: start - 1,
      end: start - 1
    });

    return true;
  }

  function handleRenderCheckboxDeletion(event: KeyboardEvent): boolean {
    if (!textareaEl || event.isComposing || event.ctrlKey || event.altKey || event.metaKey
      || (event.key !== 'Backspace' && event.key !== 'Delete')
      || !isActiveDocumentRenderEnabled || !isActiveDocumentEditEnabled
      || (activeDocumentFormat.id !== 'plain' && activeDocumentFormat.id !== 'markdown')) return false;
    const { start, end } = getTextareaSelectionInContent();
    if (start !== end) return false;
    const lineStart = getLineStartOffset(fileContent, start);
    if (isLineInsideFencedCodeBlock(lineStart)) return false;
    const marker = getCheckboxMarkerAtStart(fileContent.slice(lineStart, getLineEndOffset(fileContent, start)));
    if (!marker) return false;
    const markerStart = lineStart + marker.indent.length;
    const markerEnd = markerStart + marker.marker.length;
    if (event.key === 'Backspace'
      ? start !== markerEnd && start !== markerEnd + 1
      : start !== markerStart) return false;
    event.preventDefault();
    const caret = markerStart + (start === markerEnd + 1 ? 1 : 0);
    commitRenderEditorEdit(fileContent.slice(0, markerStart) + fileContent.slice(markerEnd),
      { start: caret, end: caret });
    return true;
  }

  function isLineInsideFencedCodeBlock(lineStart: number): boolean {
    return fencedCodeBlocks.some((block) => (
      lineStart >= block.openingLineStart
      && lineStart <= (block.closingLineStart ?? Number.POSITIVE_INFINITY)
    ));
  }

  function handleRenderMarkdownHeadingSpace(event: KeyboardEvent): boolean {
    if (activeDocumentFormat.id !== 'markdown' || !isActiveDocumentRenderEnabled) return false;
    if (!textareaEl || event.isComposing || isComposingEditorText || event.key !== ' ') return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;

    const { start, end } = getTextareaSelectionInContent();
    const lineStart = getLineStartOffset(fileContent, start);
    if (start !== end || isLineInsideFencedCodeBlock(lineStart)) return false;

    const lineEnd = getLineEndOffset(fileContent, start);
    let leadingHiddenSyntaxEnd: number | undefined;
    const model = getRenderEditModel(start);
    if (model) {
      const localLineStart = Math.max(0, lineStart - model.start);
      const firstVisible = model.index.deletion(localLineStart, 1);
      if (firstVisible) {
        const absoluteStart = model.start + firstVisible.start;
        if (absoluteStart > lineStart && absoluteStart < start && absoluteStart <= lineEnd) {
          leadingHiddenSyntaxEnd = absoluteStart;
        }
      }
    }

    const edit = getMarkdownHeadingSpaceEdit(fileContent, start, { leadingHiddenSyntaxEnd });
    if (!edit) return false;

    event.preventDefault();
    markdownHeadingReplacementCaret = null;
    commitRenderEditorEdit(edit.content, edit.selection);
    return true;
  }

  function prepareRenderMarkdownHeadingReplacementMarker(event: KeyboardEvent) {
    if (
      event.key !== '#'
      || event.isComposing
      || isComposingEditorText
      || event.ctrlKey
      || event.altKey
      || event.metaKey
      || activeDocumentFormat.id !== 'markdown'
      || !isActiveDocumentRenderEnabled
      || !textareaEl
    ) {
      markdownHeadingReplacementCaret = null;
      return;
    }

    const { start, end } = getTextareaSelectionInContent();
    if (
      start !== end
      || isLineInsideFencedCodeBlock(getLineStartOffset(fileContent, start))
      || !canInsertMarkdownHeadingReplacementMarker(fileContent, start)
    ) {
      markdownHeadingReplacementCaret = null;
      return;
    }

    markdownHeadingReplacementCaret = start + 1;
  }

  function handleRenderAutoSubstitutionSpace(event: KeyboardEvent): boolean {
    if (!renderAutoSymbolSubstitution) return false;
    if (!textareaEl || event.isComposing || isComposingEditorText) return false;
    if (event.key !== ' ') return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;

    const { start, end } = getTextareaSelectionInContent();
    if (start !== end || start === 0) return false;

    const edit = getArrowSubstitutionSpaceEdit(fileContent, start);
    if (!edit) return false;

    event.preventDefault();
    commitRenderEditorEdit(edit.content, edit.selection);

    return true;
  }

  const renderEditorCommandPipeline = new EditorCommandPipeline<KeyboardEvent>([
    { id: 'fenced-code-selection-guard', priority: 10, execute: handleRenderFencedCodeSelectionEdit },
    { id: 'fenced-code-block-backspace', priority: 20, execute: handleRenderFencedCodeBlockBackspace },
    { id: 'fenced-code-boundary-deletion-guard', priority: 30, execute: handleRenderFencedCodeBoundaryDeletion },
    { id: 'checkbox-deletion', priority: 34, execute: handleRenderCheckboxDeletion },
    { id: 'auto-pair-backspace', priority: 35, execute: handleRenderAutoPairBackspace },
    { id: 'list-soft-break-enter', priority: 50, execute: event => event.shiftKey && handleRenderListEnter(event) },
    { id: 'checkbox-enter', priority: 55, execute: handleRenderCheckboxEnter },
    { id: 'list-enter', priority: 60, execute: event => !event.shiftKey && handleRenderListEnter(event) },
    { id: 'json-pair-enter', priority: 85, execute: handleRenderJsonPairEnter },
    { id: 'markdown-enter', priority: 87, execute: event => event.key === 'Enter' && handleRenderedTextKey(event) },
    { id: 'preserve-indent-enter', priority: 90, execute: handleRenderPreserveIndentEnter },
    { id: 'list-marker-backspace', priority: 100, execute: handleRenderListMarkerBackspace },
    { id: 'list-continuation-backspace', priority: 110, execute: handleRenderListContinuationBackspace },
    { id: 'empty-indented-line-backspace', priority: 120, execute: handleRenderEmptyIndentedLineBackspace },
    { id: 'tab-indent', priority: 130, execute: handleRenderTabIndent },
    { id: 'indent-backspace', priority: 140, execute: handleRenderIndentBackspace },
    { id: 'rendered-text-edit', priority: 150, execute: handleRenderedTextKey },
    { id: 'nested-list-marker-space', priority: 155, execute: handleNestedListMarkerSpace },
    { id: 'markdown-heading-space', priority: 160, execute: handleRenderMarkdownHeadingSpace },
    { id: 'auto-substitution-space', priority: 170, execute: handleRenderAutoSubstitutionSpace },
    { id: 'auto-pair-input', priority: 180, execute: handleRenderAutoPairInput }
  ]);

  function handleEditorKeyDown(event: KeyboardEvent) {
    if (event.isComposing || event.keyCode === 229) return;
    syncInputWidthBeforeEditing();
    if (shouldRenderHighlightLayer && editorMovementKeys.has(event.key)) {
      // Ctrl+Home 직후 selectionchange보다 다음 키가 먼저 와도 새 이동점의 좌표를 확보한다.
      ensureRenderedCaretLineVisible(selectionCaret(getTextareaSelectionInContent()).head);
      flushSync();
    }
    if (multiCaretController.keydown(event)) return;
    if (!['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Shift'].includes(event.key)
      || event.ctrlKey || event.metaKey) prettyPrintCaretAffinity = null;
    if (editorMovementKeys.has(event.key)) {
      pendingRenderCaretMovementDirection = event.key === 'ArrowLeft'
        || event.key === 'ArrowUp'
        || event.key === 'Home'
        || event.key === 'PageUp'
        ? -1
        : 1;
      closeActiveUndoGroup();
    }

    if (!isRenderMode) {
      markdownHeadingReplacementCaret = null;
      markdownSyntaxEditRange = null;
      return;
    }
    if (
      markdownSyntaxEditRange
      && markdownSyntaxEditRange.tabId === activeTabId
      && markdownSyntaxEditRange.mode === 'link-url'
      && (event.key === 'Enter' || event.key === 'Escape')
      && !event.shiftKey
      && !event.ctrlKey
      && !event.altKey
      && !event.metaKey
    ) {
      const exitOffset = Math.min(fileContent.length, markdownSyntaxEditRange.end + 1);
      event.preventDefault();
      markdownSyntaxEditRange = null;
      closeActiveUndoGroup();
      setTextareaSelectionFromContent(exitOffset, exitOffset);
      updateCursorPosition();
      keepEditorCaretVisibleDuringEdit();
      return;
    }
    if (handlePrettyPrintNavigation(event)) return;
    prepareRenderMarkdownHeadingReplacementMarker(event);
    renderEditorCommandPipeline.execute(event);
  }

  function handleEditorKeyUp(event: KeyboardEvent) {
    if (event.isComposing || isComposingEditorText || event.keyCode === 229) return;
    if (!textareaEl) return;
    const selection = getTextareaSelectionInContent();
    const selectionMatches = selection.start === activeTab?.selectionStart
      && selection.end === activeTab?.selectionEnd
      && selection.direction === activeTab?.selectionDirection;
    const caretReady = !isRenderMode || !isActiveDocumentRenderEnabled || !shouldRenderHighlightLayer
      || selection.start !== selection.end || steadyEditorCaretVisible;
    if (selectionMatches && caretReady && !editorMovementKeys.has(event.key) && pendingNativeInput === null) {
      return;
    }
    updateCursorPosition();
  }

  // 새 탭 생성
  function handleNewFile() {
    handleAddTab();
  }

  // 파일 열기
  async function handleOpenFile() {
    try {
      isLoading = true;
      errorMsg = null;
      captureActiveEditorView();
      closeAllDropdown();
      const openedFile = await desktopFiles.openFileDialog(getOpenFileDialogFilters(locale));

      if (openedFile) {
        openFile(openedFile);
      }
    } catch (err: any) {
      errorMsg = localizeError('error.readFile', err);
    } finally {
      isLoading = false;
    }
  }

  // 파일 저장
  async function handleSaveFile() {
    await runSaveOperation(saveCurrentFile);
  }

  // 다른 이름으로 저장
  async function handleSaveAsFile() {
    await runSaveOperation(saveCurrentFileAs);
  }

  // 앱 종료
  function handleExit() {
    // onCloseRequested 이벤트 리스너가 저장 여부를 묻고
    // 설정창도 함께 닫아주므로 여기서 바로 close만 호출합니다.
    desktopWindows.current().close().catch(() => {});
  }

  async function handleTitlebarMouseDown(event: MouseEvent) {
    if (!hasTauriRuntime() || event.buttons !== 1 || event.detail > 2) return;
    event.preventDefault();
    renderViewportController?.cancelCaretReveal();
    const appWindow = desktopWindows.current();

    if (event.detail === 2) {
      await appWindow.toggleMaximize().catch((err) => {
        console.error('Failed to toggle the window maximized state:', err);
      });
      await refreshWindowMaximizedState();
      return;
    }

    await appWindow.startDragging().catch((err) => {
      console.error('Failed to start dragging the window:', err);
    });
  }

  async function handleWindowMinimize(event: MouseEvent) {
    event.stopPropagation();
    if (!hasTauriRuntime()) return;
    await desktopWindows.current().minimize().catch(() => {});
  }

  async function handleWindowToggleMaximize(event: MouseEvent) {
    event.stopPropagation();
    if (!hasTauriRuntime()) return;
    await desktopWindows.current().toggleMaximize().catch(() => {});
    await refreshWindowMaximizedState();
  }

  function handleWindowClose(event: MouseEvent) {
    event.stopPropagation();
    handleExit();
  }

  // 설정 창 열기 (독립 윈도우)
  async function centerSettingsWindowOverMain(settingsWindow: DesktopWindowHandle) {
    const mainWindow = desktopWindows.current();
    const [mainPosition, mainSize, settingsSize] = await Promise.all([
      mainWindow.outerPosition(),
      mainWindow.outerSize(),
      settingsWindow.outerSize()
    ]);

    const x = Math.round(mainPosition.x + (mainSize.width - settingsSize.width) / 2);
    const y = Math.round(mainPosition.y + (mainSize.height - settingsSize.height) / 2);
    await settingsWindow.setPosition({ x, y });
  }

  async function centerSettingsWindowOnFirstOpen(settingsWindow: DesktopWindowHandle) {
    if (hasCenteredSettingsWindowThisSession) return;

    try {
      await centerSettingsWindowOverMain(settingsWindow);
      hasCenteredSettingsWindowThisSession = true;
    } catch (err) {
      console.warn('Failed to center settings window:', err);
    }
  }

  async function handleSettingsTrigger(e: MouseEvent) {
    e.stopPropagation();
    try {
      const win = await desktopWindows.getByLabel('settings');
      if (win) {
        await centerSettingsWindowOnFirstOpen(win);
        await win.show();
        await win.setFocus();
      } else {
        const settingsUrl = isBrowser ? window.location.origin + '/' : '/';

        const settingsWin = desktopWindows.create('settings', {
          url: settingsUrl,
          title: t('settings.windowTitle'),
          width: 800,
          height: 580,
          resizable: true,
          visible: false
        });
        settingsWin.once('tauri://created', async () => {
          try {
            await centerSettingsWindowOnFirstOpen(settingsWin);
            await settingsWin.show();
            await settingsWin.setFocus();
          } catch (err) {
            console.error('Failed to show settings window:', err);
          }
        });
        settingsWin.once('tauri://error', (event) => {
          console.error('Failed to create settings window:', event.payload);
        });
      }
    } catch (err: any) {
      try {
        await message(localizeError('error.openSettings', err));
      } catch {}
      console.error('Failed to open settings window:', err);
    }
  }

  // 메뉴 제어
  function closeAllDropdown() {
    openDropdown = null;
    isTabOverflowMenuOpen = false;
  }

  function performUndo(): boolean {
    finishInlineColorPickerEdit();
    const history = getActiveUndoHistory();
    history.closeGroup();
    const nextSnapshot = history.undo(getCurrentEditorSnapshot());
    if (!nextSnapshot) return false;

    pendingNativeInput = null;
    markdownSyntaxEditRange = null;
    clearInlineColorPickerState();
    applyEditorSnapshot(nextSnapshot);
    syncEditorCaretVisibilityForCurrentMode();
    return true;
  }

  function performRedo(): boolean {
    finishInlineColorPickerEdit();
    const history = getActiveUndoHistory();
    history.closeGroup();
    const nextSnapshot = history.redo(getCurrentEditorSnapshot());
    if (!nextSnapshot) return false;
    history.closeGroup();

    pendingNativeInput = null;
    markdownSyntaxEditRange = null;
    clearInlineColorPickerState();
    applyEditorSnapshot(nextSnapshot);
    syncEditorCaretVisibilityForCurrentMode();
    return true;
  }

  function canUndoActiveTab(): boolean {
    return getActiveUndoHistory().canUndo();
  }

  function canRedoActiveTab(): boolean {
    return getActiveUndoHistory().canRedo();
  }

  // 날짜/시간 삽입 (F5)
  function insertDateTime() {
    if (!textareaEl) return;
    const { start, end } = getTextareaSelectionInContent();
    if (isRenderMode && isActiveDocumentRenderEnabled && shouldBlockPartialFencedCodeSelectionEdit(start, end)) {
      closeAllDropdown();
      return;
    }
    const now = new Date();

    const timeStr = now.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
    const dateStr = now.toLocaleDateString(locale, { year: 'numeric', month: '2-digit', day: '2-digit' });

    const formatted = `${timeStr} ${dateStr}`;
    if (multiCaretController.insert(formatted)) { closeAllDropdown(); return; }

    const before = fileContent.substring(0, start);
    const after = fileContent.substring(end);
    commitManualEditorEdit(before + formatted + after, {
      start: start + formatted.length,
      end: start + formatted.length
    });

    closeAllDropdown();
  }

  // 편집 메뉴 액션들
  function handleUndo() {
    if (textareaEl) textareaEl.focus();
    performUndo();
    closeAllDropdown();
  }

  // 다시 실행
  function handleRedo() {
    if (textareaEl) textareaEl.focus();
    performRedo();
    closeAllDropdown();
  }

  async function handleCut() {
    if (!textareaEl) return;
    const multiText = multiCaretController.copyText();
    if (multiText !== null) {
      const snapshot = getCurrentEditorSnapshot();
      await navigator.clipboard.writeText(multiText);
      if (snapshot.content === fileContent && JSON.stringify(snapshot.multiCaret) === JSON.stringify(multiCaret)) multiCaretController.cut();
      closeAllDropdown();
      return;
    }
    const { start, end } = getTextareaSelectionInContent();
    if (start === end) return;
    if (isRenderMode && isActiveDocumentRenderEnabled && shouldBlockPartialFencedCodeSelectionEdit(start, end)) {
      closeAllDropdown();
      return;
    }

    const selectedText = fileContent.substring(start, end);
    await navigator.clipboard.writeText(selectedText);

    const rawEdit = getRenderSelectionEdit(fileContent, { start, end }, '');
    const edit = applyRenderOrderedListSync(fileContent, rawEdit, 'deleteByCut') ?? rawEdit;
    commitManualEditorEdit(edit.content, edit.selection);

    closeAllDropdown();
  }

  async function handleCopy() {
    if (!textareaEl) return;
    const multiText = multiCaretController.copyText();
    if (multiText !== null) { await navigator.clipboard.writeText(multiText); closeAllDropdown(); return; }
    const { start, end } = getTextareaSelectionInContent();
    if (start === end) return;

    const selectedText = fileContent.substring(start, end);
    await navigator.clipboard.writeText(selectedText);
    closeAllDropdown();
  }

  async function handlePaste() {
    if (!textareaEl) return;
    try {
      const text = await navigator.clipboard.readText();
      if (multiCaretController.insert(text, null, true)) { closeAllDropdown(); return; }
      const { start, end } = getTextareaSelectionInContent();
      if (isRenderMode && isActiveDocumentRenderEnabled && shouldBlockPartialFencedCodeSelectionEdit(start, end)) {
        closeAllDropdown();
        return;
      }

      const activeSyntaxRange = markdownSyntaxEditRange && markdownSyntaxEditRange.tabId === activeTabId
        ? markdownSyntaxEditRange
        : null;
      const isPastingInSyntaxRange = Boolean(
        activeSyntaxRange
        && start >= activeSyntaxRange.start
        && end <= activeSyntaxRange.end
        && !text.includes('\n')
        && !text.includes('\r')
      );
      const edit = isPastingInSyntaxRange
        ? {
            content: fileContent.slice(0, start) + text + fileContent.slice(end),
            selection: { start: start + text.length, end: start + text.length }
          }
        : getRenderSelectionEdit(fileContent, { start, end }, text);
      if (isPastingInSyntaxRange && activeSyntaxRange && activeSyntaxRange.mode === 'link-url') {
        markdownSyntaxEditRange = { ...activeSyntaxRange, end: activeSyntaxRange.end + text.length - (end - start) };
      } else {
        markdownSyntaxEditRange = null;
      }
      commitManualEditorEdit(edit.content, edit.selection);

      closeAllDropdown();
    } catch (err) {
      console.error(err);
    }
  }

  function handleDelete() {
    if (!textareaEl) return;
    if (multiCaretController.delete(1)) { closeAllDropdown(); return; }
    const { start, end } = getTextareaSelectionInContent();
    if (isRenderMode && isActiveDocumentRenderEnabled) {
      const blocksProtectedBoundary = start === end && fencedCodeBlocks.some((block) => (
        block.openingLineStart === start || block.closingLineEnd === start || block.closingBoundaryStart === start
        || getPreviousLineBounds(fileContent, block.openingLineStart)?.end === start
      ));
      if (blocksProtectedBoundary || shouldBlockPartialFencedCodeSelectionEdit(start, end)) {
        closeAllDropdown();
        return;
      }
    }

    if (start === end) {
      const range = getMultiCaretDeletion({ anchor: start, head: start }, 1, false);
      if (range) {
        const rawEdit = getRenderSelectionEdit(fileContent, range, '', false);
        const edit = applyRenderOrderedListSync(fileContent, rawEdit, 'deleteContentForward') ?? rawEdit;
        commitManualEditorEdit(edit.content, edit.selection);
      }
    } else {
      const rawEdit = getRenderSelectionEdit(fileContent, { start, end }, '');
      const edit = applyRenderOrderedListSync(fileContent, rawEdit, 'deleteContentForward') ?? rawEdit;
      commitManualEditorEdit(edit.content, edit.selection);
    }

    closeAllDropdown();
  }

  function handleSelectAll() {
    multiCaretController.clear();
    closeActiveUndoGroup();
    if (textareaEl) {
      textareaEl.focus();
      textareaEl.select();
      updateCursorPosition();
    }
    closeAllDropdown();
  }

  let wheelDebug = $state<string>("N/A");

  // 마우스 가로 휠 및 Shift + 마우스 세로 휠 가로 스크롤 지원
  function handleWheel(e: WheelEvent) {
    if (!textareaEl) return;

    wheelDebug = `dX:${e.deltaX.toFixed(0)}, dY:${e.deltaY.toFixed(0)}, shift:${e.shiftKey}`;

    if (isRenderMode && isEnhancedDocumentWithinBudget) {
      if (!editorViewportEl) return;
      const renderScrollDelta = getRenderWheelScrollDelta({
        deltaMode: e.deltaMode,
        deltaY: e.deltaY,
        lineHeight: measuredLineHeight,
        pageHeight: editorViewportEl.clientHeight,
        shiftKey: e.shiftKey
      });
      if (renderScrollDelta === 0) return;

      editorViewportEl.scrollTop += renderScrollDelta;
      updateActiveTab({ scrollTop: editorViewportEl.scrollTop });
      e.preventDefault();
      return;
    }

    // deltaX가 존재하면 가로 휠 입력이 있는 것임 (macOS 및 일반 브라우저 환경 등)
    if (e.deltaX !== 0) {
      // 일반 브라우저 환경에서 가로 휠 동작 시 스크롤 속도를 보정하기 위해 배율(x3) 적용
      textareaEl.scrollLeft += e.deltaX * 3;
      updateActiveTab({ scrollLeft: textareaEl.scrollLeft });
      e.preventDefault();
    }
    // Shift 키를 누르고 세로 휠을 돌릴 때 가로 스크롤 매핑
    else if (e.shiftKey && e.deltaY !== 0) {
      textareaEl.scrollLeft += e.deltaY;
      updateActiveTab({ scrollLeft: textareaEl.scrollLeft });
      e.preventDefault();
    }
  }

  // 스크롤 갱신 핸들러
  function handleScroll(e: Event) {
    if (isRenderMode && isEnhancedDocumentWithinBudget) return;
    const target = e.target as HTMLTextAreaElement;
    updateActiveTab({ scrollTop: target.scrollTop, scrollLeft: target.scrollLeft });
    syncSteadyEditorCaretPosition();
  }

  function handleEditorViewportScroll(e: Event) {
    if (!isRenderMode || !isEnhancedDocumentWithinBudget) return;
    const target = e.target as HTMLDivElement;
    updateActiveTab({ scrollTop: target.scrollTop, scrollLeft: target.scrollLeft });
    syncSteadyEditorCaretPosition();
  }

  function cancelPendingRenderCaretReveal() {
    if (isRenderMode && isEnhancedDocumentWithinBudget) {
      renderViewportController?.cancelCaretReveal();
    }
  }

  $effect(() => {
    const viewport = editorViewportEl;
    if (!viewport) return;

    viewport.addEventListener('pointerdown', cancelPendingRenderCaretReveal);
    // 표 셀 위의 휠은 원문 textarea를 거치지 않으므로 뷰포트에서 함께 처리한다.
    viewport.addEventListener('wheel', cancelPendingRenderCaretReveal, { capture: true, passive: true });
    return () => {
      viewport.removeEventListener('pointerdown', cancelPendingRenderCaretReveal);
      viewport.removeEventListener('wheel', cancelPendingRenderCaretReveal, true);
    };
  });

  // passive: false 리스너로 등록하여 preventDefault() 오동작 차단 및 Rust 네이티브 가로 휠 이벤트 통합
  $effect(() => {
    if (!textareaEl) return;

    const onWheelNative = (e: WheelEvent) => {
      handleWheel(e);
    };

    textareaEl.addEventListener('wheel', onWheelNative, { passive: false });

    // Windows WebView2에서는 가로 휠 조작 시 브라우저 내 wheel 이벤트의 deltaX가 아예 0이 되는 버그가 있습니다.
    // 이를 우회하기 위해 Rust 백엔드에서 WM_MOUSEHWHEEL 메시지를 후킹하여 가로 휠 델타를 직접 수신받습니다.
    const unlistenPromise = hasTauriRuntime()
      ? desktopWindows.current().listen<number>("native-horizontal-wheel", (event: TauriEvent<number>) => {
          if (!textareaEl) return;
          if (isRenderMode && isEnhancedDocumentWithinBudget) return;
          const delta = event.payload;
          // OS의 delta 값(보통 120 또는 -120)을 받아 가로 스크롤에 직접 반영
          // 윈도우 OS의 가로 스크롤 한 틱 단위가 대개 120이므로, 120px 만큼 스크롤됩니다.
          textareaEl.scrollLeft += delta;
          updateActiveTab({
            scrollTop: textareaEl.scrollTop,
            scrollLeft: textareaEl.scrollLeft
          });

          // 디버그 텍스트 갱신
          wheelDebug = `Native dX: ${delta}`;
        })
      : null;

    return () => {
      if (textareaEl) {
        textareaEl.removeEventListener('wheel', onWheelNative);
      }
      unlistenPromise?.then((unlisten: UnlistenFn) => unlisten());
    };
  });

  // 글로벌 키보드 단축키 감지
  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape' && multiCaret && !isComposingEditorText) multiCaretController.clear();
    if (isAboutDialogOpen) return;

    const key = e.key.toLowerCase();

    if (!isSettingsWindow && !e.altKey && !e.isComposing && (e.ctrlKey || e.metaKey) && key === 'f') {
      e.preventDefault();
      void openDocumentSearch();
    } else if (!isSettingsWindow && e.key === 'F3' && !e.isComposing) {
      e.preventDefault();
      if (!isSearchOpen) void openDocumentSearch();
      else moveDocumentSearch(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape' && isSearchOpen) {
      e.preventDefault();
      if (searchPanel?.isReplacePopupOpen()) searchPanel.closeReplacePopup(true);
      else closeDocumentSearch();
    } else if (e.target instanceof HTMLElement && e.target.closest('.document-search, .document-search-replace-popup')) {
      // Svelte 위임 이벤트와 window 리스너의 순서와 관계없이 검색어 편집을 본문 명령에서 분리한다.
      return;
    } else if (e.key === 'Escape') {
      closeAllDropdown();
      const transfer = getActiveOutgoingTabTransfer();
      if (pendingPointerTabDrag || transfer) e.preventDefault();
      pendingPointerTabDrag = null;
      draggedTabId = null;
      foreignTabDragTransferId = null;
      tabDragPreview = null;
      if (transfer) {
        transfer.handledInCurrentWindow = true;
        cleanupOutgoingTabTransfer(transfer);
      }
      clearTabDropTarget();
    } else if (!isSettingsWindow && e.ctrlKey && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        performRedo();
      } else {
        performUndo();
      }
    } else if (!isSettingsWindow && e.ctrlKey && key === 'y') {
      e.preventDefault();
      performRedo();
    } else if (
      !isSettingsWindow
      && e.ctrlKey
      && !e.shiftKey
      && !e.altKey
      && !e.metaKey
      && !e.isComposing
      && key === 'd'
    ) {
      if (duplicateEditorSelectionOrLine()) e.preventDefault();
    } else if (!isSettingsWindow && !e.isComposing && applyEditorTextFormattingShortcut(e)) {
      e.preventDefault();
    } else if (e.ctrlKey && key === 'n') {
      e.preventDefault();
      handleNewFile();
    } else if (e.ctrlKey && key === 'o') {
      e.preventDefault();
      handleOpenFile();
    } else if (e.ctrlKey && !e.shiftKey && key === 's') {
      e.preventDefault();
      handleSaveFile();
    } else if (e.ctrlKey && e.shiftKey && key === 's') {
      e.preventDefault();
      handleSaveAsFile();
    } else if (e.ctrlKey && key === 'w') {
      e.preventDefault();
      handleCloseTab(activeTabId);
    } else if (e.key === 'F5') {
      e.preventDefault();
      insertDateTime();
    }
  }

  const depthColorCount = 5;
  const keyDepthColorCount = 3;

  function getMarkdownHeadingLineStyle(level: MarkdownHeadingLevel | undefined): string {
    if (!level) return '';
    const style = markdownRenderSettings.headings[level];
    return `--markdown-heading-size: ${style.sizePercent}%; --markdown-heading-weight: ${style.fontWeight};`;
  }

  function getTokenClass(token: Token): string {
    const classes = [`hl-${token.type}`];
    if (token.hiddenSyntax) {
      classes.push('hl-syntax-hidden');
    }
    if (token.type === 'boolean') {
      if (token.text === 'true') {
        classes.push('hl-boolean-true');
      } else if (token.text === 'false') {
        classes.push('hl-boolean-false');
      }
    }
    if (token.type === 'checkbox' && token.text === '[V]') {
      classes.push('hl-checkbox-checked');
    }
    if (token.type === 'keyword') {
      const normalized = (token.text || '').trim().toLowerCase();
      if (normalized) classes.push(`hl-keyword-${normalized}`);
    }
    if (token.type === 'key') {
      classes.push(`hl-key-depth-${(token.depth ?? 0) % keyDepthColorCount}`);
    } else if (token.depth !== undefined) {
      classes.push(`hl-depth-${token.depth % depthColorCount}`);
    }
    return classes.join(' ');
  }

  let inlineColorPickerEl = $state<HTMLInputElement | null>(null);
  let inlineColorPickerValue = $state<string>('#000000');
  let pendingInlineColorReplacement = $state<{ start: number; end: number } | null>(null);
  let pendingInlineColorEditBefore = $state<EditorSnapshot | null>(null);
  let suppressNextEditorClickAfterRenderAction = false;
  let pendingRenderCaretPointerDown: { pointerId: number; x: number; y: number; moved: boolean; anchor?: number } | null = null;
  const parkedInlineColorPickerPosition = { left: -10000, top: -10000 };
  let inlineColorPickerPosition = $state<{ left: number; top: number }>({ ...parkedInlineColorPickerPosition });
  type DataBooleanValue = 'true' | 'false';
  interface DataBooleanRange {
    start: number;
    end: number;
    value: DataBooleanValue;
  }
  interface RenderCheckboxRange {
    start: number;
    end: number;
    checked: boolean;
  }

  function hasWhitespaceWordBoundary(text: string, start: number, end: number): boolean {
    const previousChar = text[start - 1];
    const nextChar = text[end];

    return (!previousChar || /\s/.test(previousChar)) && (!nextChar || /\s/.test(nextChar));
  }

  function setInlineColorPickerPosition(position: { left: number; top: number }) {
    inlineColorPickerPosition = position;
    if (!inlineColorPickerEl) return;
    inlineColorPickerEl.style.left = `${position.left}px`;
    inlineColorPickerEl.style.top = `${position.top}px`;
  }

  function parkInlineColorPickerAnchor() {
    setInlineColorPickerPosition({ ...parkedInlineColorPickerPosition });
  }

  function clearInlineColorPickerState() {
    pendingInlineColorReplacement = null;
    pendingInlineColorEditBefore = null;
    parkInlineColorPickerAnchor();
  }

  function reconcileInlineColorPickerState() {
    if (!pendingInlineColorReplacement) return;
    const { start, end } = pendingInlineColorReplacement;
    const currentValue = fileContent.slice(start, end);

    if (normalizeHexColor(currentValue) === null) {
      clearInlineColorPickerState();
    }
  }

  function findColorCodeNearOffset(
    text: string,
    offset: number,
    requireCaretInside: boolean
  ): { start: number; end: number; value: string } | null {
    const colorCodeLength = 7;
    const maxStart = Math.min(
      offset - (requireCaretInside ? 1 : 0),
      text.length - colorCodeLength
    );
    const minStart = Math.max(0, offset - colorCodeLength + 1);

    for (let start = minStart; start <= maxStart; start++) {
      const end = start + colorCodeLength;
      const value = text.slice(start, end);
      if (normalizeHexColor(value) === null) continue;
      if (!hasWhitespaceWordBoundary(text, start, end)) continue;
      if (requireCaretInside ? offset > start && offset < end : offset >= start && offset < end) {
        return { start, end, value };
      }
    }

    return null;
  }

  function findColorCodeAtOffset(text: string, offset: number): { start: number; end: number; value: string } | null {
    return findColorCodeNearOffset(text, offset, false);
  }

  function findColorCodeAtCaretOffset(text: string, offset: number): { start: number; end: number; value: string } | null {
    return findColorCodeNearOffset(text, offset, true);
  }

  function updateEditorCaretColor(offset: number) {
    const activeColor = isRenderMode && isActiveDocumentRenderEnabled ? findColorCodeAtCaretOffset(fileContent, offset) : null;
    editorCaretColor = activeColor
      ? getReadableTextColor(activeColor.value)
      : 'var(--color-caret, var(--color-render-text))';
  }

  function getColorTokenElement(range: { start: number; end: number }) {
    if (!isBrowser) return null;
    return document.querySelector(
      `.hl-color[data-color-start="${range.start}"][data-color-end="${range.end}"]`
    ) as HTMLElement | null;
  }

  function getDataBooleanValue(text: string): DataBooleanValue | null {
    return text === 'true' || text === 'false' ? text : null;
  }

  function getRenderedLineElementAtPoint(clientY: number): HTMLElement | null {
    if (!shouldRenderHighlightLayer || !isBrowser || !editorViewportEl || measuredLineHeight <= 0) return null;

    const lineElements = editorViewportEl.querySelectorAll<HTMLElement>('.backdrop-line');
    let nearestLine: HTMLElement | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;

    for (const lineElement of lineElements) {
      const rect = lineElement.getBoundingClientRect();
      if (clientY >= rect.top && clientY < rect.bottom) return lineElement;

      const distance = clientY < rect.top ? rect.top - clientY : clientY - rect.bottom;
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestLine = lineElement;
      }
    }

    return nearestLine;
  }



  function getRenderedCaretRectAtBoundary(
    boundary: RenderedTextBoundary
  ): DOMRect | null {
    const range = document.createRange();
    range.setStart(boundary.node, boundary.offset);
    range.collapse(true);
    let rect: DOMRect | null = range.getClientRects()[0] ?? null;
    if (rect && rect.height <= 0) rect = null;

    if (boundary.offset < boundary.node.data.length) {
      range.setEnd(boundary.node, boundary.offset + 1);
      const nextRect = range.getClientRects()[0];
      // 접힌 범위가 자동 줄바꿈 앞줄 끝을 가리키면 실제 다음 글자의 줄 시작을 사용한다.
      if (nextRect && nextRect.height > 0 && (!rect || nextRect.top > rect.top + 0.5)) {
        rect = nextRect;
      }
    } else if (!rect && boundary.offset > 0) {
      range.setStart(boundary.node, boundary.offset - 1);
      range.setEnd(boundary.node, boundary.offset);
      const rects = range.getClientRects();
      const previousRect = rects[rects.length - 1];
      if (previousRect && previousRect.height > 0) {
        rect = new DOMRect(previousRect.right, previousRect.top, 0, previousRect.height);
      }
    }

    if (!rect) return null;

    return new DOMRect(
      rect.left,
      rect.top,
      1,
      rect.height
    );
  }



  function getRenderedCaretRectFromLineText(
    lineElement: HTMLElement,
    lineText: string,
    offsetInLine: number
  ): DOMRect | null {
    const lineContent = lineElement.querySelector<HTMLElement>('.line-content');
    if (!lineContent) return null;

    const getEmptyLineRect = () => {
      const lineRect = lineElement.getBoundingClientRect();
      const lineContentRect = lineContent.getBoundingClientRect();
      const lineContentStyle = getComputedStyle(lineContent);
      const paddingLeft = Number.parseFloat(lineContentStyle.paddingLeft) || 0;
      return new DOMRect(
        lineContentRect.width > 0 ? lineContentRect.left + paddingLeft : lineRect.left + getEditorTextPaddingLeft(),
        lineRect.top,
        1,
        Math.max(lineRect.height, measuredLineHeight)
      );
    };

    const targetOffset = clamp(offsetInLine, 0, lineText.length);
    const lineStart = lineStartOffsets[Number(lineElement.dataset.lineIndex)] ?? 0;
    if (prettyPrintCaretAffinity?.content === fileContent
      && prettyPrintCaretAffinity.offset === lineStart + targetOffset) {
      const row = lineContent.querySelector<HTMLElement>(
        `.pretty-print-row[data-source-start="${prettyPrintCaretAffinity.rowStart}"]`
      );
      if (row) {
        const boundary = getTextNodeBoundary(row, prettyPrintCaretAffinity.offset - prettyPrintCaretAffinity.rowStart);
        if (boundary) return getRenderedCaretRectAtBoundary(boundary);
      }
    }
    const listBody = lineContent.querySelector<HTMLElement>('.list-item-body');
    const listBodyStart = Number(lineContent.dataset.listBodyStart);
    if (listBody && Number.isFinite(listBodyStart)) {
      const bodyLength = Math.max(0, lineText.length - listBodyStart);
      const bodyOffset = clamp(targetOffset - listBodyStart, 0, bodyLength);
      if (bodyLength === 0) {
        const bodyRect = listBody.getBoundingClientRect();
        return new DOMRect(bodyRect.left, bodyRect.top, 1, bodyRect.height);
      }

      const boundary = createRenderedTextBoundaryIndex(listBody, bodyLength, true).getBoundary(bodyOffset, true);
      if (boundary) return getRenderedCaretRectAtBoundary(boundary);
      const bodyRect = listBody.getBoundingClientRect();
      return new DOMRect(bodyRect.left, bodyRect.top, 1, Math.max(bodyRect.height, measuredLineHeight));
    }
    if (lineText.length === 0) {
      return getEmptyLineRect();
    }

    const boundary = createRenderedTextBoundaryIndex(lineContent, lineText.length, true).getBoundary(targetOffset, true);
    return boundary ? getRenderedCaretRectAtBoundary(boundary) : getEmptyLineRect();
  }

  function getRenderedLineTextOffsetAtPoint(
    lineElement: HTMLElement,
    lineText: string,
    clientX: number,
    clientY: number,
    keyboard = false
  ): number {
    if (lineText.length === 0) return 0;
    const lineContent = lineElement.querySelector<HTMLElement>('.line-content');
    if (!lineContent) return 0;
    const prettyRows = lineContent.querySelectorAll<HTMLElement>('.pretty-print-row');
    if (prettyRows.length) {
      let closest = prettyRows[0];
      let distance = Number.POSITIVE_INFINITY;
      for (const row of prettyRows) {
        const rect = row.getBoundingClientRect();
        const current = Math.max(rect.top - clientY, clientY - rect.bottom, 0);
        if (current < distance) { closest = row; distance = current; }
      }
      const rowStart = Number(closest.dataset.sourceStart);
      const rowEnd = Number(closest.dataset.sourceEnd);
      const lineStart = lineStartOffsets[Number(lineElement.dataset.lineIndex)] ?? 0;
      const maximum = rowEnd - rowStart;
      const firstBoundary = getTextNodeBoundary(closest, 0, true);
      const firstCaret = firstBoundary ? getRenderedCaretRectAtBoundary(firstBoundary) : null;
      // 표시용 들여쓰기 여백은 첫 문자 앞이다. 일부 글꼴의 기본 판정은 첫 문자 뒤를 준다.
      // 자동 줄바꿈된 다음 행은 별도 위치를 가지므로 첫 표시 행에서만 이 경계를 적용한다.
      const inLeadingPadding = firstCaret && clientX <= firstCaret.left && clientY <= firstCaret.bottom;
      const native = inLeadingPadding ? 0
        : getNativeCaretTextOffsetAtPoint(closest, maximum, clientX, clientY, textareaEl);
      const offset = native ?? findClosestRenderedTextOffset(maximum, clientX, clientY,
        Math.max(liveEditorViewportWidth, 1), offset => {
          const boundary = getTextNodeBoundary(closest, offset, true);
          return boundary ? getRenderedCaretRectAtBoundary(boundary) : null;
        });
      // 같은 원문 경계의 앞줄 끝/뒷줄 시작 중 실제로 선택한 표시 쪽을 기억한다.
      prettyPrintCaretAffinity = { content: fileContent, offset: rowStart + offset, rowStart };
      return rowStart - lineStart + offset;
    }
    const listBody = lineContent.querySelector<HTMLElement>('.list-item-body');
    const listBodyStart = Number(lineContent.dataset.listBodyStart);
    const pointRoot = listBody && Number.isFinite(listBodyStart) ? listBody : lineContent;
    const pointMaximum = listBody && Number.isFinite(listBodyStart)
      ? Math.max(0, lineText.length - listBodyStart)
      : lineText.length;
    const pointOffsetBase = listBody && Number.isFinite(listBodyStart) ? listBodyStart : 0;

    if (pointMaximum === 0) return pointOffsetBase;

    let boundaries: ReturnType<typeof createRenderedTextBoundaryIndex> | null = null;
    const getVisibleBoundaries = () => (boundaries ??= createRenderedTextBoundaryIndex(pointRoot, pointMaximum, true));

    const nativeOffset = getNativeCaretTextOffsetAtPoint(
      pointRoot,
      pointMaximum,
      clientX,
      clientY,
      textareaEl
    );
    // 목록의 표시 여백에서는 브라우저의 기본 위치 판정이 첫 글자 뒤를 줄 수 있다.
    const localOffset = nativeOffset !== null && !(listBody && clientX < listBody.getBoundingClientRect().left)
      ? nativeOffset
      : findClosestRenderedTextOffset(
        pointMaximum,
        clientX,
        clientY,
        Math.max(liveEditorViewportWidth, 1),
        (offset) => {
          const boundary = getVisibleBoundaries().getBoundary(offset, true);
          return boundary ? getRenderedCaretRectAtBoundary(boundary) : null;
        }
      );

    if (pointRoot.querySelector('.hl-syntax-hidden')) {
      const visibleBoundaries = getVisibleBoundaries();
      if (keyboard) {
        const firstBoundary = visibleBoundaries.getBoundary(0, true);
        const firstRect = firstBoundary ? getRenderedCaretRectAtBoundary(firstBoundary) : null;
        if (firstRect && clientY >= firstRect.top && clientY <= firstRect.bottom && clientX <= firstRect.left) {
          return pointOffsetBase;
        }
        const lastBoundary = visibleBoundaries.getBoundary(pointMaximum, true);
        const lastRect = lastBoundary ? getRenderedCaretRectAtBoundary(lastBoundary) : null;
        if (lastRect && clientY >= lastRect.top && clientY <= lastRect.bottom && clientX >= lastRect.right) {
          return pointOffsetBase + pointMaximum;
        }
      }
      const lineIndex = Number(lineElement.dataset.lineIndex);
      const lineStart = Number.isFinite(lineIndex) ? (lineStartOffsets[lineIndex] ?? 0) : 0;
      const offsetInLine = pointOffsetBase + localOffset;
      const codeRange = getRenderEditModel(lineStart)?.index.mapped.inlineCodeRanges?.find(range =>
        offsetInLine > range.start && offsetInLine < range.end);
      if (codeRange) {
        const boundary = visibleBoundaries.getBoundary(localOffset, true);
        const codeElement = boundary?.node.parentElement?.closest<HTMLElement>('.hl-code');
        if (codeElement) {
          const rects = Array.from(codeElement.getClientRects());
          const first = rects[0];
          const last = rects.at(-1);
          if (first && clientY >= first.top && clientY <= first.bottom
            && (keyboard ? clientX <= first.left : clientX < first.left)) {
            return codeRange.start;
          }
          if (last && clientY >= last.top && clientY <= last.bottom
            && (keyboard ? clientX >= last.right : clientX > last.right)) {
            return codeRange.end;
          }
        }
      }
    }

    return pointOffsetBase + localOffset;
  }

  function getRenderedCaretRectForOffset(offset: number): DOMRect | null {
    if (!isBrowser || !editorViewportEl || !shouldRenderHighlightLayer) return null;

    const lineIndex = findLineIndexForOffset(offset);
    const table = markdownTableByLine.get(lineIndex);
    if (table) {
      const root = getMarkdownTableRoot(table);
      if (!root) return null;
      if (offset === table.start || offset === table.end) return getMarkdownTableBoundaryRect(root, offset === table.start);
      const cell = getMarkdownTableCaretIndex(table).cellAt(offset);
      const input = cell && getMarkdownTableInput(table, cell.row, cell.column);
      if (!cell || !input) return null;
      const geometry = createTextareaGeometry(input);
      try { return geometry.rectAt(cell.offset); }
      finally { geometry.dispose(); }
    }
    const rich = markdownRichByLine.get(lineIndex);
    if (rich) {
      const root = getRichRoot(offset);
      if (!root) return null;
      const local = offset - rich.start;
      const boundary = getRichTextBoundary(root, local);
      if (!boundary) return null;
      const rect = getRenderedCaretRectAtBoundary(boundary);
      if (!rect || boundary.source === local) return rect;

      const codeRange = getRenderEditModel(offset)?.index.mapped.inlineCodeRanges?.find(range =>
        (local === range.start || local === range.end) && boundary.source > range.start && boundary.source < range.end);
      const code = codeRange && boundary.node.parentElement?.closest('code');
      if (!code) return rect;
      const rects = Array.from(code.getClientRects());
      const opening = local === codeRange.start;
      const edge = opening ? rects[0] : rects.at(-1);
      return edge ? new DOMRect(opening ? edge.left : edge.right, rect.top, rect.width, rect.height) : rect;
    }

    if (lineIndex < startLine || lineIndex > endLine) return null;

    const lineElement = document.querySelector(
      `.backdrop-line[data-line-index="${lineIndex}"]`
    ) as HTMLElement | null;
    if (!lineElement) return null;
    if (offset === getFencedCodeBoundary(lineIndex)) {
      const rect = lineElement.getBoundingClientRect();
      return new DOMRect(rect.left, rect.top, 1, rect.height);
    }

    const lineStart = lineStartOffsets[lineIndex] ?? 0;
    const lineText = getLineTextForLayout(fileContent, lineStartOffsets, lineIndex);
    const lineEnd = lineStart + lineText.length;
    const offsetInLine = clamp(offset - lineStart, 0, lineEnd - lineStart);
    return getRenderedCaretRectFromLineText(lineElement, lineText, offsetInLine);
  }

  function getInlineCodeDelimiterCaretOffsetAtPoint(
    lineElement: HTMLElement,
    clientX: number,
    clientY: number
  ): number | null {
    const lineContent = lineElement.querySelector<HTMLElement>('.line-content');
    if (!lineContent) return null;

    const hiddenSyntaxElements = lineElement.querySelectorAll<HTMLElement>('.hl-syntax-hidden');
    for (const element of hiddenSyntaxElements) {
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
        continue;
      }

      const codeElement = element.parentElement;
      if (!codeElement?.classList.contains('hl-code')) continue;

      const delimiters = Array.from(codeElement.children)
        .filter((child): child is HTMLElement => child instanceof HTMLElement && child.classList.contains('hl-syntax-hidden'));
      if (delimiters[0] !== element && delimiters[delimiters.length - 1] !== element) continue;

      const prefixRange = document.createRange();
      prefixRange.selectNodeContents(lineContent);
      prefixRange.setEndBefore(element);
      const delimiterStart = prefixRange.toString().length;
      return delimiters[0] === element
        ? delimiterStart + (element.textContent?.length ?? 0)
        : delimiterStart;
    }

    return null;
  }

  function getHiddenHeadingMarkerCaretOffsetAtPoint(
    lineElement: HTMLElement,
    clientX: number,
    clientY: number
  ): number | null {
    const marker = lineElement.querySelector<HTMLElement>('.hl-heading-marker.hl-syntax-hidden');
    if (!marker) return null;
    const rect = marker.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
      return null;
    }
    const end = Number(marker.dataset.tokenEnd);
    return Number.isFinite(end) ? end : null;
  }

  function getRenderedCaretOffsetAtPoint(clientX: number, clientY: number,
    lineElement = getRenderedLineElementAtPoint(clientY), keyboard = false): number | null {
    if (!lineElement) return null;

    const lineIndex = Number(lineElement.dataset.lineIndex);
    if (!Number.isFinite(lineIndex)) return null;

    const rich = markdownRichByLine.get(lineIndex);
    if (rich) {
      const offset = getRichTextOffsetAtPoint(lineElement, clientX, clientY, getRenderedCaretRectAtBoundary, textareaEl);
      if (keyboard && offset !== null) {
        const codeRange = getRenderEditModel(rich.start)?.index.mapped.inlineCodeRanges?.find(range =>
          offset > range.start && offset < range.end);
        const boundary = codeRange && getRichTextBoundary(lineElement, offset);
        const code = boundary && boundary.node.parentElement?.closest('code');
        if (code && codeRange) {
          const rects = Array.from(code.getClientRects());
          const first = rects[0];
          const last = rects.at(-1);
          if (first && clientY >= first.top && clientY <= first.bottom && clientX <= first.left) return rich.start + codeRange.start;
          if (last && clientY >= last.top && clientY <= last.bottom && clientX >= last.right) return rich.start + codeRange.end;
        }
      }
      return offset === null ? rich.start : rich.start + offset;
    }

    const fenceBoundary = getFencedCodeBoundary(lineIndex);
    if (fenceBoundary !== undefined) return fenceBoundary;
    const lineStart = lineStartOffsets[lineIndex] ?? 0;
    const lineText = getLineTextForLayout(fileContent, lineStartOffsets, lineIndex);
    const headingMarkerOffset = getHiddenHeadingMarkerCaretOffsetAtPoint(lineElement, clientX, clientY);
    if (headingMarkerOffset !== null) return headingMarkerOffset;
    const inlineCodeDelimiterOffset = getInlineCodeDelimiterCaretOffsetAtPoint(lineElement, clientX, clientY);
    if (inlineCodeDelimiterOffset !== null) return lineStart + inlineCodeDelimiterOffset;

    const offsetInLine = getRenderedLineTextOffsetAtPoint(lineElement, lineText, clientX, clientY, keyboard);
    return lineStart + offsetInLine;
  }

  let prettyPrintNavigationX: number | null = null;
  let prettyPrintNavigationOffset: number | null = null;
  let prettyPrintCaretAffinity: { content: string; offset: number; rowStart: number } | null = null;

  function createRenderedNavigationGeometry(): CaretGeometry {
    const tables = new Map<MarkdownTableBlock, CaretGeometry>();
    function getTableGeometry(table: MarkdownTableBlock, root: HTMLElement) {
      let geometry = tables.get(table);
      if (!geometry) {
        geometry = createMarkdownTableGeometry(table, root);
        tables.set(table, geometry);
      }
      return geometry;
    }
    return {
      rectAt(offset) {
        const table = markdownTableByLine.get(findLineIndexForOffset(offset));
        const root = table && getMarkdownTableRoot(table);
        return table && root ? getTableGeometry(table, root).rectAt(offset) : getRenderedCaretRectForOffset(offset);
      },
      offsetAt(x, y) {
        const line = getRenderedLineElementAtPoint(y);
        const table = line && markdownTableByLine.get(Number(line.dataset.lineIndex));
        return table && line ? getTableGeometry(table, line).offsetAt(x, y) : getRenderedCaretOffsetAtPoint(x, y, line, true);
      },
      dispose() {
        for (const geometry of tables.values()) geometry.dispose();
      }
    };
  }

  function getRenderedRowNavigationTarget(event: KeyboardEvent, offset: number): number | null {
    const vertical = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(event.key);
    if (!vertical && event.key !== 'Shift') prettyPrintNavigationX = null;
    if ((!vertical && event.key !== 'Home' && event.key !== 'End')
      || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || isComposingEditorText
      || !editorViewportEl || !shouldRenderHighlightLayer) return null;
    const geometry = createRenderedNavigationGeometry();
    try {
      const caret = geometry.rectAt(offset);
      if (!caret) return null;
      const viewport = editorViewportEl.getBoundingClientRect();
      const direction = ['ArrowUp', 'PageUp', 'Home'].includes(event.key) ? -1 : 1;
      if (vertical && (prettyPrintNavigationX === null || prettyPrintNavigationOffset !== offset)) {
        prettyPrintNavigationX = caret.left;
      }
      const x = prettyPrintNavigationX ?? caret.left;
      const rowBoundary = (raw: number, movement: -1 | 1) => {
        const safe = getSafeRenderedCaretOffset(raw, movement);
        return !event.shiftKey && getFenceInteriorDirection(safe) !== undefined ? null : safe;
      };
      let target = vertical && !event.key.startsWith('Page')
        ? adjacentVisualRow(geometry, offset, x, direction, rowBoundary,
            Math.max(editorViewportEl.clientHeight, measuredLineHeight * 3))
        : vertical ? geometry.offsetAt(x, caret.top + caret.height / 2
            + direction * Math.max(measuredLineHeight, editorViewportEl.clientHeight - measuredLineHeight))
          : null;
      if (target === null) {
        const edge = geometry.offsetAt(direction < 0 ? viewport.left : viewport.right, caret.top + caret.height / 2);
        target = edge === null ? offset : getSafeRenderedCaretOffset(edge, direction);
        if (vertical && (target - offset) * direction < 0) target = offset;
      }
      if (!event.shiftKey) target = getEditableRenderedCaretOffset(target, direction) ?? offset;
      prettyPrintNavigationOffset = target;
      return target;
    } finally { geometry.dispose(); }
  }

  function handlePrettyPrintNavigation(event: KeyboardEvent): boolean {
    const caret = selectionCaret(getTextareaSelectionInContent());
    const target = getRenderedRowNavigationTarget(event, caret.head);
    if (target === null) return false;
    event.preventDefault();
    setRenderedKeyboardSelection(event.shiftKey ? caret.anchor : target, target);
    return true;
  }

  function navigateMarkdownTableCell(event: KeyboardEvent, block: MarkdownTableBlock,
    cell: TableCellSelection, input: HTMLTextAreaElement): boolean {
    if (event.ctrlKey || event.altKey || event.metaKey || !event.key.startsWith('Arrow')) return false;
    const selection = getMarkdownTableSourceSelection(block, cell);
    const caret = selectionCaret(selection);
    const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
    if (horizontal) prettyPrintNavigationX = null;
    const target = horizontal
      ? getHorizontalNavigationTarget(selection, event.key === 'ArrowLeft' ? -1 : 1, event.shiftKey)
      : getRenderedRowNavigationTarget(event, caret.head);
    if (target === null) return false;
    event.preventDefault();
    event.stopPropagation();
    closeActiveUndoGroup();
    const anchor = event.shiftKey ? caret.anchor : target;
    const offsets = block.cells[cell.row]?.[cell.column]?.offsets;
    const { start, end, direction } = caretSelection({ anchor, head: target });
    const localStart = offsets?.indexOf(start) ?? -1;
    const localEnd = offsets?.indexOf(end) ?? -1;
    if (localStart >= 0 && localEnd >= 0 && target !== block.start && target !== block.end) {
      input.setSelectionRange(localStart, localEnd, direction ?? 'forward');
      updateMarkdownTableSelection(block, { ...cell, start: localStart, end: localEnd, direction });
      revealKeyboardSelectionHead(target);
    } else {
      setRenderedKeyboardSelection(anchor, target, true);
    }
    return true;
  }

  function findRenderedTokenElementAtPoint(
    clientX: number,
    clientY: number,
    selector: string
  ): HTMLElement | null {
    const lineElement = getRenderedLineElementAtPoint(clientY);
    if (!lineElement) return null;

    const elements = lineElement.querySelectorAll<HTMLElement>(selector);
    for (const element of elements) {
      const rect = element.getBoundingClientRect();
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        return element;
      }
    }

    return null;
  }

  function findDataBooleanAtPoint(clientX: number, clientY: number): DataBooleanRange | null {
    if (!isBrowser || !isRenderMode || !isActiveDocumentRenderEnabled || !isActiveDocumentEditEnabled) return null;
    const element = findRenderedTokenElementAtPoint(
      clientX,
      clientY,
      '.hl-boolean[data-boolean-start][data-boolean-end]'
    );
    if (!element) return null;

    const start = Number(element.dataset.booleanStart);
    const end = Number(element.dataset.booleanEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;

    const value = getDataBooleanValue(fileContent.slice(start, end))
      ?? getDataBooleanValue(element.dataset.booleanValue || '');
    if (!value) return null;

    return { start, end, value };
  }

  function findRenderCheckboxAtPoint(clientX: number, clientY: number): RenderCheckboxRange | null {
    if (!isBrowser || !isRenderMode || !isActiveDocumentRenderEnabled || !isActiveDocumentEditEnabled) return null;
    const element = findRenderedTokenElementAtPoint(
      clientX,
      clientY,
      '.hl-checkbox[data-token-start][data-token-end], .hl-checkbox[data-rich-checkbox-start][data-rich-checkbox-end]'
    );
    if (!element) return null;

    let start = Number(element.dataset.tokenStart);
    let end = Number(element.dataset.tokenEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      const richBlockElement = element.closest<HTMLElement>('[data-markdown-rich]');
      const richStartLine = Number(richBlockElement?.dataset.markdownRich);
      const richBlock = Number.isFinite(richStartLine) ? markdownRichByLine.get(richStartLine) : undefined;
      const relativeStart = Number(element.dataset.richCheckboxStart);
      const relativeEnd = Number(element.dataset.richCheckboxEnd);
      if (!richBlock || !Number.isFinite(relativeStart) || !Number.isFinite(relativeEnd)) return null;
      start = richBlock.start + relativeStart;
      end = richBlock.start + relativeEnd;
    }

    const marker = fileContent.slice(start, end);
    if (marker !== '[]' && marker !== '[V]') return null;
    return { start, end, checked: marker === '[V]' };
  }

  function toggleRenderCheckbox(range: RenderCheckboxRange) {
    const nextMarker = range.checked ? '[]' : '[V]';
    const nextContent = `${fileContent.slice(0, range.start)}${nextMarker}${fileContent.slice(range.end)}`;
    const { start: selectionStart, end: selectionEnd } = getCurrentEditorSelection();
    const nextSelectionStart = adjustOffsetAfterReplacement(selectionStart, range, nextMarker.length);
    const nextSelectionEnd = adjustOffsetAfterReplacement(selectionEnd, range, nextMarker.length);

    commitRenderEditorEdit(nextContent, {
      start: nextSelectionStart,
      end: nextSelectionEnd
    });
  }

  function toggleDataBoolean(range: DataBooleanRange) {
    const nextValue = range.value === 'true' ? 'false' : 'true';
    const nextContent = `${fileContent.slice(0, range.start)}${nextValue}${fileContent.slice(range.end)}`;
    const { start: selectionStart, end: selectionEnd } = getCurrentEditorSelection();
    const nextSelectionStart = adjustOffsetAfterReplacement(selectionStart, range, nextValue.length);
    const nextSelectionEnd = adjustOffsetAfterReplacement(selectionEnd, range, nextValue.length);

    commitRenderEditorEdit(nextContent, {
      start: nextSelectionStart,
      end: nextSelectionEnd
    });
  }

  function adjustOffsetAfterReplacement(offset: number, range: { start: number; end: number }, replacementLength: number) {
    if (offset <= range.start) return offset;

    const replacedLength = range.end - range.start;
    const delta = replacementLength - replacedLength;
    if (offset >= range.end) return offset + delta;

    return range.start + Math.min(offset - range.start, replacementLength);
  }

  function findColorCodeAtPoint(clientX: number, clientY: number): { start: number; end: number; value: string } | null {
    if (!isBrowser || !isRenderMode || !isActiveDocumentRenderEnabled || !isActiveDocumentEditEnabled) return null;
    const element = findRenderedTokenElementAtPoint(
      clientX,
      clientY,
      '.hl-color[data-color-start][data-color-end]'
    );
    if (!element) return null;

    const start = Number(element.dataset.colorStart);
    const end = Number(element.dataset.colorEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;

    return {
      start,
      end,
      value: element.textContent || fileContent.slice(start, end)
    };
  }

  function clamp(value: number, min: number, max: number) {
    return Math.min(Math.max(value, min), max);
  }

  function positionInlineColorPicker(range: { start: number; end: number }) {
    if (!editorViewportEl) return;

    const tokenElement = getColorTokenElement(range);
    const viewportRect = editorViewportEl.getBoundingClientRect();
    const tokenRect = tokenElement?.getBoundingClientRect();
    const pickerAnchorSize = 1;
    const gap = 6;
    const margin = 8;

    if (!tokenRect) {
      setInlineColorPickerPosition({
        left: margin,
        top: editorViewportEl.scrollTop + margin
      });
      return;
    }

    const target = {
      left: tokenRect.left - viewportRect.left,
      top: tokenRect.top - viewportRect.top + editorViewportEl.scrollTop,
      width: tokenRect.width,
      height: tokenRect.height
    };
    const viewportWidth = Math.max(viewportRect.width, pickerAnchorSize + margin * 2);
    const viewportHeight = Math.max(viewportRect.height, pickerAnchorSize + margin * 2);
    const maxLeft = viewportWidth - pickerAnchorSize - margin;
    const minTop = editorViewportEl.scrollTop + margin;
    const maxTop = editorViewportEl.scrollTop + viewportHeight - pickerAnchorSize - margin;

    const candidates = [
      { left: target.left + target.width + gap, top: target.top + target.height / 2 },
      { left: target.left - gap, top: target.top + target.height / 2 },
      { left: target.left, top: target.top + target.height + gap },
      { left: target.left, top: target.top - gap }
    ].map((candidate) => ({
      left: clamp(candidate.left, margin, maxLeft),
      top: clamp(candidate.top, minTop, maxTop)
    }));

    const positioned = candidates[0];
    setInlineColorPickerPosition({
      left: positioned.left,
      top: positioned.top
    });
  }

  function openInlineColorPicker(range: { start: number; end: number; value: string }) {
    pendingInlineColorReplacement = { start: range.start, end: range.end };
    pendingInlineColorEditBefore = getCurrentEditorSnapshot();
    const nextValue = getColorInputValue(range.value);
    inlineColorPickerValue = nextValue;
    if (inlineColorPickerEl) {
      inlineColorPickerEl.value = nextValue;
    }
    positionInlineColorPicker(range);

    inlineColorPickerEl?.focus({ preventScroll: true });

    try {
      if (typeof inlineColorPickerEl?.showPicker === 'function') {
        inlineColorPickerEl.showPicker();
      } else {
        inlineColorPickerEl?.click();
      }
    } catch {
      inlineColorPickerEl?.click();
    }
  }

  function applyInlineColorPreview(start: number, end: number, nextValue: string) {
    const editedTabId = activeTabId;
    const activationGeneration = editorActivationGeneration;
    const beforeContent = fileContent;
    const nextContent = `${beforeContent.slice(0, start)}${nextValue}${beforeContent.slice(end)}`;
    const contentChange = getTextChange(beforeContent, nextContent);
    latestContentChange = contentChange;
    textOffsetIndex = createTextOffsetIndex(nextContent);
    characterCountCache.applyChange(activeTabId, beforeContent, nextContent, contentChange);
    inlineColorPickerValue = nextValue;
    pendingInlineColorReplacement = { start, end: start + nextValue.length };
    const nextFileName = filePath ? fileName : getFirstLineTitle(nextContent);
    updateActiveTab({
      fileName: nextFileName,
      fileContent: nextContent,
      isDirty: true,
      selectionStart: start,
      selectionEnd: start + nextValue.length
    });
    errorMsg = null;
    updateEditorCaretColor(caretOffset);
    setLastEditorSnapshot({
      content: nextContent,
      selection: {
        start,
        end: start + nextValue.length
      }
    });

    requestAnimationFrame(() => {
      if (
        !textareaEl
        || activeTabId !== editedTabId
        || editorActivationGeneration !== activationGeneration
      ) return;
      setTextareaSelectionFromContent(start, start + nextValue.length);
      updateCursorPosition();
      if (pendingInlineColorReplacement) {
        positionInlineColorPicker({ start, end: start + nextValue.length });
      }
    });
  }

  function finishInlineColorPickerEdit() {
    if (!pendingInlineColorReplacement || !pendingInlineColorEditBefore) return;

    const { start, end } = pendingInlineColorReplacement;
    const before = pendingInlineColorEditBefore;
    const after = {
      content: fileContent,
      selection: { start, end }
    };
    pendingInlineColorEditBefore = null;
    closeActiveUndoGroup();
    commitEditorEdit(before, after);
  }

  function handleEditorPointerDown(event: PointerEvent) {
    if (multiCaretController.pointerDown(event)) return;
    if (event.button === 0 && multiCaret) {
      // 클릭한 위치를 읽기 전에 화면 밖의 이전 주 캐럿으로 스크롤하지 않는다.
      multiCaretController.reset();
      multiCaret = null;
      closeActiveUndoGroup();
      syncCursorState(false);
    }
    // 너비 동기화가 스크롤 위치를 보정하기 전에 사용자가 누른 글자의 원문 위치를 확보한다.
    const richOffset = (event.target as Element).closest('[data-markdown-rich]')
      ? getRenderedCaretOffsetAtPoint(event.clientX, event.clientY) : null;
    syncInputWidthBeforeEditing();
    if (event.button === 0) {
      closeActiveUndoGroup();
      markdownHeadingReplacementCaret = null;
    }
    if (!isRenderMode || !isActiveDocumentRenderEnabled || !textareaEl || event.button !== 0) return;

    pendingRenderCaretPointerDown = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false
    };

    if (!isActiveDocumentEditEnabled) return;

    const checkboxRange = findRenderCheckboxAtPoint(event.clientX, event.clientY);
    if (checkboxRange) {
      pendingRenderCaretPointerDown = null;
      event.preventDefault();
      suppressNextEditorClickAfterRenderAction = true;
      textareaEl.focus({ preventScroll: true });
      clearInlineColorPickerState();
      toggleRenderCheckbox(checkboxRange);
      return;
    }

    const booleanRange = findDataBooleanAtPoint(event.clientX, event.clientY);
    if (booleanRange) {
      pendingRenderCaretPointerDown = null;
      event.preventDefault();
      suppressNextEditorClickAfterRenderAction = true;
      textareaEl.focus({ preventScroll: true });
      clearInlineColorPickerState();
      toggleDataBoolean(booleanRange);
      return;
    }

    const range = findColorCodeAtPoint(event.clientX, event.clientY);
    if (!range) {
      const offset = richOffset ?? getRenderedCaretOffsetAtPoint(event.clientX, event.clientY);
      if (offset === null) return;
      event.preventDefault();
      const selection = getCurrentEditorSelection();
      const anchor = event.shiftKey
        ? (textareaEl.selectionDirection === 'backward' ? selection.end : selection.start)
        : offset;
      pendingRenderCaretPointerDown.anchor = anchor;
      textareaEl.focus({ preventScroll: true });
      textareaEl.setPointerCapture(event.pointerId);
      setRenderPointerSelection(anchor, offset);
      return;
    }

    pendingRenderCaretPointerDown = null;
    event.preventDefault();
    suppressNextEditorClickAfterRenderAction = true;
    textareaEl.focus({ preventScroll: true });
    setTextareaSelectionFromContent(range.start, range.end);
    updateCursorPosition();
    openInlineColorPicker(range);
  }

  function placeRenderCaretAtPoint(clientX: number, clientY: number): boolean {
    if (!textareaEl || textareaEl.selectionStart !== textareaEl.selectionEnd) return false;

    const renderedCaretOffset = getRenderedCaretOffsetAtPoint(clientX, clientY);
    if (renderedCaretOffset === null) return false;

    setTextareaSelectionFromContent(renderedCaretOffset, renderedCaretOffset);
    updateCursorPosition();
    if (steadyEditorCaretVisible) {
      restartSteadyEditorCaretBlink();
    }
    return true;
  }

  function setRenderPointerSelection(anchor: number, offset: number, focusEditor = false) {
    if (!textareaEl) return;
    const { start, end, direction } = caretSelection({ anchor, head: offset });
    setTextareaSelectionFromContent(start, end, fileContent, direction);
    if (focusEditor) textareaEl.focus({ preventScroll: true });
    updateCursorPosition();
    scheduleRenderedHighlights();
  }

  function setRenderedKeyboardSelection(anchor: number, head: number, focusEditor = false) {
    setRenderPointerSelection(anchor, head, focusEditor);
    if (anchor !== head) revealKeyboardSelectionHead(head);
  }

  function revealKeyboardSelectionHead(offset: number) {
    if (ensureRenderedCaretLineVisible(offset)) return;
    const rect = getRenderedCaretRectForOffset(offset);
    if (!rect) return;
    const table = markdownTableByLine.get(findLineIndexForOffset(offset));
    if (table && offset > table.start && offset < table.end) {
      const scroller = getMarkdownTableRoot(table)?.querySelector<HTMLElement>('.table-scroll-region');
      if (scroller) {
        const bounds = scroller.getBoundingClientRect();
        scroller.scrollLeft += Math.min(0, rect.left - bounds.left) || Math.max(0, rect.right - bounds.right);
      }
    }
    revealRenderedRect(rect);
  }

  let renderDragScrollFrame: number | null = null;

  function stopRenderDragScroll() {
    if (renderDragScrollFrame !== null) cancelAnimationFrame(renderDragScrollFrame);
    renderDragScrollFrame = null;
  }

  function handleEditorPointerCancel() {
    multiCaretController.stopDrag();
    stopRenderDragScroll();
    pendingRenderCaretPointerDown = null;
  }

  function continueRenderPointerSelection() {
    renderDragScrollFrame = null;
    const drag = pendingRenderCaretPointerDown;
    if (drag?.anchor === undefined || !editorViewportEl) return;
    const viewport = editorViewportEl.getBoundingClientRect();
    const delta = drag.y < viewport.top ? drag.y - viewport.top
      : drag.y > viewport.bottom ? drag.y - viewport.bottom : 0;
    if (delta !== 0) editorViewportEl.scrollTop += Math.sign(delta) * Math.min(30, Math.abs(delta));
    const offset = getRenderedCaretOffsetAtPoint(drag.x, clamp(drag.y, viewport.top + 1, viewport.bottom - 1));
    if (offset !== null) setRenderPointerSelection(drag.anchor, offset);
    if (delta !== 0) renderDragScrollFrame = requestAnimationFrame(continueRenderPointerSelection);
  }

  function handleEditorDoubleClick(event: MouseEvent) {
    if (!shouldRenderHighlightLayer || !textareaEl) return;
    if (findRenderCheckboxAtPoint(event.clientX, event.clientY)) return;
    const offset = getRenderedCaretOffsetAtPoint(event.clientX, event.clientY);
    if (offset === null) return;
    event.preventDefault();
    // 단어 선택도 투명 입력창이 아닌 보이는 글자에서 시작한다.
    const lineIndex = findLineIndexForOffset(offset);
    const lineStart = lineStartOffsets[lineIndex] ?? 0;
    const lineText = getLineTextForLayout(fileContent, lineStartOffsets, lineIndex);
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
    for (const segment of segmenter.segment(lineText)) {
      const start = lineStart + segment.index;
      if (offset >= start && offset < start + segment.segment.length) {
        setRenderPointerSelection(start, start + segment.segment.length);
        break;
      }
    }
  }

  function handleEditorPointerUp(event: PointerEvent) {
    if (multiCaretController.pointerUp(event)) return;
    stopRenderDragScroll();
    if (!isRenderMode || !isActiveDocumentRenderEnabled || !textareaEl || event.button !== 0) return;
    if (suppressNextEditorClickAfterRenderAction) {
      pendingRenderCaretPointerDown = null;
      return;
    }

    const pointerDown = pendingRenderCaretPointerDown;
    if (!pointerDown || pointerDown.pointerId !== event.pointerId) return;

    if (pointerDown.anchor !== undefined) {
      if (pointerDown.moved) {
        const offset = getRenderedCaretOffsetAtPoint(event.clientX, event.clientY);
        if (offset !== null) setRenderPointerSelection(pointerDown.anchor, offset);
      }
      pendingRenderCaretPointerDown = null;
      suppressNextEditorClickAfterRenderAction = true;
      if (textareaEl.hasPointerCapture(event.pointerId)) textareaEl.releasePointerCapture(event.pointerId);
      return;
    }

    const movedDistance = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
    pointerDown.moved = movedDistance > 4;
    if (pointerDown.moved) {
      pendingRenderCaretPointerDown = null;
      updateCursorPosition();
    }
  }

  function trackRenderCaretPointerMove(event: PointerEvent) {
    if (multiCaretController.pointerMove(event)) return;
    const pointerDown = pendingRenderCaretPointerDown;
    if (!pointerDown || event.buttons !== 1) return;
    if (pointerDown.anchor !== undefined) {
      pointerDown.moved ||= Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 4;
      if (!pointerDown.moved) return;
      pointerDown.x = event.clientX;
      pointerDown.y = event.clientY;
      stopRenderDragScroll();
      continueRenderPointerSelection();
      return;
    }
    if (pointerDown.moved) return;

    const movedDistance = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
    if (movedDistance <= 4) return;

    pointerDown.moved = true;
    hideSteadyEditorCaret();
    updateCursorPosition();
  }

  function handleEditorClick(event: MouseEvent) {
    if (suppressNextEditorClickAfterRenderAction) {
      suppressNextEditorClickAfterRenderAction = false;
      pendingRenderCaretPointerDown = null;
      return;
    }
    if (!isRenderMode || !isActiveDocumentRenderEnabled || !isActiveDocumentEditEnabled || !textareaEl) return;

    const pointerDown = pendingRenderCaretPointerDown;
    pendingRenderCaretPointerDown = null;

    if (pointerDown?.moved) {
      updateCursorPosition();
      return;
    }

    if (textareaEl.selectionStart !== textareaEl.selectionEnd) {
      updateCursorPosition();
      return;
    }

    const targetX = pointerDown && !pointerDown.moved ? pointerDown.x : event.clientX;
    const targetY = pointerDown && !pointerDown.moved ? pointerDown.y : event.clientY;
    const placedCaret = placeRenderCaretAtPoint(targetX, targetY);
    if (!placedCaret) {
      updateCursorPosition();
    }

    if (!isActiveDocumentEditEnabled) {
      clearInlineColorPickerState();
      return;
    }

    const range = findColorCodeAtPoint(targetX, targetY)
      ?? findColorCodeAtOffset(fileContent, getCurrentEditorSelection().start);
    if (range) {
      openInlineColorPicker(range);
    } else {
      clearInlineColorPickerState();
    }
  }

  function handleEditorMouseMove(event: MouseEvent) {
    if (!isRenderMode || !isActiveDocumentRenderEnabled || !isActiveDocumentEditEnabled) {
      editorCursorStyle = 'text';
      return;
    }
    editorCursorStyle = findRenderCheckboxAtPoint(event.clientX, event.clientY)
      || findDataBooleanAtPoint(event.clientX, event.clientY)
      || findColorCodeAtPoint(event.clientX, event.clientY)
      ? 'pointer'
      : 'text';
  }

  function handleEditorMouseLeave() {
    editorCursorStyle = 'text';
  }

  function handleInlineColorPickerInput(event: Event) {
    if (!pendingInlineColorReplacement) return;
    const target = event.currentTarget as HTMLInputElement;
    const nextValue = target.value.toUpperCase();
    const { start, end } = pendingInlineColorReplacement;

    applyInlineColorPreview(start, end, nextValue);
  }

  function handleInlineColorPickerChange(event: Event) {
    if (pendingInlineColorReplacement) {
      const target = event.currentTarget as HTMLInputElement;
      const nextValue = target.value.toUpperCase();
      if (nextValue !== inlineColorPickerValue) {
        const { start, end } = pendingInlineColorReplacement;
        applyInlineColorPreview(start, end, nextValue);
      }
    }
    finishInlineColorPickerEdit();
    clearInlineColorPickerState();
  }

  function toggleRenderMode() {
    multiCaretController.reset();
    multiCaret = null;
    delimitedTableSelectionCount = null;
    isRenderMode = !isRenderMode;
    editorCursorStyle = 'text';
    hideSteadyEditorCaret();
    clearInlineColorPickerState();
    requestAnimationFrame(() => {
      if (isRenderMode && isEnhancedDocumentWithinBudget) {
        if (editorViewportEl) editorViewportEl.scrollTop = scrollTop;
        if (textareaEl) textareaEl.scrollTop = 0;
      } else if (textareaEl) {
        textareaEl.scrollTop = scrollTop;
      }
      syncCursorState(false);
    });
  }

  function toggleThemeMode() {
    if (themeMode === 'system') {
      themeMode = systemIsDark ? 'light' : 'dark';
    } else {
      themeMode = themeMode === 'light' ? 'dark' : 'light';
    }
  }

  const editorMenuCommands = {
    newFile: handleNewFile,
    openFile: handleOpenFile,
    saveFile: handleSaveFile,
    saveFileAs: handleSaveAsFile,
    exit: handleExit,
    undo: handleUndo,
    redo: handleRedo,
    cut: handleCut,
    copy: handleCopy,
    paste: handlePaste,
    deleteSelection: handleDelete,
    selectAll: handleSelectAll,
    find: () => { void openDocumentSearch(); },
    insertDateTime,
    checkForUpdates: handleManualUpdateCheck,
    installUpdate: handleAvailableUpdateInstall,
    openAbout: handleAboutDialogOpen,
    toggleNewDocumentFormatPicker,
    toggleTheme: toggleThemeMode,
    toggleRenderMode,
    openSettings: handleSettingsTrigger
  };
</script>

<svelte:window onkeydown={handleKeyDown} onclick={closeAllDropdown} />

{#snippet renderColoredText(text: string, enabled = true)}{#if enabled}{#each getScriptRuns(text) as run}{#if run.script}<span class={`hl-script-${run.script}`}>{run.text}</span>{:else}{run.text}{/if}{/each}{:else}{text}{/if}{/snippet}
{#snippet renderToken(token: Token, useScriptColors = true)}{@const scriptColorsAllowed = useScriptColors && token.depth === undefined && ['text', 'strong', 'emphasis', 'strike'].includes(token.type)}{#if token.children && token.children.length > 0}<span class={getTokenClass(token)}>{#each token.children as child}{@render renderToken(child, scriptColorsAllowed)}{/each}</span>{:else if token.hiddenSyntax}<span class={getTokenClass(token)} data-token-start={token.start ?? null} data-token-end={token.end ?? null}>{token.text || ''}</span>{:else if token.type === 'boolean'}<span class={getTokenClass(token)} data-token-start={token.start ?? null} data-token-end={token.end ?? null} data-boolean-start={token.start} data-boolean-end={token.end} data-boolean-value={token.text}>{token.text || ''}</span>{:else if token.type === 'color'}<span class={getTokenClass(token)} style={getColorCodeStyle(token.text || '')} data-token-start={token.start ?? null} data-token-end={token.end ?? null} data-color-start={token.start} data-color-end={token.end}>{token.text || ''}</span>{:else}<span class={getTokenClass(token)} data-token-start={token.start ?? null} data-token-end={token.end ?? null}>{#if token.type === 'text'}{#each getWrapRuns(token.text || '') as part}{#if part.protect}<span class="render-unbroken-word">{@render renderColoredText(part.text, scriptColorsAllowed)}</span>{:else}{@render renderColoredText(part.text, scriptColorsAllowed)}{/if}{/each}{:else}{@render renderColoredText(token.text || '', scriptColorsAllowed)}{/if}</span>{/if}{/snippet}

{#if isSettingsWindow}
  <SettingsWindow
    {locale}
    {systemLocale}
    {currentTheme}
    {currentRenderFontFamilyCSS}
    bind:languagePreference
    bind:defaultNewDocumentFormat
    bind:separateVirtualDesktopWindows
    {supportsVirtualDesktopWindows}
    bind:sourceFontSize
    bind:renderFontSize
    bind:tabSize
    bind:renderFontFamily
    bind:renderAutoPairEditing
    bind:renderAutoPairAllowedFollowingStrings
    bind:renderAutoSymbolSubstitution
    bind:renderPreserveIndentOnEnter
    bind:delimitedTableHighlightHeader
    bind:delimitedTableShowRowIndices
    bind:delimitedTableAnimateReorder
    bind:delimitedTableReorderDurationMs
    bind:documentFeatureSettings
    bind:markdownRenderSettings
    bind:lightColors
    bind:darkColors
    {settingsTransferStatus}
    {isSettingsTransferBusy}
    onImportSettings={handleImportSettings}
    onExportSettings={handleExportSettings}
  />
{:else}
  <div class="app-container" style="
    {getAdditionalRenderThemeStyle(activeColors)}
    --color-hl-code-bg: {activeColors.codeBg};
    --color-hl-code-text: {activeColors.codeText};
    --color-hl-key-strong: {activeColors.keyStrong};
    --color-hl-key-medium: {activeColors.keyMedium};
    --color-hl-key-light: {activeColors.keyLight};
    --color-hl-string: {activeColors.string};
    --color-hl-number: {activeColors.number};
    --color-hl-list-marker: {activeColors.listMarker};
    --color-hl-comment: {activeColors.comment};
    --color-indent-guide: {activeColors.guide};
    --color-render-bg: {activeColors.renderBg};
    --color-render-text: {activeColors.renderText};
    --font-render-family: {currentRenderFontFamilyCSS};
    --font-render-weight: {activeColors.renderFontWeight};
    --color-hl-paren: {activeColors.paren};
    --color-hl-bracket: {activeColors.bracket};
    --color-hl-brace: {activeColors.brace};
  ">
    <!-- 통합 제목 표시줄 및 탭 영역 -->
    <div class="title-tab-bar">
      <div
        class="titlebar-app-icon"
        aria-hidden="true"
        onmousedown={handleTitlebarMouseDown}
      >
        <img class="titlebar-app-image" src="/favicon.png" alt="" draggable="false" />
      </div>

      <div
        class="titlebar-tabs"
        class:tab-drop-active={isTabDockDropTarget}
        bind:this={titlebarTabsEl}
        role="presentation"
      >
        <div
          class="tab-list-shell"
          style={`--minimum-tab-width: ${minimumTabWidth}px; --preferred-tab-width: ${preferredTabWidth}px; --tab-list-preferred-width: ${tabListPreferredWidth}px;`}
        >
          <div
            class="tab-list"
            role="tablist"
            aria-label={t('window.openTabs')}
            bind:this={tabListEl}
            onscroll={updateTabStripMetrics}
          >
            {#each tabs as tab (tab.id)}
              <div
                class="tab-item"
                class:active={tab.id === activeTabId}
                class:dirty={tab.isDirty}
                class:dragging={tab.id === draggedTabId}
                data-tab-id={tab.id}
              >
                <button
                  type="button"
                  class="tab-select"
                  role="tab"
                  aria-selected={tab.id === activeTabId}
                  draggable="false"
                  onpointerdown={(event) => handleTabPointerDown(event, tab.id)}
                  onpointermove={handleTabPointerMove}
                  onpointerup={handleTabPointerUp}
                  onpointercancel={handleTabPointerCancel}
                  title={tab.filePath || getDisplayFileName(tab)}
                  onclick={() => handleTabClick(tab.id)}
                >
                  {#if tab.isDirty}
                    <span class="tab-dirty-dot" aria-hidden="true"></span>
                  {/if}
                  <span class="tab-title">{getDisplayFileName(tab)}</span>
                </button>
                <button
                  type="button"
                  class="tab-close-btn"
                  aria-label={t('window.closeTab', { fileName: getDisplayFileName(tab) })}
                  title={t('window.closeTabTitle')}
                  onclick={(event) => handleCloseTab(tab.id, event)}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            {/each}
          </div>
          {#if isTabStripOverflowing}
            <div class="tab-scroll-indicator" aria-hidden="true">
              <div
                class="tab-scroll-thumb"
                style={`width: ${tabScrollThumbWidth}px; transform: translateX(${tabScrollThumbLeft}px);`}
              ></div>
            </div>
          {/if}
          {#if isTabDockDropTarget}
            <div
              class="tab-drop-indicator"
              style={`transform: translateX(${tabDropIndicatorLeft}px);`}
            ></div>
          {/if}
        </div>
        <div class="tab-strip-actions">
          <button
            type="button"
            class="tab-add-btn"
            aria-label={t('window.newTab')}
            title={t('window.newTab')}
            onclick={handleAddTab}
          >
            <Plus size={16} aria-hidden="true" />
          </button>
          <div class="tab-overflow-menu-container">
            <button
              type="button"
              class="tab-overflow-btn"
              class:active={isTabOverflowMenuOpen}
              class:unavailable={!isTabStripOverflowing}
              aria-label={t('window.openTabs')}
              title={t('window.openTabs')}
              aria-haspopup="menu"
              aria-expanded={isTabStripOverflowing && isTabOverflowMenuOpen}
              aria-hidden={!isTabStripOverflowing}
              tabindex={isTabStripOverflowing ? 0 : -1}
              disabled={!isTabStripOverflowing}
              onclick={toggleTabOverflowMenu}
            >
              <ChevronDown size={16} aria-hidden="true" />
            </button>
            {#if isTabStripOverflowing && isTabOverflowMenuOpen}
              <div class="tab-overflow-menu" role="menu" aria-label={t('window.openTabs')}>
                {#each hiddenTabs as tab (tab.id)}
                  <button
                    type="button"
                    class="tab-overflow-item"
                    class:active={tab.id === activeTabId}
                    role="menuitemradio"
                    aria-checked={tab.id === activeTabId}
                    title={tab.filePath || getDisplayFileName(tab)}
                    onclick={() => selectTabFromOverflowMenu(tab.id)}
                  >
                    {#if tab.isDirty}
                      <span class="tab-dirty-dot" aria-hidden="true"></span>
                    {/if}
                    <span class="tab-overflow-title">{getDisplayFileName(tab)}</span>
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        </div>
        <div
          class="titlebar-drag-region"
          aria-hidden="true"
          onmousedown={handleTitlebarMouseDown}
        ></div>
      </div>

      <div class="window-control-group" aria-label={t('window.controls')}>
        <button
          type="button"
          class="window-control-btn"
          aria-label={t('window.minimize')}
          title={t('window.minimizeTitle')}
          onclick={handleWindowMinimize}
        >
          <Minus size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          class="window-control-btn"
          aria-label={isWindowMaximized ? t('window.restore') : t('window.maximize')}
          title={isWindowMaximized ? t('window.restoreTitle') : t('window.maximizeTitle')}
          onclick={handleWindowToggleMaximize}
        >
          {#if isWindowMaximized}
            <Copy size={15} aria-hidden="true" />
          {:else}
            <Square size={14} aria-hidden="true" />
          {/if}
        </button>
        <button
          type="button"
          class="window-control-btn close"
          aria-label={t('window.close')}
          title={t('window.closeTitle')}
          onclick={handleWindowClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </div>

    {#if tabDragPreview}
      <div
        class="tab-drag-preview"
        data-tab-drag-preview
        aria-hidden="true"
        style={`width: ${tabDragPreview.previewWidth}px; transform: translate3d(${tabDragPreview.left}px, ${tabDragPreview.top}px, 0);`}
      >
        <div class="tab-drag-preview-content">
          {#if tabDragPreview.previewIsDirty}
            <span class="tab-dirty-dot"></span>
          {/if}
          <span class="tab-title">{tabDragPreview.previewTitle}</span>
        </div>
        <span class="tab-drag-preview-close"><X size={14} aria-hidden="true" /></span>
      </div>
    {/if}

    <EditorMenuBar
      {locale}
      bind:openDropdown
      canUndo={canUndoActiveTab()}
      canRedo={canRedoActiveTab()}
      hasContent={fileContent.length > 0}
      errorMessage={errorMsg || documentDiagnostic?.message || null}
      isSyntaxError={!errorMsg && !!documentDiagnostic}
      availableUpdateVersion={availableAppUpdate?.version ?? null}
      {isCheckingForUpdate}
      {isInstallingUpdate}
      {shouldShowNewDocumentFormatToolbar}
      {isNewDocumentFormatPickerOpen}
      bind:newDocumentFormatTriggerEl
      {currentTheme}
      {isRenderMode}
      commands={editorMenuCommands}
    />
    {#if isSearchOpen}
      <DocumentSearch bind:this={searchPanel} {locale} query={searchQuery} caseSensitive={searchCaseSensitive}
        current={searchIndex + 1} total={searchMatches.length} hiddenMatch={searchHiddenMatch}
        canReplace={!shouldShowDelimitedTableEditor || isActiveDocumentEditEnabled}
        onquery={query => { searchQuery = query; searchOffset = 0; }}
        oncasesensitive={next => { searchCaseSensitive = next; }}
        onmove={moveDocumentSearch} onreplaceall={replaceAllDocumentSearchMatches}
        onclose={closeDocumentSearch}
        onsource={() => { isRenderMode = false; }} />
      {#each searchDecorations as decoration}
        <span class="document-search-highlight" class:current={decoration.active} data-search-start={decoration.start}
          style="left: {decoration.left}px; top: {decoration.top}px; width: {decoration.width}px; height: {decoration.height}px;"
          aria-hidden="true"></span>
      {/each}
    {/if}
    <!-- 편집 공간 -->
    <main
      bind:this={editorAreaEl}
      class="editor-area"
      style:--editor-layout-width={`${editorViewportWidth}px`}
      class:render-mode={isRenderMode && isEnhancedDocumentWithinBudget}
      class:render-selection-active={isRenderMode && isEnhancedDocumentWithinBudget && hasEditorSelection}
      class:render-custom-selection={shouldRenderHighlightLayer}
      class:render-wrap-settling={isRenderMode && isEnhancedDocumentWithinBudget && isRenderWrapSettling}
    >
      {#if isSearchOpen && searchScrollbarTrack && searchScrollbarMarkers.length > 0}
        <div
          class="document-search-scrollbar-track"
          data-testid="search-scrollbar-markers"
          style="left: {searchScrollbarTrack.left}px; top: {searchScrollbarTrack.top}px; width: {searchScrollbarTrack.width}px; height: {searchScrollbarTrack.height}px;"
          aria-hidden="true"
        >
          {#each searchScrollbarMarkers as marker}
            <span
              class="document-search-scrollbar-marker"
              class:current={marker.active}
              style="top: {marker.top}px;"
            ></span>
          {/each}
        </div>
      {/if}
      {#if shouldShowNewDocumentFormatToolbar && isNewDocumentFormatPickerOpen}
        <div
          bind:this={newDocumentFormatPickerEl}
          id="new-document-format-picker"
          class="new-document-format-picker"
          role="dialog"
          tabindex="-1"
          aria-labelledby="new-document-format-picker-title"
          onkeydown={handleNewDocumentFormatPickerKeydown}
        >
          <div class="new-document-format-picker-heading">
            <strong id="new-document-format-picker-title">{t('newDocument.formatPrompt')}</strong>
            <button
              type="button"
              class="new-document-format-picker-close"
              aria-label={t('window.closeTitle')}
              title={t('window.closeTitle')}
              onclick={() => closeNewDocumentFormatPicker()}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          <div class="new-document-format-groups">
            {#each configurableDocumentFormatCategories as category}
              <div
                class="new-document-format-group"
                role="group"
                aria-label={t(category.labelKey)}
              >
                <span class="new-document-format-category">{t(category.labelKey)}</span>
                <div class="new-document-format-buttons">
                  {#each getDocumentFormatsForCategory(category) as format}
                    <button
                      type="button"
                      class="new-document-format-button"
                      class:active={selectedDocumentFormatId === format.id}
                      aria-pressed={selectedDocumentFormatId === format.id}
                      onclick={() => selectNewDocumentFormat(format.id)}
                    >
                      {t(format.labelKey)}
                    </button>
                  {/each}
                </div>
              </div>
            {/each}
          </div>
        </div>
      {/if}
      <div class="editor-container">
        {#if shouldShowDelimitedTableEditor && activeDelimitedTableDocument}
          {#key activeTabId}
          <TableEditor
            document={activeDelimitedTableDocument}
            formatLabel={t(activeDocumentFormat.labelKey)}
            locale={locale}
            editable={isActiveDocumentEditEnabled}
            highlightHeader={delimitedTableHighlightHeader}
            showRowIndices={delimitedTableShowRowIndices}
            animateReorder={delimitedTableAnimateReorder}
            reorderDurationMs={delimitedTableReorderDurationMs}
            ondocumentchange={commitDelimitedTableEdit}
            oncellselection={(selection) => {
              const cellText = activeDelimitedTableDocument?.rows[selection.row]?.[selection.column] ?? '';
              delimitedTableSelectionCount = selection.start !== selection.end
                ? countDocumentCharacters(cellText, selection.start, selection.end)
                : null;
            }}
            oncellblur={() => {
              delimitedTableSelectionCount = null;
            }}
            onhistoryinput={(direction) => direction === 'undo' ? performUndo() : performRedo()}
            onundogroupend={closeActiveUndoGroup}
            onhighlightheaderchange={(enabled) => delimitedTableHighlightHeader = enabled}
            onshowrowindiceschange={(enabled) => delimitedTableShowRowIndices = enabled}
          />
          {/key}
        {:else}
        <!-- 라인 번호 Gutter -->
        {#if isRenderMode && isEnhancedDocumentWithinBudget}
          <div class="editor-gutter" style="background-color: var(--color-render-bg); border-right: 1px solid var(--color-gutter-border);">
              <div class="gutter-scroll-container" style="transform: translate3d(0, -{scrollTop}px, 0);">
                {#each Array(endLine - startLine + 1) as _, idx}
                  {@const lineIdx = startLine + idx}
                  {@const rich = markdownRichByLine.get(lineIdx)}
                  {#if (!markdownTableByLine.has(lineIdx) || markdownTableByLine.get(lineIdx)?.startLine === lineIdx) && (!rich || (rich.startLine === lineIdx && (!rich.listChunk || rich.start === rich.listChunk.listStart)))}
                  <div
                    class="gutter-line-number"
                    class:diagnostic-line={documentDiagnostic?.line === lineIdx + 1}
                    style="position: absolute; top: {getRenderLineTop(lineIdx) + editorTopPadding}px; height: {getRenderLineHeight(lineIdx)}px; line-height: {measuredLineHeight}px; font-size: {currentFontSize}pt;"
                  >
                    {lineIdx + 1}
                  </div>
                  {/if}
                {/each}
              </div>
          </div>
        {/if}

        <!-- 에디터 영역 뷰포트 -->
        <div
          class="editor-viewport"
          data-testid="editor-viewport"
          bind:this={editorViewportEl}
          onscroll={handleEditorViewportScroll}
        >
          {#if isRenderMode && isEnhancedDocumentWithinBudget}
            <div
              class="editor-render-scroll-extent"
              data-testid="editor-render-scroll-extent"
              style="height: {renderEditorScrollHeight}px;"
              aria-hidden="true"
            ></div>
          {/if}
          <!-- 렌더 모드 Backdrop -->
          {#if shouldRenderHighlightLayer}
            <div class="editor-backdrop" style="height: {renderEditorScrollHeight}px;">
              <div class="backdrop-scroll-container">
                {#each Array(endLine - startLine + 1) as _, idx}
                  {@const lineIdx = startLine + idx}
                  {@const line = parsedLines[idx]}
                  {@const listLayout = renderListLineLayouts[idx] ?? null}
                  {@const indentGuideCount = listLayout ? listLayout.indentGuideCount : line?.indentLevel ?? 0}
                  {@const listTokenParts = listLayout ? getListRenderTokenParts(line?.tokens ?? [], listLayout.prefixLength) : null}
                  {#if line && !markdownTableByLine.has(lineIdx) && !markdownRichByLine.has(lineIdx)}
                    <div
                      use:observeRenderedLine
                      class="backdrop-line"
                      data-line-index={lineIdx}
                      class:list-item-line={listLayout !== null}
                      class:diagnostic-line={documentDiagnostic?.line === lineIdx + 1}
                      class:configuration-rule-line={line.lineKind === 'rule'}
                      class:configuration-negated-rule-line={line.lineKind === 'negated-rule'}
                      class:configuration-section-line={line.lineKind === 'section'}
                      class:translation-source-line={line.lineKind === 'translation-source'}
                      class:translation-target-line={line.lineKind === 'translation-target'}
                      class:translation-empty-line={line.lineKind === 'translation-empty'}
                      class:subject-line={line.lineKind === 'subject'}
                      class:fenced-code-line={line.fencedCodePosition !== undefined}
                      class:fenced-code-start={line.fencedCodePosition === 'start'}
                      class:fenced-code-middle={line.fencedCodePosition === 'middle'}
                      class:fenced-code-end={line.fencedCodePosition === 'end'}
                      class:markdown-heading-line={line.headingLevel !== undefined}
                      class:markdown-heading-divider={line.headingLevel !== undefined && line.headingLevel <= 2 && markdownRenderSettings.showHeadingDividers}
                      class:styled-text-geometry={line.headingLevel !== undefined}
                      style="position: absolute; top: {getRenderLineTop(lineIdx) + editorTopPadding}px; left: 0; min-height: {measuredLineHeight}px; line-height: {measuredLineHeight}px; font-size: {currentFontSize}pt; tab-size: {tabSize}; -moz-tab-size: {tabSize}; {getMarkdownHeadingLineStyle(line.headingLevel)} {listLayout ? getRenderListLineStyle(listLayout) : ''}"
                    >
                      {#each Array(indentGuideCount) as _, i}
                        <span class="guide-line" style="left: {getIndentGuideLeft(i)}px;"></span>
                      {/each}
                      {#if line.prettyRows}
                        <span class="line-content pretty-print-content" style="--pretty-space-width: {measureEditorPlainTextWidth(' ')}px;">
                          {#each line.prettyRows as row}
                            <span class="pretty-print-row" data-source-start={row.start} data-source-end={row.end}
                              style="padding-left: min(60%, {measureEditorPlainTextWidth(' '.repeat(row.indentColumns))}px);">
                              <span class="pretty-row-content" use:alignKeyValue={{ tokens: row.tokens, context: renderedLineMeasurementContext }}>
                              {#each row.tokens as token}
                                <span class:pretty-space-after={token.type === 'punctuation' && token.text === ':' && !/\s/.test(fileContent[token.end ?? 0] ?? '')}>
                                  {@render renderToken(token)}
                                </span>
                              {/each}
                              </span>
                            </span>
                          {/each}
                        </span>
                      {:else if listLayout && listTokenParts}
                        <span class="line-content list-item-content" data-list-body-start={listLayout.prefixLength}>
                          <span class="list-item-prefix">
                            {#each listTokenParts.prefixTokens as token}
                              {@render renderToken(token)}
                            {/each}
                          </span><span class="list-item-body">
                            {#each listTokenParts.bodyTokens as token}
                              {@render renderToken(token)}
                            {/each}
                          </span>
                        </span>
                      {:else}
                        <span class="line-content" use:alignKeyValue={{ tokens: line.tokens, context: renderedLineMeasurementContext }}>
                          {#each line.tokens as token}
                            {@render renderToken(token)}
                          {/each}
                        </span>
                      {/if}
                    </div>
                  {/if}
                {/each}
              </div>
            </div>
          {/if}

          {#each markdownRichBlocks.filter((block) => block.startLine <= endLine && block.endLine >= startLine) as block (`${activeTabId}:${block.startLine}`)}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="backdrop-line render-rich-block"
              onpointerdown={handleRichPointerDown} ondblclick={handleRichDoubleClick}
              data-rich-source={block.source}
              use:observeRenderedLine data-line-index={block.startLine} data-markdown-rich={block.startLine}
              style:top={`${getRenderLineTop(block.startLine) + editorTopPadding}px`}
              style:font-size={`${currentFontSize}pt`} style:line-height={`${measuredLineHeight}px`} style:tab-size={tabSize}>
              <MarkdownRichBlockView settings={markdownRenderSettings} editable source={block.source} environment={block.environment} orderedListStart={block.listChunk?.orderedStart} documentPath={filePath} editLabel={t('toolbar.switchToSource')}
                onedit={() => editMarkdownRichBlock(block)} onlink={openMarkdownRichLink}
                disclosureOpen={markdownDisclosureStates.get(block)} ondisclosure={state => markdownDisclosureStates.set(block, state)} />
            </div>
          {/each}

          {#each markdownTableBlocks.filter((block) => block.startLine <= endLine && block.endLine >= startLine) as block (`${activeTabId}:${block.startLine}`)}
            <div
              class="backdrop-line render-table-block"
              class:table-source-selected={isEditorFocused && (activeTab?.selectionStart ?? 0) <= block.start && (activeTab?.selectionEnd ?? 0) >= block.end}
              use:observeRenderedLine
              data-line-index={block.startLine}
              data-markdown-table={block.startLine}
              style:top={`${getRenderLineTop(block.startLine) + editorTopPadding}px`}
            >
              <TableEditor
                document={block.document}
                formatLabel={t(activeDocumentFormat.labelKey)}
                {locale}
                embedded
                editable={isActiveDocumentEditEnabled}
                highlightHeader={delimitedTableHighlightHeader}
                showRowIndices={delimitedTableShowRowIndices}
                animateReorder={delimitedTableAnimateReorder}
                reorderDurationMs={delimitedTableReorderDurationMs}
                ondocumentchange={(next, options) => commitMarkdownTableEdit(block, next, options)}
                oncellselection={(selection) => updateMarkdownTableSelection(block, selection)}
                oncellnavigation={(event, selection, input) => navigateMarkdownTableCell(event, block, selection, input)}
                onleave={(direction) => leaveMarkdownTable(block, direction)}
                onhistoryinput={(direction) => direction === 'undo' ? performUndo() : performRedo()}
                onundogroupend={closeActiveUndoGroup}
                onhighlightheaderchange={(enabled) => delimitedTableHighlightHeader = enabled}
                onshowrowindiceschange={(enabled) => delimitedTableShowRowIndices = enabled}
              >
                {#snippet cellPreview(row: number, column: number)}
                  {@const cell = block.cells[row]?.[column]}
                  {@const source = cell ? getMarkdownCellPreviewSource(cell.start, cell.end) : ''}
                  {#if /[*_~`<&\[!]/u.test(source)}
                  <MarkdownRichBlockView
                    {source}
                    environment={markdownPresentation.environment} documentPath={filePath}
                    settings={markdownRenderSettings} editLabel={t('toolbar.switchToSource')} showEdit={false} inline
                    onedit={() => { if (cell) focusMarkdownTableCell(block, cell.start); }} onlink={openMarkdownRichLink}
                  />
                  {:else}
                    <span style:white-space="pre-wrap">{block.document.rows[row]?.[column] || '\u200b'}</span>
                  {/if}
                {/snippet}
              </TableEditor>
            </div>
          {/each}

          {#if shouldRenderHighlightLayer}
            {#each renderedPairDecorations as decoration, index (`${decoration.offset}:${index}`)}
              <span
                class="render-pair-decoration"
                data-pair-offset={decoration.offset}
                style="left: {decoration.left}px; top: {decoration.top}px; width: {decoration.width}px; height: {decoration.height}px;"
                aria-hidden="true"
              ></span>
            {/each}
          {/if}

          {#each renderedSelectionDecorations as decoration}
            <span class="render-selection-decoration"
              style="left: {decoration.left}px; top: {decoration.top}px; width: {decoration.width}px; height: {decoration.height}px;"
              aria-hidden="true"></span>
          {/each}
          <textarea
            bind:this={textareaEl}
            class="editor-textarea"
            data-testid="editor-textarea"
            data-caret-count={multiCaret?.ranges.length ?? 1}
            style="height: {isRenderMode && isEnhancedDocumentWithinBudget ? `${renderEditorScrollHeight}px` : '100%'}; font-size: {currentFontSize}pt; line-height: {measuredLineHeight}px; tab-size: {tabSize}; -moz-tab-size: {tabSize}; caret-color: {multiCaret || isRenderMode && isActiveDocumentRenderEnabled || steadyEditorCaretVisible ? 'transparent' : 'var(--text-color)'}; cursor: {isRenderMode && isEnhancedDocumentWithinBudget ? editorCursorStyle : 'text'};"
            wrap="soft"
            style:transform={isRenderMode && isEnhancedDocumentWithinBudget ? `scaleX(${liveEditorViewportWidth / Math.max(1, editorViewportWidth)})` : null}
            value={textareaDisplayContent}
            onkeydown={handleEditorKeyDown}
            onbeforeinput={handleEditorBeforeInput}
            oninput={handleInput}
            oncopy={handleMultiCaretCopy}
            oncut={handleMultiCaretCut}
            onpaste={handleMultiCaretPaste}
            onauxclick={(event) => { if (event.button === 1) event.preventDefault(); }}
            oncompositionstart={handleEditorCompositionStart}
            oncompositionend={handleEditorCompositionEnd}
            onscroll={handleScroll}
            onpointerdown={handleEditorPointerDown}
            onpointerup={handleEditorPointerUp}
            onpointermove={trackRenderCaretPointerMove}
            onpointercancel={handleEditorPointerCancel}
            onkeyup={handleEditorKeyUp}
            onselect={handleEditorSelectionChange}
            onclick={handleEditorClick}
            ondblclick={handleEditorDoubleClick}
            onmousemove={handleEditorMouseMove}
            onmouseleave={handleEditorMouseLeave}
            onfocus={handleEditorFocus}
            onblur={handleEditorBlur}
            spellcheck="false"
            dir="auto"
          ></textarea>
          {#each multiSourceSelectionDecorations as decoration}
            <span class="render-selection-decoration" aria-hidden="true"
              style="left: {decoration.left}px; top: {decoration.top}px; width: {decoration.width}px; height: {decoration.height}px;"></span>
          {/each}
          {#if multiCaret}
            {#key steadyEditorCaretBlinkKey}
              <div class="multi-caret-layer" aria-hidden="true">
                {#each multiCaretDecorations as decoration}
                  <div class="steady-editor-caret multi-editor-caret" data-caret-offset={decoration.offset}
                    style="left: {decoration.left}px; top: {decoration.top}px; height: {decoration.height}px;"
                    style:background-color={decoration.primary ? (isRenderMode ? editorCaretColor : 'var(--text-color)') : undefined}></div>
                {/each}
              </div>
            {/key}
          {/if}
          {#if !multiCaret && steadyEditorCaretVisible && steadyEditorCaretCollapsed}
            {#key steadyEditorCaretBlinkKey}
              <div
                class="steady-editor-caret"
                style="left: {steadyEditorCaretLeft}px; top: {steadyEditorCaretTop}px; height: {steadyEditorCaretHeight}px; background-color: {isRenderMode ? editorCaretColor : 'var(--text-color)'};"
                aria-hidden="true"
              ></div>
            {/key}
          {/if}
          <input
            bind:this={inlineColorPickerEl}
            class="color-picker-native inline-color-picker-native"
            type="color"
            value={inlineColorPickerValue}
            style="left: {inlineColorPickerPosition.left}px; top: {inlineColorPickerPosition.top}px;"
            oninput={handleInlineColorPickerInput}
            onchange={handleInlineColorPickerChange}
            tabindex="-1"
            aria-hidden="true"
          />
        </div>
        {/if}
      </div>
    </main>

    <!-- 하단 상태 표시줄 -->
    <footer class="status-bar">
      <div class="status-left" aria-live="polite">
        {#if transientStatusMessage}
          <span class="status-message">{transientStatusMessage}</span>
        {/if}
        {#if filePath}
          <span class="file-path" class:with-status={!!transientStatusMessage} title={filePath}>{filePath}</span>
        {/if}
      </div>
      <div class="status-right">
        {#if isRenderMode && !isEnhancedDocumentWithinBudget}
          <span class="status-item" title={t('status.largeFileRawHint')}>
            {t('status.largeFileRaw')}
          </span>
        {/if}
        {#if shouldShowDocumentSyntaxStatus}
          <span
            class="status-item"
            class:status-error={!!documentDiagnostic}
            title={documentDiagnostic?.message || t('diagnostic.noProblems', { format: t(activeDocumentFormat.labelKey) })}
          >
            {#if documentDiagnostic}
              {t('diagnostic.errorStatus', { format: t(activeDocumentFormat.labelKey), line: documentDiagnostic.line, column: documentDiagnostic.column })}
            {:else}
              {t('diagnostic.okStatus', { format: t(activeDocumentFormat.labelKey) })}
            {/if}
          </span>
        {/if}
        <span class="status-item" data-testid="status-character-count">{statusCharacterCountText}</span>
        <span class="status-item" data-testid="status-line-column">{t('status.lineColumn', { line: cursorLine, column: cursorCol })}</span>
        <span class="status-item">100%</span>
        <span class="status-item">{getLineEndingLabel(fileContent)}</span>
        <span class="status-item">{getTextEncodingLabel(fileEncoding)}</span>
      </div>
    </footer>

    <AboutDialog
      open={isAboutDialogOpen}
      version={installedAppVersion}
      locale={locale}
      onclose={() => isAboutDialogOpen = false}
    />
  </div>
{/if}

<style>
  :global(:root) {
    /* Windows 11 Fluent Notepad Light/Dark CSS variables */
    color-scheme: light;
    --font-notepad: "Consolas", "Courier New", "Malgun Gothic", monospace;
    --font-ui: -apple-system, BlinkMacSystemFont, "Segoe UI", "Malgun Gothic", sans-serif;

    /* 기본은 시스템 다크/라이트 자동 지원 */
    --bg-window: #f3f3f3;
    --bg-editor: #ffffff;
    --bg-menu-hover: #e5e5e5;
    --bg-menu-active: #eaeaea;
    --bg-dropdown: #ffffff;
    --border-color: #e5e5e5;
    --text-color: #1c1c1c;
    --text-muted: #5f5f5f;
    --accent-color: #0078d4;
    --shadow-menu: 0 4px 12px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.04);
    --bg-tab-strip: #ececec;
    --bg-tab-active: #ffffff;
    --bg-tab-hover: #f8f8f8;
    --bg-tab-button-hover: #e1e1e1;
    --tab-border-color: #d9d9d9;

    --bg-modal: #ffffff;
    --bg-overlay: rgba(0, 0, 0, 0.2);

    /* 테마 스크롤바 변수 */
    --scrollbar-size: 12px;
    --scrollbar-track: transparent;
    --scrollbar-thumb: rgba(28, 28, 28, 0.24);
    --scrollbar-thumb-hover: rgba(28, 28, 28, 0.42);
    --scrollbar-thumb-active: rgba(28, 28, 28, 0.56);
    --scrollbar-corner: transparent;

    /* 렌더 모드 하이라이팅 색상 */
    --color-hl-code-bg: #e2e8f0;
    --color-hl-code-text: #0078d4;
    --color-hl-key-strong: #0369a1;
    --color-hl-key-medium: #0284c7;
    --color-hl-key-light: #38bdf8;
    --color-hl-string: #a31515;
    --color-hl-number: #098658;
    --color-hl-list-marker: #4f46e5;
    --color-hl-comment: #008000;
    --color-indent-guide: rgba(0, 0, 0, 0.08);
    --color-gutter-text: #8d8d8d;
    --bg-gutter: #f9f9f9;
  }

  :global(body.theme-dark) {
    color-scheme: dark;
    --bg-window: #1e1e1e;
    --bg-editor: #1b1b1b;
    --bg-menu-hover: #2d2d2d;
    --bg-menu-active: #323232;
    --bg-dropdown: #2c2c2c;
    --border-color: #2c2c2c;
    --text-color: #e3e3e3;
    --text-muted: #9f9f9f;
    --accent-color: #0078d4;
    --shadow-menu: 0 4px 16px rgba(0, 0, 0, 0.25), 0 2px 4px rgba(0, 0, 0, 0.15);
    --bg-tab-strip: #181818;
    --bg-tab-active: #242424;
    --bg-tab-hover: #202020;
    --bg-tab-button-hover: #333333;
    --tab-border-color: #303030;

    --bg-modal: #2c2c2c;
    --bg-overlay: rgba(0, 0, 0, 0.4);

    --scrollbar-track: transparent;
    --scrollbar-thumb: rgba(227, 227, 227, 0.24);
    --scrollbar-thumb-hover: rgba(227, 227, 227, 0.40);
    --scrollbar-thumb-active: rgba(227, 227, 227, 0.55);
    --scrollbar-corner: transparent;

    /* 다크모드 하이라이팅 색상 */
    --color-hl-code-bg: rgba(86, 156, 214, 0.15);
    --color-hl-code-text: #94a3b8;
    --color-hl-key-strong: #0284c7;
    --color-hl-key-medium: #38bdf8;
    --color-hl-key-light: #7dd3fc;
    --color-hl-string: #ce9178;
    --color-hl-number: #b5cea8;
    --color-hl-list-marker: #a5b4fc;
    --color-hl-comment: #6a9955;
    --color-indent-guide: rgba(255, 255, 255, 0.08);
    --color-gutter-text: #858585;
    --bg-gutter: #1b1b1b;
  }

  /* 렌더 모드 토큰 색상 스타일 */
  :global(.hl-code) {
    background-color: var(--color-hl-code-bg);
    font-family: 'Cascadia Mono', 'Cascadia Code', Consolas, 'D2Coding', 'Nanum Gothic Coding', monospace;
    font-size: inherit;
    line-height: inherit;
    color: var(--color-hl-code-text);
    border-radius: 2px;
  }
  :global(.hl-string) {
    color: var(--color-hl-string);
  }
  :global(.hl-number) {
    color: var(--color-hl-number);
  }
  :global(.hl-list-marker),
  :global(.hl-heading-marker) {
    color: var(--color-hl-list-marker);
  }
  :global(.hl-checkbox) {
    position: relative;
    display: inline-block;
    width: 1em;
    white-space: nowrap;
    color: transparent;
    -webkit-text-fill-color: transparent;
    text-shadow: none;
  }
  :global(.hl-checkbox)::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 0.01em;
    width: 0.7em;
    height: 0.7em;
    box-sizing: border-box;
    border: 1px solid var(--color-hl-list-marker);
    border-radius: 0.14em;
    background-color: color-mix(in srgb, var(--color-render-bg) 92%, var(--color-hl-list-marker));
    transform: translateY(-50%);
  }
  :global(.hl-checkbox-checked)::before {
    background-color: var(--color-hl-list-marker);
  }
  :global(.hl-checkbox-checked)::after {
    content: '';
    position: absolute;
    top: 47%;
    left: 0.24em;
    width: 0.18em;
    height: 0.36em;
    box-sizing: border-box;
    border: solid var(--color-render-bg);
    border-width: 0 0.1em 0.1em 0;
    transform: translateY(-58%) rotate(45deg);
  }
  :global(.hl-section) {
    color: var(--color-hl-key-strong);
    font-weight: 700;
  }
  :global(.hl-operator) {
    color: var(--color-muted-syntax);
  }
  :global(.hl-timestamp) {
    color: var(--color-hl-key-medium);
    font-variant-numeric: tabular-nums;
  }
  :global(.hl-keyword) {
    color: var(--color-hl-list-marker);
    font-weight: 700;
  }
  :global(.hl-keyword-error),
  :global(.hl-keyword-fatal) {
    color: var(--color-error);
  }
  :global(.hl-keyword-warn),
  :global(.hl-keyword-warning) {
    color: var(--color-warning);
  }
  :global(.hl-link) {
    color: var(--color-hl-key-medium);
    text-decoration: underline;
  }
  :global(.hl-strong) {
    font-weight: 700;
  }
  :global(.hl-emphasis) {
    font-style: italic;
  }
  :global(.hl-strike) { text-decoration: line-through; }
  :global(.hl-quote-marker) {
    color: var(--color-hl-list-marker);
    font-weight: 700;
  }
  :global(.hl-key) {
    color: var(--color-hl-key-medium);
  }
  :global(.hl-pattern) {
    color: var(--color-hl-key-strong);
  }
  :global(.hl-attribute) {
    color: var(--color-hl-key-medium);
    font-weight: 600;
  }
  :global(.hl-owner) {
    color: var(--color-hl-string);
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, currentColor 35%, transparent);
    text-underline-offset: 0.12em;
  }
  :global(.hl-tag) {
    color: var(--color-hl-key-strong);
    font-weight: 650;
  }
  :global(.hl-directive) {
    color: var(--color-hl-key-medium);
    font-weight: 600;
  }
  :global(.hl-hash) {
    color: var(--color-hl-string);
    font-variant-numeric: tabular-nums;
  }
  :global(.hl-host) {
    color: var(--color-hl-key-medium);
    text-decoration: underline dotted color-mix(in srgb, currentColor 40%, transparent);
    text-underline-offset: 0.14em;
  }
  :global(.hl-key-depth-0) {
    color: var(--color-hl-key-strong);
  }
  :global(.hl-key-depth-1) {
    color: var(--color-hl-key-medium);
  }
  :global(.hl-key-depth-2) {
    color: var(--color-hl-key-light);
  }
  :global(.hl-literal) {
    color: var(--color-hl-number);
  }
  :global(.hl-boolean) {
    border-radius: 3px;
    margin-inline: -0.16em;
    padding-inline: 0.16em;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-boolean-border) 45%, transparent);
    box-decoration-break: clone;
    -webkit-box-decoration-break: clone;
  }
  :global(.hl-boolean-true) {
    color: var(--color-boolean-true-text);
    background-color: var(--color-boolean-true-bg);
  }
  :global(.hl-boolean-false) {
    color: var(--color-boolean-false-text);
    background-color: var(--color-boolean-false-bg);
  }
  :global(.hl-punctuation) {
    color: var(--color-muted-syntax);
  }
  :global(.hl-invalid) {
    color: var(--color-error);
    background-color: color-mix(in srgb, var(--color-error) 12%, transparent);
    box-shadow: inset 0 -1px 0 var(--color-error);
  }
  :global(.hl-color) {
    border-radius: 2px;
    box-shadow: inset 0 0 0 1px var(--color-color-border);
    box-decoration-break: clone;
    -webkit-box-decoration-break: clone;
    cursor: pointer;
  }
  :global(.hl-comment) {
    color: var(--color-hl-comment);
  }
  :global(.hl-text) {
    color: inherit;
  }
  :global(.render-unbroken-word) {
    display: inline-block;
    /* 키/값 줄의 내어쓰기는 바깥 표시 줄에만 적용한다. */
    text-indent: 0;
    max-width: 100%;
    vertical-align: baseline;
    white-space: normal;
    overflow-wrap: break-word;
    word-break: keep-all;
  }
  :global(.hl-script-latin) { color: var(--color-script-latin); }
  :global(.hl-script-hangul) { color: var(--color-script-hangul); }
  :global(.hl-script-han) { color: var(--color-script-han); }
  :global(.hl-script-kana) { color: var(--color-script-kana); }
  :global(.hl-script-cyrillic) { color: var(--color-script-cyrillic); }
  :global(.hl-script-greek) { color: var(--color-script-greek); }
  :global(.hl-script-arabic) { color: var(--color-script-arabic); }
  :global(.hl-script-devanagari) { color: var(--color-script-devanagari); }
  :global(.hl-script-thai) { color: var(--color-script-thai); }
  :global(::highlight(rich-script-latin)) { color: var(--color-script-latin); }
  :global(::highlight(rich-script-hangul)) { color: var(--color-script-hangul); }
  :global(::highlight(rich-script-han)) { color: var(--color-script-han); }
  :global(::highlight(rich-script-kana)) { color: var(--color-script-kana); }
  :global(::highlight(rich-script-cyrillic)) { color: var(--color-script-cyrillic); }
  :global(::highlight(rich-script-greek)) { color: var(--color-script-greek); }
  :global(::highlight(rich-script-arabic)) { color: var(--color-script-arabic); }
  :global(::highlight(rich-script-devanagari)) { color: var(--color-script-devanagari); }
  :global(::highlight(rich-script-thai)) { color: var(--color-script-thai); }
  :global(.hl-paren) {
    color: var(--color-hl-paren);
  }
  :global(.hl-bracket) {
    color: var(--color-hl-bracket);
  }
  :global(.hl-brace) {
    color: var(--color-hl-brace);
  }
  :global(.hl-depth-0) {
    color: var(--color-hl-paren);
  }
  :global(.hl-depth-1) {
    color: var(--color-hl-bracket);
  }
  :global(.hl-depth-2) {
    color: var(--color-hl-brace);
  }
  :global(.hl-depth-3) {
    color: var(--color-hl-string);
  }
  :global(.hl-depth-4) {
    color: var(--color-hl-code-text);
  }

  :global(.hl-syntax-hidden) {
    font-size: 0;
    line-height: 0;
    color: transparent;
    -webkit-text-fill-color: transparent;
    text-shadow: none;
  }

  :global(body) {
    margin: 0;
    padding: 0;
    height: 100vh;
    background-color: var(--bg-window);
    overflow: hidden;
    font-family: var(--font-ui);
    color: var(--text-color);
  }

  :global(*::-webkit-scrollbar) {
    width: var(--scrollbar-size);
    height: var(--scrollbar-size);
    background-color: var(--scrollbar-track);
  }

  :global(*::-webkit-scrollbar-track) {
    background-color: var(--scrollbar-track);
  }

  :global(*::-webkit-scrollbar-thumb) {
    background-color: var(--scrollbar-thumb);
    background-clip: content-box;
    border: 3px solid transparent;
    border-radius: 999px;
    min-height: 32px;
    min-width: 32px;
  }

  :global(*::-webkit-scrollbar-thumb:hover) {
    background-color: var(--scrollbar-thumb-hover);
    border-width: 2px;
  }

  :global(*::-webkit-scrollbar-thumb:active) {
    background-color: var(--scrollbar-thumb-active);
    border-width: 2px;
  }

  :global(*::-webkit-scrollbar-corner) {
    background-color: var(--scrollbar-corner);
  }

  :global(*::-webkit-scrollbar-button) {
    display: none;
    width: 0;
    height: 0;
  }

  @supports not selector(::-webkit-scrollbar) {
    :global(*) {
      scrollbar-width: thin;
      scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track);
    }
  }

  .app-container {
    display: flex;
    flex-direction: column;
    height: 100vh;
    width: 100vw;
    box-sizing: border-box;
  }

  /* 통합 제목 표시줄 및 탭 디자인 */
  .title-tab-bar {
    position: relative;
    z-index: 110;
    display: flex;
    align-items: stretch;
    height: 36px;
    background-color: var(--bg-tab-strip);
    box-sizing: border-box;
    user-select: none;
    min-width: 0;
    overflow: visible;
  }

  .titlebar-app-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    flex-shrink: 0;
  }

  .titlebar-app-image {
    width: 18px;
    height: 18px;
    object-fit: contain;
    pointer-events: none;
  }

  .titlebar-tabs {
    position: relative;
    display: flex;
    align-items: flex-end;
    gap: 6px;
    flex: 1 1 auto;
    min-width: 0;
    padding: 5px 96px 0 0;
    box-sizing: border-box;
  }

  .titlebar-drag-region {
    position: absolute;
    inset: 0;
    z-index: 0;
  }

  .tab-list-shell {
    position: relative;
    z-index: 1;
    flex: 0 1 var(--tab-list-preferred-width);
    width: var(--tab-list-preferred-width);
    min-width: 0;
    height: 32px;
  }

  .tab-list {
    position: relative;
    display: flex;
    align-items: flex-end;
    gap: 2px;
    width: 100%;
    height: 32px;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    overscroll-behavior-x: contain;
  }

  .tab-list::-webkit-scrollbar {
    width: 0;
    height: 0;
  }

  .tab-item {
    display: flex;
    align-items: center;
    flex: 0 1 var(--preferred-tab-width);
    min-width: var(--minimum-tab-width);
    max-width: 272px;
    height: 32px;
    color: var(--text-color);
    background-color: transparent;
    border: 1px solid transparent;
    border-bottom: none;
    border-radius: 7px 7px 0 0;
    box-sizing: border-box;
    overflow: hidden;
  }

  .tab-item:hover {
    background-color: var(--bg-tab-hover);
  }

  .tab-item.active {
    background-color: var(--bg-tab-active);
    border-color: var(--tab-border-color);
  }

  .tab-item.dragging {
    opacity: 0.55;
  }

  .tab-item.dragging .tab-select {
    cursor: grabbing;
  }

  .tab-drag-preview {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 10000;
    display: flex;
    align-items: center;
    height: 32px;
    color: var(--text-color);
    background-color: var(--bg-tab-active);
    border: 1px solid var(--tab-border-color);
    border-radius: 7px;
    box-sizing: border-box;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22), 0 2px 6px rgba(0, 0, 0, 0.14);
    opacity: 0.96;
    overflow: hidden;
    pointer-events: none;
    will-change: transform;
  }

  .tab-drag-preview-content {
    display: flex;
    align-items: center;
    gap: 7px;
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0 8px 0 12px;
    font-family: var(--font-ui);
    font-size: 0.78rem;
  }

  .tab-drag-preview-close {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    flex-shrink: 0;
  }

  .tab-select {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 0 8px 0 12px;
    background: transparent;
    border: none;
    color: inherit;
    font-family: var(--font-ui);
    font-size: 0.78rem;
    text-align: left;
    cursor: grab;
    outline: none;
    touch-action: none;
  }

  .tab-select:focus-visible,
  .tab-close-btn:focus-visible,
  .tab-add-btn:focus-visible,
  .tab-overflow-btn:focus-visible,
  .tab-overflow-item:focus-visible {
    outline: 2px solid var(--accent-color);
    outline-offset: -2px;
  }

  .tab-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tab-dirty-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: var(--text-muted);
    flex-shrink: 0;
  }

  .tab-close-btn,
  .tab-add-btn,
  .tab-overflow-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    background: transparent;
    border: none;
    border-radius: 4px;
    color: var(--text-color);
    cursor: pointer;
    outline: none;
    flex-shrink: 0;
  }

  .tab-close-btn {
    margin-right: 2px;
  }

  .tab-close-btn:hover,
  .tab-add-btn:hover,
  .tab-overflow-btn:hover,
  .tab-overflow-btn.active {
    background-color: var(--bg-tab-button-hover);
  }

  .tab-add-btn {
    margin-bottom: 3px;
  }

  .tab-strip-actions {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: flex-end;
    gap: 2px;
    flex-shrink: 0;
  }

  .tab-overflow-menu-container {
    position: relative;
    width: 28px;
    height: 28px;
    margin-bottom: 3px;
  }

  .tab-overflow-btn {
    height: 28px;
  }

  .tab-overflow-btn.unavailable {
    visibility: hidden;
    pointer-events: none;
  }

  .tab-overflow-menu {
    position: absolute;
    top: calc(100% + 4px);
    right: 0;
    display: flex;
    flex-direction: column;
    min-width: 210px;
    max-width: 300px;
    max-height: 260px;
    padding: 4px;
    overflow-y: auto;
    background-color: var(--bg-dropdown);
    border: 1px solid var(--border-color);
    border-radius: 6px;
    box-shadow: var(--shadow-menu);
    box-sizing: border-box;
    z-index: 120;
  }

  .tab-overflow-item {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 30px;
    padding: 5px 9px;
    background: transparent;
    border: none;
    border-radius: 4px;
    color: var(--text-color);
    font-family: var(--font-ui);
    font-size: 0.78rem;
    text-align: left;
    cursor: pointer;
    outline: none;
  }

  .tab-overflow-item:hover,
  .tab-overflow-item.active {
    background-color: var(--bg-menu-hover);
  }

  .tab-overflow-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tab-scroll-indicator {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 3;
    height: 2px;
    overflow: hidden;
    pointer-events: none;
  }

  .tab-scroll-thumb {
    height: 2px;
    border-radius: 999px;
    background-color: var(--text-muted);
    opacity: 0.55;
    will-change: transform;
  }
  .tab-drop-indicator {
    position: absolute;
    top: 4px;
    bottom: 3px;
    left: 0;
    z-index: 4;
    width: 2px;
    border-radius: 999px;
    background-color: var(--accent-color);
    box-shadow: 0 0 0 1px var(--bg-color);
    pointer-events: none;
  }


  .window-control-group {
    display: flex;
    align-items: stretch;
    align-self: stretch;
    flex-shrink: 0;
  }

  .window-control-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 46px;
    height: 100%;
    padding: 0;
    background: transparent;
    border: none;
    border-radius: 0;
    color: var(--text-color);
    cursor: pointer;
    outline: none;
  }

  .window-control-btn:hover {
    background-color: var(--bg-tab-button-hover);
  }

  .window-control-btn.close:hover {
    background-color: #c42b1c;
    color: #ffffff;
  }

  .window-control-btn:focus-visible {
    outline: 2px solid var(--accent-color);
    outline-offset: -3px;
  }

  /* 메인 편집기 공간 */
  .editor-area {
    flex: 1;
    background-color: var(--bg-editor);
    overflow: hidden;
    position: relative;
    z-index: 0;
    isolation: isolate;
  }

  .editor-container {
    display: flex;
    width: 100%;
    height: 100%;
    overflow: hidden;
    position: relative;
  }

  .new-document-format-picker {
    position: absolute;
    z-index: 5;
    top: 12px;
    left: 50%;
    width: min(960px, calc(100% - 24px));
    max-height: calc(100% - 24px);
    padding: 10px 12px 12px;
    box-sizing: border-box;
    overflow: auto;
    transform: translateX(-50%);
    color: var(--text-color);
    background: var(--bg-window);
    border: 1px solid var(--border-color);
    border-radius: 6px;
    box-shadow: var(--shadow-menu);
    font-family: var(--font-ui);
  }

  .new-document-format-picker-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 9px;
    font-size: 12px;
  }

  .new-document-format-picker-heading strong {
    font-size: 13px;
    font-weight: 650;
  }

  .new-document-format-category {
    color: var(--text-muted);
  }

  .new-document-format-picker-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .new-document-format-picker-close:hover {
    background: var(--bg-menu-hover);
    color: var(--text-color);
  }

  .new-document-format-picker-close:focus-visible {
    outline: 1px solid var(--accent-color);
    outline-offset: 1px;
  }

  .new-document-format-groups {
    display: grid;
    gap: 8px;
  }

  .new-document-format-group {
    display: grid;
    grid-template-columns: 112px minmax(0, 1fr);
    align-items: start;
    gap: 8px;
  }

  .new-document-format-category {
    padding-top: 5px;
    font-size: 11px;
    white-space: nowrap;
  }

  .new-document-format-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .new-document-format-button {
    min-height: 26px;
    padding: 3px 8px;
    border: 1px solid transparent;
    border-radius: 4px;
    background: var(--bg-menu-hover);
    color: var(--text-color);
    font-family: var(--font-ui);
    font-size: 11px;
    white-space: nowrap;
    cursor: default;
  }

  .new-document-format-button:hover,
  .new-document-format-button.active {
    border-color: color-mix(in srgb, var(--accent-color) 55%, var(--border-color));
    background: color-mix(in srgb, var(--accent-color) 14%, var(--bg-menu-hover));
  }

  .new-document-format-button:focus-visible {
    outline: 1px solid var(--accent-color);
    outline-offset: 1px;
  }

  @media (max-width: 640px) {
    .new-document-format-group {
      grid-template-columns: 1fr;
      gap: 3px;
    }

    .new-document-format-category {
      padding-top: 0;
    }
  }

  .editor-gutter {
    width: 48px;
    height: 100%;
    overflow: hidden;
    position: relative;
    border-right: 1px solid var(--border-color);
    user-select: none;
    flex-shrink: 0;
  }

  .gutter-scroll-container {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
  }

  .gutter-line-number {
    width: 100%;
    text-align: right;
    padding-right: 10px;
    box-sizing: border-box;
    color: var(--color-gutter-text);
    font-family: var(--font-render-family, var(--font-notepad));
  }

  .gutter-line-number.diagnostic-line {
    color: var(--color-error);
    font-weight: 700;
  }

  .editor-viewport {
    flex: 1;
    height: 100%;
    position: relative;
    overflow: hidden;
  }

  .render-mode .editor-viewport {
    overflow-x: hidden;
    overflow-y: auto;
    --scrollbar-track: var(--color-render-bg, var(--bg-editor));
    --scrollbar-thumb: color-mix(in srgb, var(--color-render-text, var(--text-color)) 24%, transparent);
    --scrollbar-thumb-hover: color-mix(in srgb, var(--color-render-text, var(--text-color)) 40%, transparent);
    --scrollbar-thumb-active: color-mix(in srgb, var(--color-render-text, var(--text-color)) 54%, transparent);
    --scrollbar-corner: var(--color-render-bg, var(--bg-editor));
  }

  .editor-render-scroll-extent {
    width: 1px;
    pointer-events: none;
  }

  .editor-backdrop {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    pointer-events: none;
    z-index: 1;
  }

  .backdrop-scroll-container {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
  }

  .backdrop-line {
    width: 100%;
    min-width: 0;
    white-space: normal;
    overflow-wrap: break-word;
    word-break: keep-all;
    font-family: var(--font-render-family, var(--font-notepad));
    padding: 0 12px;
    box-sizing: border-box;
    letter-spacing: normal;
    word-spacing: normal;
    font-variant-ligatures: none;
    font-feature-settings: "liga" 0;
    text-rendering: optimizeLegibility;
    -webkit-font-smoothing: subpixel-antialiased;
    -moz-osx-font-smoothing: auto;
    font-weight: var(--font-render-weight, normal);
  }

  .pretty-print-row {
    display: block;
    box-sizing: border-box;
    min-width: 0;
  }

  .pretty-row-content {
    display: block;
  }

  :global(.key-value-wrapping) {
    box-sizing: border-box;
    padding-left: var(--key-value-indent);
    text-indent: calc(-1 * var(--key-value-indent));
  }

  .pretty-space-after {
    padding-right: var(--pretty-space-width);
  }

  .render-table-block, .render-rich-block {
    position: absolute;
    left: 0;
    z-index: 3;
    padding: 0 12px 8px;
  }

  .table-source-selected::after {
    content: '';
    position: absolute;
    inset: 0 12px 8px;
    background: color-mix(in srgb, var(--color-selection) 28%, transparent);
    pointer-events: none;
    border-radius: 4px;
  }

  .backdrop-line.markdown-heading-line .line-content {
    font-size: var(--markdown-heading-size, 100%);
    font-weight: var(--markdown-heading-weight, 600);
  }

  .backdrop-line.markdown-heading-divider {
    box-shadow: inset 0 -1px color-mix(in srgb, var(--color-render-text, var(--text-color)) 18%, transparent);
  }

  .backdrop-line.configuration-section-line {
    background-color: color-mix(in srgb, var(--color-hl-key-medium) 7%, transparent);
    box-shadow: inset 3px 0 color-mix(in srgb, var(--color-hl-key-medium) 45%, transparent);
  }

  .backdrop-line.configuration-negated-rule-line {
    background-color: color-mix(in srgb, var(--color-warning) 5%, transparent);
    box-shadow: inset 3px 0 color-mix(in srgb, var(--color-warning) 48%, transparent);
  }

  .backdrop-line.translation-source-line {
    box-shadow: inset 3px 0 color-mix(in srgb, var(--color-hl-key-medium) 38%, transparent);
  }

  .backdrop-line.translation-target-line {
    background-color: color-mix(in srgb, var(--color-success) 4%, transparent);
    box-shadow: inset 3px 0 color-mix(in srgb, var(--color-success) 42%, transparent);
  }

  .backdrop-line.translation-empty-line {
    background-color: color-mix(in srgb, var(--color-warning) 7%, transparent);
    box-shadow: inset 3px 0 color-mix(in srgb, var(--color-warning) 55%, transparent);
  }

  .backdrop-line.subject-line {
    background-color: color-mix(in srgb, var(--color-hl-key-strong) 6%, transparent);
    box-shadow: inset 3px 0 color-mix(in srgb, var(--color-hl-key-strong) 48%, transparent);
    font-weight: 650;
  }

  .backdrop-line.fenced-code-line {
    isolation: isolate;
  }

  .backdrop-line.fenced-code-line .line-content {
    position: relative;
    z-index: 1;
    display: block;
    width: 100%;
    padding-inline: 12px;
    box-sizing: border-box;
  }

  .backdrop-line.fenced-code-line .guide-line {
    transform: translateX(12px);
  }

  .backdrop-line.fenced-code-line::before {
    content: '';
    position: absolute;
    z-index: 0;
    top: 0;
    right: 12px;
    bottom: -1px;
    left: 12px;
    box-sizing: border-box;
    background-color: var(--color-hl-code-bg);
    pointer-events: none;
  }

  .backdrop-line.fenced-code-start::before {
    top: calc(100% - 12px);
    bottom: 0;
    border-radius: 6px 6px 0 0;
  }

  .backdrop-line.fenced-code-end::before {
    bottom: auto;
    height: 12px;
    border-radius: 0 0 6px 6px;
  }

  .backdrop-line.fenced-code-line :global(.hl-code) {
    background-color: transparent;
    border-radius: 0;
  }

  .backdrop-line.diagnostic-line {
    background-color: color-mix(in srgb, var(--color-error) 7%, transparent);
  }

  .guide-line {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background-color: var(--color-indent-guide);
    opacity: 0.5;
  }

  .line-content {
    display: block;
    white-space: break-spaces;
    color: var(--color-render-text, var(--text-color));
  }

  .backdrop-line.list-item-line {
    white-space: normal;
  }

  .list-item-content {
    display: grid;
    white-space: normal;
    grid-template-columns: var(--list-prefix-width) minmax(0, 1fr);
    align-items: start;
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    padding-left: var(--list-visual-indent);
  }

  .list-item-prefix {
    grid-column: 1;
    white-space: pre;
  }

  .list-item-body {
    grid-column: 2;
    min-width: 0;
    min-height: 1lh;
    white-space: break-spaces;
    overflow-wrap: break-word;
    word-break: keep-all;
  }

  .editor-textarea {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background-color: var(--bg-editor);
    --scrollbar-track: var(--bg-editor);
    --scrollbar-corner: var(--bg-editor);
    border: 0;
    margin: 0;
    outline: none;
    resize: none;
    color: var(--text-color);
    font-family: var(--font-notepad);
    padding: 8px 12px;
    box-sizing: border-box;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    word-break: keep-all;
    z-index: 2;
    letter-spacing: normal;
    word-spacing: normal;
    font-variant-ligatures: none;
    font-feature-settings: "liga" 0;
    text-rendering: optimizeLegibility;
    -webkit-font-smoothing: subpixel-antialiased;
    -moz-osx-font-smoothing: auto;
  }

  /* 렌더 모드 활성화 시 스타일 */
  .render-mode .editor-textarea {
    width: var(--editor-layout-width);
    /* 투명 입력층의 클릭 범위만 확장한다. 보이는 텍스트와 선택 좌표는 렌더층이 소유한다. */
    transform-origin: top left;
    background-color: transparent;
    color: transparent;
    caret-color: var(--color-render-text, var(--text-color));
    font-family: var(--font-render-family, var(--font-notepad));
    font-weight: var(--font-render-weight, normal);
    white-space: break-spaces;
    overflow-wrap: break-word;
    word-break: keep-all;
    overflow: hidden;
  }

  .render-mode .editor-textarea::selection {
    background: color-mix(in srgb, var(--color-selection) 28%, transparent);
    color: transparent;
  }

  :global(::highlight(render-selection)) {
    background-color: color-mix(in srgb, var(--color-selection) 28%, transparent);
  }

  .document-search-highlight {
    position: fixed;
    z-index: 5;
    pointer-events: none;
    background: color-mix(in srgb, var(--color-search-highlight) 35%, transparent);
    border-radius: 2px;
  }

  .document-search-highlight.current {
    background: color-mix(in srgb, var(--color-search-current-highlight) 50%, transparent);
    box-shadow: inset 0 0 0 1px var(--color-search-current-highlight);
  }

  .document-search-scrollbar-track {
    position: absolute;
    z-index: 6;
    pointer-events: none;
    overflow: hidden;
  }

  .document-search-scrollbar-marker {
    position: absolute;
    left: 2px;
    right: 2px;
    height: 3px;
    border-radius: 1.5px;
    background: color-mix(in srgb, var(--color-search-highlight) 78%, transparent);
  }

  .document-search-scrollbar-marker.current {
    background: var(--color-search-current-highlight);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--bg-editor) 65%, transparent);
  }

  .render-selection-decoration {
    position: absolute;
    z-index: 1;
    pointer-events: none;
    background-color: color-mix(in srgb, var(--color-selection) 28%, transparent);
  }

  .render-pair-decoration {
    position: absolute;
    z-index: 1;
    box-sizing: border-box;
    pointer-events: none;
    background-color: color-mix(in srgb, var(--color-pair-highlight) 30%, transparent);
    border-bottom: 1px solid var(--color-pair-highlight);
    border-radius: 2px;
  }

  .render-mode.render-custom-selection .editor-textarea::selection {
    background: transparent;
  }

  .steady-editor-caret {
    position: absolute;
    width: 1px;
    z-index: 3;
    pointer-events: none;
    animation: editorCaretBlink 1s step-end infinite;
  }

  .multi-caret-layer {
    position: absolute;
    inset: 0;
    z-index: 3;
    pointer-events: none;
    animation: editorCaretBlink 1s step-end infinite;
  }

  .multi-editor-caret {
    background-color: var(--color-caret, var(--text-color));
    animation: none;
  }

  @keyframes editorCaretBlink {
    0%, 50% {
      opacity: 1;
    }
    50.01%, 100% {
      opacity: 0;
    }
  }

  .render-mode .editor-viewport {
    background-color: var(--color-render-bg, var(--bg-editor));
  }

  .inline-color-picker-native {
    position: absolute;
    width: 1px;
    height: 1px;
    min-width: 0;
    min-height: 0;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: transparent;
    pointer-events: none;
    opacity: 0;
    outline: none;
    appearance: none;
    -webkit-appearance: none;
    overflow: hidden;
    clip: rect(0 0 0 0);
    clip-path: inset(100%);
    transform: scale(0);
    transform-origin: top left;
  }

  .inline-color-picker-native::-webkit-color-swatch-wrapper,
  .inline-color-picker-native::-webkit-color-swatch {
    width: 0;
    height: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  @keyframes fadeIn {
    from {
      opacity: 0;
      transform: scale(0.95);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  /* 하단 상태바 */
  .status-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background-color: var(--bg-window);
    height: 24px;
    border-top: 1px solid var(--border-color);
    font-size: 0.75rem;
    color: var(--text-muted);
    user-select: none;
    padding: 0 0.5rem;
    box-sizing: border-box;
  }

  .status-left {
    display: flex;
    align-items: center;
    flex: 1 1 auto;
    min-width: 0;
    margin-inline-end: 0.5rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .file-path {
    padding-left: 0.25rem;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .status-message {
    flex-shrink: 0;
    color: var(--text-color);
    padding-left: 0.25rem;
  }

  .file-path.with-status {
    margin-left: 0.5rem;
    padding-left: 0.5rem;
    border-left: 1px solid var(--border-color);
    color: var(--text-muted);
  }

  .status-right {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    height: 100%;
  }

  .status-item {
    padding: 0 12px;
    border-inline-start: 1px solid var(--border-color);
    display: flex;
    align-items: center;
    height: 100%;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .status-item.status-error {
    color: var(--color-error);
    font-weight: 600;
  }

  .status-item:first-child {
    border-inline-start: none;
  }
</style>
