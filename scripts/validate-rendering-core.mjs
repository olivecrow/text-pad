import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createServer } from 'vite';

const root = process.cwd();
const server = await createServer({
  root,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true }
});

function getSlowLineStarts(content) {
  const starts = [0];
  for (let offset = 0; offset < content.length; offset += 1) {
    if (content[offset] === '\n') starts.push(offset + 1);
  }
  return starts;
}

function slowContentOffsetToTextareaOffset(content, offset) {
  const target = Math.max(0, Math.min(offset, content.length));
  let textareaOffset = 0;
  for (let contentOffset = 0; contentOffset < target; contentOffset += 1) {
    if (content[contentOffset] === '\r' && content[contentOffset + 1] === '\n') continue;
    textareaOffset += 1;
  }
  return textareaOffset;
}

function slowTextareaOffsetToContentOffset(content, offset) {
  const textareaLength = content.replace(/\r\n/g, '\n').length;
  const target = Math.max(0, Math.min(offset, textareaLength));
  let textareaOffset = 0;

  for (let contentOffset = 0; contentOffset < content.length; contentOffset += 1) {
    if (textareaOffset >= target) return contentOffset;
    if (content[contentOffset] === '\r' && content[contentOffset + 1] === '\n') continue;
    textareaOffset += 1;
  }
  return content.length;
}

function flattenTokens(tokens) {
  return tokens.map((token) => token.children ? flattenTokens(token.children) : token.text || '').join('');
}

function createFakeRenderViewportScheduler() {
  let nextHandle = 1;
  const timeouts = new Map();
  const animationFrames = new Map();

  return {
    scheduler: {
      setTimeout(callback) {
        const handle = nextHandle;
        nextHandle += 1;
        timeouts.set(handle, callback);
        return handle;
      },
      clearTimeout(handle) {
        timeouts.delete(handle);
      },
      requestAnimationFrame(callback) {
        const handle = nextHandle;
        nextHandle += 1;
        animationFrames.set(handle, callback);
        return handle;
      },
      cancelAnimationFrame(handle) {
        animationFrames.delete(handle);
      }
    },
    get timeoutCount() {
      return timeouts.size;
    },
    get animationFrameCount() {
      return animationFrames.size;
    },
    flushTimeouts() {
      const callbacks = [...timeouts.values()];
      timeouts.clear();
      for (const callback of callbacks) callback();
    },
    flushAnimationFrame() {
      const callbacks = [...animationFrames.values()];
      animationFrames.clear();
      for (const callback of callbacks) callback();
    }
  };
}

try {
  const search = await server.ssrLoadModule('/src/lib/document-search.ts');
  const scriptColoring = await server.ssrLoadModule('/src/lib/script-coloring.ts');
  const mixedScripts = 'ABC 한글 漢字 かなカナ Привет Γειά مرحبا नमस्ते ไทย';
  assert.equal(scriptColoring.getScriptRuns(mixedScripts).map(run => run.text).join(''), mixedScripts);
  assert.deepEqual(
    scriptColoring.getScriptRuns(mixedScripts).filter(run => run.script).map(run => run.script),
    ['latin', 'hangul', 'han', 'kana', 'cyrillic', 'greek', 'arabic', 'devanagari', 'thai']
  );
  assert.deepEqual(scriptColoring.getScriptRuns('スーパー'), [{ text: 'スーパー', script: 'kana' }]);
  assert.deepEqual(scriptColoring.getWrapRuns('alpha-beta other').map(run => run.text).join(''), 'alpha-beta other');
  assert.equal(scriptColoring.getWrapRuns('alpha-beta other')[0].protect, true);
  assert.deepEqual(scriptColoring.getWrapRuns('one two 한글 three a-b next word'), [
    { text: 'one two 한글 three ', protect: false },
    { text: 'a-b', protect: true },
    { text: ' next word', protect: false }
  ]);
  assert.deepEqual(search.findDocumentMatches('Ouroboros\r\n**ouroboros**', 'ouroboros'), [
    { start: 13, end: 22 }
  ]);
  assert.deepEqual(search.findDocumentMatches('Ouroboros\r\n**ouroboros**', 'ouroboros', { caseSensitive: false }), [
    { start: 0, end: 9 }, { start: 13, end: 22 }
  ]);
  assert.deepEqual(search.findDocumentMatches('a.* aXx a.*', 'a.*'), [{ start: 0, end: 3 }, { start: 8, end: 11 }]);
  assert.deepEqual(search.findDocumentMatches('İ 😀 TEST test', 'test'), [{ start: 10, end: 14 }]);
  assert.deepEqual(search.findDocumentMatches('İ 😀 TEST test', 'test', { caseSensitive: false }), [
    { start: 5, end: 9 }, { start: 10, end: 14 }
  ]);
  assert.deepEqual(search.findDocumentMatches('aaaa', 'aa'), [{ start: 0, end: 2 }, { start: 2, end: 4 }]);
  assert.deepEqual(search.findDocumentMatches('hello', ''), []);
  assert.deepEqual(
    search.replaceAllDocumentMatches('Alpha alpha ALPHA', [{ start: 6, end: 11 }], '$&_$$_$1', 0),
    { content: 'Alpha $&_$$_$1 ALPHA', replacedCount: 1, targetStart: 6, targetEnd: 14 }
  );
  assert.deepEqual(
    search.replaceAllDocumentMatches('aa-aa-aa', [{ start: 0, end: 2 }, { start: 3, end: 5 }, { start: 6, end: 8 }], '', 1),
    { content: '--', replacedCount: 3, targetStart: 1, targetEnd: 1 }
  );
  assert.deepEqual(
    search.replaceAllDocumentMatches('unchanged', [], 'x', 0),
    { content: 'unchanged', replacedCount: 0, targetStart: 0, targetEnd: 0 }
  );
  assert.deepEqual(
    search.buildSearchScrollbarMarkers([
      { ratio: 0.9, active: false },
      { ratio: 0.1, active: false },
      { ratio: 0.105, active: true },
      { ratio: 0.5, active: false }
    ], 103, 3),
    [
      { top: 50, active: false },
      { top: 90, active: false },
      { top: 11, active: true }
    ]
  );
  assert.deepEqual(search.buildSearchScrollbarMarkers([{ ratio: 0.5, active: true }], 0, 3), []);
  assert.equal(search.findMatchFromOffset([{ start: 2 }, { start: 8 }, { start: 12 }], 8), 1);
  assert.equal(search.findMatchFromOffset([{ start: 2 }, { start: 8 }, { start: 12 }], 13), 3);
  assert.deepEqual(search.clipSearchRect({ left: 5, top: 5, width: 20, height: 20 },
    { left: 10, top: 10, width: 10, height: 10 }), { left: 10, top: 10, width: 10, height: 10 });
  assert.equal(search.clipSearchRect({ left: 0, top: 0, width: 5, height: 5 },
    { left: 10, top: 10, width: 10, height: 10 }), null);
  assert.deepEqual(search.getDelimitedSearchCells('"a""b",c\r\n"d\r\ne",f', ','), [
    { row: 0, column: 0, offsets: [1, 2, 4, 5] }, { row: 0, column: 1, offsets: [7, 8] },
    { row: 1, column: 0, offsets: [11, 12, 14, 15] }, { row: 1, column: 1, offsets: [17, 18] }
  ]);
  const offsets = await server.ssrLoadModule('/src/lib/text-offset-index.ts');
  const geometry = await server.ssrLoadModule('/src/lib/rendered-text-geometry.ts');
  const documentFormats = await server.ssrLoadModule('/src/lib/document-formats.ts');
  const delimited = await server.ssrLoadModule('/src/lib/delimited-table.ts');
  const markdownTables = await server.ssrLoadModule('/src/lib/markdown-table.ts');
  const tables = await server.ssrLoadModule('/src/lib/table-document.ts');
  const tableColumns = await server.ssrLoadModule('/src/lib/table-column-layout.ts');
  assert.deepEqual(tableColumns.getTableColumnTextWeights({ rows: [['H', 'Name', ''], ['한😀', '\r\nabc'], ['z']] }), [2, Math.sqrt(7), 0]);
  // 내용이 16배 많아도 자동 너비는 4배만 배분하고, 수동 너비에는 보정을 반복하지 않는다.
  const softenedWeights = tableColumns.getTableColumnTextWeights({ rows: [['x', 'x'.repeat(16)]] });
  assert.deepEqual(tableColumns.allocateTableColumnWidths(softenedWeights, 1000), [200, 800]);
  assert.deepEqual(tableColumns.allocateTableColumnWidths([1, 3], 400), [100, 300]);
  assert.deepEqual(tableColumns.allocateTableColumnWidths([0, 1, 9], 500), [100, 100, 300]);
  assert.deepEqual(tableColumns.allocateTableColumnWidths([0, 0, 0], 600), [200, 200, 200]);
  assert.deepEqual(tableColumns.allocateTableColumnWidths([0], 457), [457]);
  assert.deepEqual(tableColumns.allocateTableColumnWidths(Array(20).fill(1), 457), Array(20).fill(100));
  assert.deepEqual(tableColumns.allocateTableColumnWidths([], 500), []);
  for (const available of [457, 600, 1000, 1800]) {
    const weights = [1, 300, 0, 50, 4, 160, 20];
    const widths = tableColumns.allocateTableColumnWidths(weights, available);
    assert.ok(widths.every((width) => width >= 100));
    assert.ok(Math.abs(widths.reduce((sum, width) => sum + width, 0) - Math.max(available, weights.length * 100)) < 0.001);
    if (widths[1] > 100 && widths[5] > 100) {
      assert.ok(Math.abs(widths[1] / widths[5] - weights[1] / weights[5]) < 0.001);
    }
  }
  const parseTables = (content, limit = 2000) => markdownTables.parseMarkdownTables(
    content, offsets.createTextOffsetIndex(content).lineStartOffsets, limit
  );
  for (const newline of ['\n', '\r\n']) {
    const source = ['before', '', '| Name | Count |', '| :--- | ---: |', '| A\\|B | 2 |', '', 'after'].join(newline);
    const [block] = parseTables(source);
    assert.ok(block);
    assert.deepEqual(block.document.rows, [['Name', 'Count'], ['A|B', '2']]);
    assert.deepEqual(block.document.columnAlignments, ['left', 'right']);
    assert.equal(block.lineEnding, newline);
    for (const value of ['new | value', ' trailing ', '  ', '\tvalue\t', 'line\nnext', '\\|', '<br>', '<img src=x onerror=alert(1)>', '&amp;', '&lt;kbd&gt;', '\\*literal\\*', '`<br>`', '**bold** <kbd>Ctrl</kbd>']) {
      const next = markdownTables.replaceMarkdownTable(source, block,
        tables.updateTableCell(block.document, 1, 0, value), { row: 1, column: 0 });
      assert.equal(parseTables(next)[0].document.rows[1][0], value === '<br>' ? '\n' : value);
      assert.equal(next, source.slice(0, block.cells[1][0].start)
        + markdownTables.encodeMarkdownTableCell(value) + source.slice(block.cells[1][0].end));
    }
    const moved = tables.moveTableColumn(block.document, 0, 1);
    assert.deepEqual(moved.columnAlignments, ['right', 'left']);
    const movedSource = markdownTables.replaceMarkdownTable(source, block, moved);
    assert.deepEqual(parseTables(movedSource)[0].document, moved);
    assert.ok(movedSource.startsWith(`before${newline}${newline}`));
    assert.ok(movedSource.endsWith(`${newline}${newline}after`));
    assert.equal(markdownTables.replaceMarkdownTable('changed', block, moved), 'changed');
    const pipeOffset = block.cells[1][0].offsets[2];
    assert.equal(source.slice(block.cells[1][0].start, pipeOffset), 'A\\|');
  }
  assert.equal(parseTables('a | b\n--- | ---\nx | y').length, 1);
  assert.equal(parseTables('| a |\n| :---: |').length, 1);
  assert.deepEqual(parseTables('| a | b |\n| - | - |\n| x |')[0].document.rows[1], ['x', '']);
  for (const source of [
    '| --- | --- |', '| a | b |\n| --- |', '| a | b |\n| -- x | --- |',
    '    | a |\n    | --- |', '> | a |\n> | --- |',
    '```md\n| a |\n| --- |\n```', '~~~\n| a |\n| --- |\n~~~',
    '<!--\n| a |\n| --- |\n-->', '| a |\n| --- |\n| x | y |',
    '- item\n\n  | a | b |\n  | --- | --- |\n  | x | y |'
  ]) assert.equal(parseTables(source).length, 0, source);
  assert.equal(parseTables('| a | b |\n| --- | --- |\n| x | y |', 3).length, 0);
  const repeatedTable = '| a | b |\n| --- | --- |\n| x | y |\n\n';
  assert.equal(parseTables(repeatedTable.repeat(2), 4).length, 1);
  assert.equal(parseTables('| a |\n| --- |\n\n```\n| b |\n| --- |\n```').length, 1);
  assert.equal(parseTables('- item\n\n  indented\n\n| a |\n| --- |').length, 1);
  const budgets = await server.ssrLoadModule('/src/lib/render-budgets.ts');
  const prettyCache = documentFormats.createDocumentRenderCache();
  const prettyParse = (content, formatId, extra = {}) => documentFormats.parseDocumentForRender(content, {
    pathOrName: null, formatId, tabSize: 4,
    lineStartOffsets: offsets.createTextOffsetIndex(content).lineStartOffsets,
    renderCache: prettyCache, ...extra
  }).lines;
  const prettySamples = [
    ['json', '{"id":9007199254740993,"id":1e+09,"text":"a,b {c} \\"quote\\"","a":[true,null,{},[]]}'],
    ['jsonc', '{/* {,} */"x":[1,2,],"url":"https://a/b",}'],
    ['jsonlines', '{"x":[1,2]}\r\n{"x":[3,4]}\r\n'],
    ['yaml', '{name: test, items: [1,2], literal: "{a,b}"}'],
    ['yaml', 'list: [one, two, {name: three}]\ntext: |\n  [a,b]\nother: [x,y]'],
    ['toml', '[section]\nitems = [{name="a,b",value=1},{name="b",value=2}] # {,}'],
    ['xml', '<?xml version="1.0"?><root><item a="x>y">text &amp; data</item><!-- <,> --><empty/></root>'],
    ['xml', '<root><p>Hello <b>world</b>!</p><data><![CDATA[<a>,b]]></data><end/></root>']
  ];
  for (const [format, source] of prettySamples) {
    const lines = prettyParse(source, format);
    assert.ok(lines.some(line => line.prettyRows), `${format}: expected structured rows`);
    const sourceLines = source.split(/\r?\n/);
    for (const [index, line] of lines.entries()) {
      assert.equal(flattenTokens(line.tokens), sourceLines[index]);
      if (!line.prettyRows) continue;
      assert.equal(line.prettyRows.map(row => flattenTokens(row.tokens)).join(''), sourceLines[index]);
      for (const row of line.prettyRows) {
        assert.equal(flattenTokens(row.tokens), source.slice(row.start, row.end));
        for (const token of row.tokens) assert.equal(token.text, source.slice(token.start, token.end));
      }
      assert.deepEqual(prettyParse(source, format, { lineRange: { startLine: index, endLine: index } })[0], line);
    }
    assert.ok(prettyParse(source, format, { renderEnabled: false }).every(line => !line.prettyRows));
  }
  for (const [format, source] of [
    ['json', '{"a":[1,2}'], ['json', '{"a":"unterminated'], ['json', '{}'],
    ['json', '['.repeat(65) + '1' + ']'.repeat(65)],
    ['json', '[' + Array(2100).fill('1').join(',') + ']'],
    ['yaml', 'text: |\n  [a,b]\n  {x: y,z: w}'],
    ['yaml', 'text: "hello\n  [a,b]"'],
    ['toml', 'text = """\n[a,b]\n"""'],
    ['xml', '<p>Hello <b>world</b>!</p>'],
    ['xml', '<root xml:space="preserve">\n<a><b/><c/></a>\n</root>'],
    ['plain', '{"a":[1,2]}'], ['csv', 'one,two,three']
  ]) assert.ok(prettyParse(source, format).every(line => !line.prettyRows), `${format}: ${source.slice(0, 80)}`);
  const xmlMixedRows = prettyParse('<root><p>Hello <b>world</b>!</p><end/></root>', 'xml')[0].prettyRows;
  assert.deepEqual(xmlMixedRows.map(row => flattenTokens(row.tokens)), ['<root>', '<p>Hello <b>world</b>!</p>', '<end/>', '</root>']);
  const listMarkers = await server.ssrLoadModule('/src/lib/list-markers.ts');
  const checkboxMarkers = await server.ssrLoadModule('/src/lib/checkbox-markers.ts');
  const textFormatting = await server.ssrLoadModule('/src/lib/text-formatting.ts');
  const textChanges = await server.ssrLoadModule('/src/lib/text-change.ts');
  const editorInput = await server.ssrLoadModule('/src/lib/editor-input.ts');
  const editorCommands = await server.ssrLoadModule('/src/lib/editor-command-pipeline.ts');
  const editorDuplication = await server.ssrLoadModule('/src/lib/editor-duplication.ts');
  const editorLayout = await server.ssrLoadModule('/src/lib/editor-layout.ts');
  const editorScrollExtent = await server.ssrLoadModule('/src/lib/editor-scroll-extent.ts');
  const renderViewport = await server.ssrLoadModule('/src/lib/render-viewport-controller.ts');
  const boundedCollections = await server.ssrLoadModule('/src/lib/bounded-collections.ts');
  const documentStats = await server.ssrLoadModule('/src/lib/document-stats.ts');
  const editorUndo = await server.ssrLoadModule('/src/lib/editor-undo.ts');
  const multiCaret = await server.ssrLoadModule('/src/lib/multi-caret.ts');
  const multiBefore = multiCaret.multiCaretSnapshot('abc\r\ndef', {
    ranges: [{ anchor: 1, head: 1 }, { anchor: 6, head: 6 }], primary: 1
  });
  const multiAfter = multiCaret.replaceAtCarets(multiBefore.content, multiBefore.multiCaret,
    [{ start: 1, end: 1, text: '한' }, { start: 6, end: 6, text: '한' }]);
  assert.equal(multiAfter.content, 'a한bc\r\nd한ef');
  assert.deepEqual(multiAfter.multiCaret.ranges, [{ anchor: 2, head: 2 }, { anchor: 8, head: 8 }]);
  const multiHistory = new editorUndo.EditorUndoHistory(multiBefore);
  multiHistory.record(multiBefore, multiAfter);
  const restoredMultiHistory = editorUndo.EditorUndoHistory.fromState(multiAfter, multiHistory.exportState());
  assert.deepEqual(restoredMultiHistory.undo(multiAfter), multiBefore);
  assert.deepEqual(restoredMultiHistory.redo(multiBefore), multiAfter);
  assert.deepEqual(multiCaret.normalizeMultiCaret({
    ranges: [{ anchor: 1, head: 3 }, { anchor: 4, head: 2 }, { anchor: 6, head: 6 }, { anchor: 6, head: 6 }], primary: 1
  }, 7), { ranges: [{ anchor: 4, head: 1 }, { anchor: 6, head: 6 }], primary: 0 });
  assert.equal(multiCaret.adjacentTextOffset('a👨‍👩‍👧b', 9, -1), 1);
  assert.equal(multiCaret.adjacentTextOffset('a\r\nb', 3, -1), 1);
  assert.equal(multiCaret.adjacentTextOffset('\na', 0, 1), 1);
  assert.deepEqual(multiCaret.splitCaretPaste('one\r\ntwo', 2), ['one', 'two']);
  assert.deepEqual(multiCaret.splitCaretPaste('one\ntwo', 3), ['one\ntwo', 'one\ntwo', 'one\ntwo']);
  assert.equal(multiCaret.replaceAtCarets('abcdef', multiBefore.multiCaret,
    [{ start: 1, end: 4, text: '' }, { start: 2, end: 5, text: '' }]).content, 'af');
  const diagnosticClient = await server.ssrLoadModule('/src/lib/document-diagnostic-client.ts');
  const autoPair = await server.ssrLoadModule('/src/lib/auto-pair.ts');
  const jsonPairEnter = await server.ssrLoadModule('/src/lib/json-pair-enter.ts');
  const pairedDelimiterHighlighting = await server.ssrLoadModule('/src/lib/paired-delimiter-highlighting.ts');
  const arrowSubstitution = await server.ssrLoadModule('/src/lib/arrow-substitution.ts');
  const markdownHeadingEdit = await server.ssrLoadModule('/src/lib/markdown-heading-edit.ts');
  const tokenizer = await server.ssrLoadModule('/src/lib/render-tokenizer.ts');
  const markdownRich = await server.ssrLoadModule('/src/lib/markdown-rich-text.ts');
  const { MarkdownPresentationCache } = await server.ssrLoadModule('/src/lib/markdown-presentation.ts');
  const { deleteRenderedSelection, replaceMarkdownSelection, getMarkdownDeletionRange } = await server.ssrLoadModule('/src/lib/markdown-edit.ts');
  const { renderMappedMarkdown } = await server.ssrLoadModule('/src/lib/markdown-source-renderer.ts');
  const { RenderTextIndex, getInlineEditIndex, getListBreakOffset, getMarkdownEditIndex, withDisclosureState, renderedDeletion }
    = await server.ssrLoadModule('/src/lib/render-edit-model.ts');
  const { selectionCaret, caretSelection } = await server.ssrLoadModule('/src/lib/editor-selection.ts');
  // 드래그 양 끝이 숨긴 백틱의 안쪽에 있어도 코드 전체 삭제는 표식을 남기지 않는다.
  for (const suffix of ['', ' **강조**', ' user@example.com']) {
    for (const [ticks, body] of [['`', 'abc'], ['``', 'a`b']]) {
      const source = '앞 ' + ticks + body + ticks + ' 뒤' + suffix;
      const { regions, blocks } = new MarkdownPresentationCache().get(source, [0]);
      const index = blocks.length ? getMarkdownEditIndex(blocks[0]) : getInlineEditIndex(source, true);
      const erase = (start, end) => deleteRenderedSelection(source, { start, end }, regions, false,
        () => ({ start: 0, end: source.length, index }));
      const start = source.indexOf(body), end = start + body.length;
      assert.deepEqual(erase(start, end), { content: '앞  뒤' + suffix, selection: { start: 2, end: 2 } });
      assert.equal(erase(1, end + ticks.length + 1).content, '앞뒤' + suffix);
      assert.equal(erase(start + 1, end - 1).content, source.replace(body, body[0] + body[2]));
      assert.equal(erase(1, start + 1).content, '앞' + ticks + body.slice(1) + ticks + ' 뒤' + suffix);
    }
  }
  for (const newline of ['\n', '\r\n']) {
    const rich = ['1. user@example.com', '    ', '    ', '    - 하위', '2. 다음'].join(newline);
    const index = new RenderTextIndex(renderMappedMarkdown(rich));
    const blank = rich.indexOf(newline) + newline.length + 4;
    for (const offset of [blank, blank + newline.length + 4]) assert.equal(index.boundary(offset), offset);
    const pending = ['1. user@example.com', '    설명', '    - ', '2. 다음'].join(newline);
    const position = pending.indexOf('- ') + 2;
    assert.equal(new RenderTextIndex(renderMappedMarkdown(pending)).boundary(position), position);

    // 닫는 서식이 빈 숫자 항목의 본문으로 넘어가면 이후 Enter마다 번호가 계속 생긴다.
    for (const body of ['**하위**', '[하위](https://example.com)', '`하위`', '<b>하위</b>']) {
      const source = ['- 상위', '    1. ' + body, '- 다음'].join(newline);
      const { blocks } = new MarkdownPresentationCache().get(source, getSlowLineStarts(source));
      const start = source.indexOf('    1.');
      const end = source.indexOf(newline, start);
      const region = blocks.length
        ? { ...blocks[0], index: getMarkdownEditIndex(blocks[0]) }
        : { start, end, index: getInlineEditIndex(source.slice(start, end), true) };
      const caret = source.indexOf('하위') + 2;
      assert.equal(getListBreakOffset(source, region, caret, end), end, body);
      assert.equal(getListBreakOffset(source, region, caret - 1, end), caret - 1, body);
    }
    // 아래에 자식이 남아 있어도 새 번호, 복원한 상위 표식, 목록 종료 줄에 커서를 둔다.
    for (const [prefix, child] of [['    2. ', '        - 자식'], ['- ', '    1. 다음'], ['', '- 다음']]) {
      const before = ['- user@example.com', '    1. 첫째', prefix].join(newline);
      const mapped = new RenderTextIndex(renderMappedMarkdown(before + newline + child));
      assert.equal(mapped.boundary(before.length), before.length);
    }
  }
  {
    const backward = { start: 3, end: 6, direction: 'backward' };
    assert.deepEqual(selectionCaret(backward), { anchor: 6, head: 3 });
    assert.deepEqual(caretSelection(selectionCaret(backward)), backward);
    const before = { content: 'abcdef', selection: backward };
    const after = { content: 'abcX', selection: { start: 4, end: 4 } };
    const history = new editorUndo.EditorUndoHistory(before);
    history.record(before, after);
    const restored = editorUndo.EditorUndoHistory.fromState(after, history.exportState());
    assert.deepEqual(restored.undo(after), before);
    assert.deepEqual(restored.redo(before), after);
    const native = getInlineEditIndex('  **a👩‍💻b**  ', true);
    assert.equal(native.boundary(0), 0); // 문단 해석기의 공백 정규화를 가져오지 않는다.
    assert.equal(native.boundary(3, 1), 4);
    assert.deepEqual(native.deletion(5, 1), { start: 5, end: 10 });
    const source = '<p>&amp;👩‍💻</p>';
    const region = new MarkdownPresentationCache().get(source, [0]).blocks[0];
    const index = getMarkdownEditIndex(region);
    assert.equal(index.boundary(source.length, 1), 13);
    assert.deepEqual(index.deletion(8, 1), { start: 8, end: 13 });
    assert.deepEqual(renderedDeletion(source, { start: 0, end: source.length, index }, 3, -1), { start: 3, end: 3 });
    for (const newline of ['\n', '\r\n']) {
      const folded = `<details>${newline}<summary>Title</summary>${newline}${newline}Hidden${newline}</details>`;
      const mapped = renderMappedMarkdown(folded, {});
      const closed = new RenderTextIndex(mapped);
      assert.equal(closed.boundary(folded.length), folded.indexOf('Title') + 5);
      const opened = withDisclosureState(closed, [true]);
      assert.ok(opened.boundary(folded.length) > folded.indexOf('Hidden'));
    }
  }

  for (const newline of ['\n', '\r\n']) {
    for (const prefix of ['> ', '> - ']) {
      const continuation = prefix === '> ' ? prefix : '>   ';
      const source = [prefix + '| A | B |', continuation + '| --- | --- |', continuation + '| x\\|y | `c\\|d` |', continuation + '| missing |'].join(newline);
      const rendered = renderMappedMarkdown(source, {});
      for (const [text, raw] of [['x|y', 'x\\|y'], ['c|d', 'c\\|d']]) {
        const index = rendered.texts.indexOf(text);
        const start = source.indexOf(raw);
        assert.ok(index >= 0, `missing escaped table text: ${text}`);
        assert.deepEqual(rendered.maps[index], [start, start + 1, start + 3, start + 4]);
      }
      assert.ok(rendered.html.includes('<table>'));
      assert.ok(rendered.maps.flat().every(Number.isFinite));
    }
  }
  {
    const source = '<p><b>abc</b><i>def</i></p>';
    const model = new MarkdownPresentationCache().get(source, getSlowLineStarts(source));
    assert.equal(replaceMarkdownSelection(source, { start: 7, end: 18 }, '', model.regions).content, '<p><b>a</b><i>f</i></p>');
    assert.equal(replaceMarkdownSelection(source, { start: 6, end: 19 }, '', model.regions).content, '<p><b></b><i></i></p>');
    assert.equal(replaceMarkdownSelection(source, { start: 0, end: source.length }, '', model.regions).content, '');
    const empty = renderMappedMarkdown('<b></b>', {});
    assert.ok(empty.html.includes('&lt;b&gt;'));
    assert.ok(empty.html.includes('&lt;/b&gt;'));
    assert.ok(renderMappedMarkdown('<b> </b>', {}).html.includes('<b>'));
    assert.ok(!renderMappedMarkdown('`<b></b>`', {}).html.includes('<b>'));
    assert.ok(renderMappedMarkdown('[](https://example.com)', {}).html.includes('[](https://example.com)'));
    const richSource = '<b>&amp;👨‍👩‍👧</b>';
    const richRegion = new MarkdownPresentationCache().get(richSource, [0]).regions[0];
    assert.deepEqual(getMarkdownDeletionRange(richRegion, 3, 1), { start: 3, end: 8 });
    assert.deepEqual(getMarkdownDeletionRange(richRegion, 16, -1), { start: 8, end: 16 });
    assert.equal(editorInput.getEditorInputMergeKey('insertFromPaste', false, false), null);
    assert.equal(editorInput.getEditorInputMergeKey('insertText', false, false), 'insert-text');
    assert.equal(editorInput.getEditorInputMergeKey('insertCompositionText', true, true), 'composition');
  }
  {
    const cache = new MarkdownPresentationCache();
    let source = '<p>hello</p>\r\n\r\nplain **bold** text\r\n\r\n| a | b |\r\n|---|---|\r\n| x | y |\r\n\r\n[label][ref]\r\n\r\n[ref]: https://example.com';
    let previous = cache.get(source, getSlowLineStarts(source));
    for (const [before, after] of [['hello', 'helloo'], ['bold', 'bolded'], ['helloo', 'h'], ['[ref]: https://example.com', '[ref]: https://example.org'], ['h</p>', 'h<br>new</p>']]) {
      const next = source.replace(before, after);
      const value = cache.get(next, getSlowLineStarts(next), textChanges.getTextChange(source, next));
      const fresh = new MarkdownPresentationCache().get(next, getSlowLineStarts(next));
      assert.deepEqual(value, fresh, `incremental Markdown parity: ${before}`);
      if (before === 'hello') assert.equal(value.environment, previous.environment);
      previous = value; source = next;
    }
    for (const [before, after] of [
      ['<p>text</p>\n\n[link](https://example.com)', '<script>text</p>\n\n[link](https://example.com)'],
      ['first **bold**\nsecond\n\nlast', 'first **bold**\n\nsecond\n\nlast'],
      ['[label][ref]\n\n[ref]: https://example.com', '[label][new]\n\n[ref]: https://example.com']
    ]) {
      cache.get(before, getSlowLineStarts(before));
      assert.deepEqual(cache.get(after, getSlowLineStarts(after), textChanges.getTextChange(before, after)),
        new MarkdownPresentationCache().get(after, getSlowLineStarts(after)), 'structural edit must match a fresh parse');
    }
    const large = Array.from({ length: 15000 }, (_, i) => `Paragraph ${i}: **bold** and [label](https://example.com) with repeated text.\n\n`).join('');
    cache.get(large, getSlowLineStarts(large));
    const next = large.replace('Paragraph 0:', 'Paragraph 0x:');
    const start = performance.now();
    const value = cache.get(next, getSlowLineStarts(next), textChanges.getTextChange(large, next));
    const elapsed = performance.now() - start;
    assert.ok(cache.inspectedCharacters < 200, `local typing reparsed ${cache.inspectedCharacters} characters`);
    assert.deepEqual(value, new MarkdownPresentationCache().get(next, getSlowLineStarts(next)));
    console.log(`Markdown local edit: ${large.length} chars, ${cache.inspectedCharacters} reparsed, ${elapsed.toFixed(1)} ms`);
  }
  {
    const cache = new MarkdownPresentationCache();
    for (const nested of ['Check `code`', 'Read [docs](https://example.com)']) {
      const source = Array.from({ length: 600 }, (_, index) => [
        '## Heading ' + index, '', '- [] Review build ' + index, '  - [V] ' + nested, ''
      ].join('\r\n')).join('\r\n');
      cache.get(source, getSlowLineStarts(source));
      let before = source;
      for (const section of [0, 440, 550]) {
        const offset = before.indexOf('Review build ' + section + '\r\n') + 'Review bu'.length;
        const edited = before.slice(0, offset) + 'X' + before.slice(offset);
        const updated = cache.get(edited, getSlowLineStarts(edited), textChanges.getTextChange(before, edited));
        const fresh = new MarkdownPresentationCache().get(edited, getSlowLineStarts(edited));
        assert.deepEqual(updated, fresh, 'local list edit keeps rich blocks, references and original offsets');
        // 표시 한도 밖의 링크 목록은 여전히 전체 해석으로 일관성을 확인한다.
        if (section < 500 || !nested.includes('https://')) assert.ok(cache.inspectedCharacters < 120);
        before = edited;
      }
    }
  }
  {
    // 제목·글머리가 있는 마크다운 문서의 일반 텍스트 문단 편집과 줄 시작 조합도 국소 경로를 사용한다.
    for (const newline of ['\n', '\r\n']) {
      const cache = new MarkdownPresentationCache();
      const base = Array.from({ length: 120 }, (_, i) => [
        `# 섹션 제목 ${i + 1}`,
        `- 항목 ${i + 1}`,
        `일반 문단 텍스트입니다. 여기에는 서식이 없습니다.`
      ].join(newline)).join(newline + newline);
      let source = base + newline + newline + 'ㅇ';
      cache.get(source, getSlowLineStarts(source));
      const steps = ['아', '안', '안ㄴ', '안녀', '안녕', '안녕 ', '안녕 ㅎ', '안녕 하', '안녕 하ㅅ', '안녕 하세', '안녕 하세ㅇ', '안녕 하세요'];
      const tailStart = base.length + newline.length * 2;
      for (const tail of steps) {
        const next = source.slice(0, tailStart) + tail;
        const updated = cache.get(next, getSlowLineStarts(next), textChanges.getTextChange(source, next));
        const fresh = new MarkdownPresentationCache().get(next, getSlowLineStarts(next));
        assert.deepEqual(updated, fresh, `plain paragraph local edit parity (${tail})`);
        assert.ok(cache.inspectedCharacters < 40, `plain paragraph reparsed ${cache.inspectedCharacters} chars for "${tail}"`);
        source = next;
      }
      // 구조가 바뀌는 입력(링크화, 4칸 코드 블록, 순서 목록, 제목 앞 글자 추가, 빈 줄화)은 전체 해석과 일치한다.
      for (const [before, after] of [
        ['# 제목\n\nfoo', '# 제목\n\nfoo.com'],
        ['# 제목\n\n   text', '# 제목\n\n    text'],
        ['# 제목\n\n1', '# 제목\n\n1. '],
        ['# 제목\n둘째 줄', 'a# 제목\n둘째 줄'],
        ['# 제목\n\n한글', '# 제목\n\n']
      ]) {
        const c = new MarkdownPresentationCache();
        c.get(before, getSlowLineStarts(before));
        assert.deepEqual(
          c.get(after, getSlowLineStarts(after), textChanges.getTextChange(before, after)),
          new MarkdownPresentationCache().get(after, getSlowLineStarts(after)),
          `structural boundary parity: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`
        );
      }
    }
    // 여러 줄 인용문/강조/링크의 줄 끝 공백, 빈 인용 줄, 복합 목록 빈 항목도 정확한 경계를 가진다.
    for (const newline of ['\n', '\r\n']) {
      for (const [source, expectedOffsets] of [
        [`> 첫줄 ${newline}> 둘째`, [4, 5]],
        [`> 첫줄  ${newline}> 둘째`, [4, 5, 6]],
        [`**첫줄  ${newline}둘째**`, [4, 5, 6]],
        [`a@b.com  ${newline}둘째`, [7, 8, 9]],
        [`> 인용문  ${newline}> `, [5, 6, 7, `> 인용문  ${newline}> `.length]],
        [`> `, [2]],
        [`- [링크](https://example.com)${newline}- `, [`- [링크](https://example.com)${newline}- `.length]]
      ]) {
        const index = new RenderTextIndex(renderMappedMarkdown(source, {}));
        for (const offset of expectedOffsets) {
          assert.equal(index.boundary(offset, 0), offset, `missing boundary ${offset} in ${JSON.stringify(source)}`);
        }
      }
    }
    // 변경 없는 줄은 캐시된 ParsedLine 참조를 재사용하고, editor-session은 동일 값 갱신 시 참조를 유지한다.
    const lineCache = documentFormats.createDocumentRenderCache();
    const docBefore = '# 제목\n- 항목 1\n일반 줄 ㅇ';
    const docAfter = '# 제목\n- 항목 1\n일반 줄 아';
    const r1 = documentFormats.parseDocumentForRender(docBefore, {
      pathOrName: 'note.md', formatId: 'markdown', tabSize: 4,
      lineStartOffsets: getSlowLineStarts(docBefore), renderCache: lineCache
    });
    const r2 = documentFormats.parseDocumentForRender(docAfter, {
      pathOrName: 'note.md', formatId: 'markdown', tabSize: 4,
      lineStartOffsets: getSlowLineStarts(docAfter), renderCache: lineCache,
      contentChange: textChanges.getTextChange(docBefore, docAfter)
    });
    assert.equal(r2.lines[0], r1.lines[0]);
    assert.equal(r2.lines[1], r1.lines[1]);
    assert.notEqual(r2.lines[2], r1.lines[2]);
    const editorSessionMod = await server.ssrLoadModule('/src/lib/editor-session.ts');
    const session = editorSessionMod.createEditorSession({
      id: 'tab-1', filePath: null, fileName: 'Untitled', fileContent: 'hi',
      selectedDocumentFormatId: 'markdown', encoding: 'utf8', isDirty: false,
      scrollTop: 0, scrollLeft: 0, selectionStart: 0, selectionEnd: 0, cursorLine: 1, cursorCol: 1, caretOffset: 0
    });
    assert.equal(editorSessionMod.updateEditorTab(session, 'tab-1', { scrollTop: 0, scrollLeft: 0 }), session);
    assert.notEqual(editorSessionMod.updateEditorTab(session, 'tab-1', { scrollTop: 10 }), session);
  }
  const emphasisCases = [
    ['*italic* **bold**', ['emphasis', 'strong']],
    ['**bold *nested* end**', ['strong', 'emphasis']],
    ['*italic **nested** end*', ['emphasis', 'strong']],
    ['***both*** ___both___', ['emphasis', 'strong', 'emphasis', 'strong']],
    ['"**quoted**" and \'*quoted*\'', ['strong', 'emphasis']],
    ['a_b_c a__b__c * spaced * ** spaced **', []],
    ['\\*literal\\* **closed** unmatched*', ['strong']],
    ['``*literal* ` **literal**`` **bold**', ['strong']],
    ['~~old **bold**~~', ['strike', 'strong']],
    ['**한글 *중첩😀* 강조**', ['strong', 'emphasis']]
  ];
  const emphasisTypes = (tokens) => tokens.flatMap((token) => [
    ...(['strong', 'emphasis', 'strike'].includes(token.type) ? [token.type] : []),
    ...emphasisTypes(token.children || [])
  ]);
  for (const [source, expected] of emphasisCases) {
    const tokens = tokenizer.tokenizeLine(source, { markdown: { hideHeadingMarkers: true } });
    assert.equal(flattenTokens(tokens), source, 'Emphasis must preserve every source character');
    assert.deepEqual(emphasisTypes(tokens), expected, source);
  }
  for (const newline of ['\n', '\r\n']) {
    const quote = ['> first', '> **second**', '>', '> > nested', '> tail'].join(newline);
    const source = `before${newline}${newline}${quote}${newline}${newline}after`;
    const blocks = markdownRich.parseMarkdownRichBlocks(source, getSlowLineStarts(source));
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0].source, quote);
    assert.equal(source.slice(blocks[0].start, blocks[0].end), quote);
    const multiline = `**first${newline}second**`;
    assert.equal(markdownRich.parseMarkdownRichBlocks(multiline, getSlowLineStarts(multiline))[0].source, multiline);
    const singleLineBoldInMultilineCheckbox = `[] first${newline}[] aaa**bold**bbb`;
    assert.equal(
      markdownRich.parseMarkdownRichBlocks(
        singleLineBoldInMultilineCheckbox,
        getSlowLineStarts(singleLineBoldInMultilineCheckbox)
      ).length,
      0
    );
    const richCheckboxSource = `[] <u>under</u>${newline}[V] [link](https://example.com)`;
    const richCheckboxMapped = renderMappedMarkdown(richCheckboxSource, {});
    const richCheckboxEntries = [...(richCheckboxMapped.checkboxSpans?.values() ?? [])];
    assert.equal(richCheckboxEntries.length, 2);
    assert.deepEqual(richCheckboxEntries.map(entry => ({
      text: richCheckboxSource.slice(entry.start, entry.end),
      checked: entry.checked
    })), [
      { text: '[]', checked: false },
      { text: '[V]', checked: true }
    ]);
  }
  for (const source of ['```md\n> literal **text**\n```', '    > literal', '\\> literal']) {
    assert.equal(markdownRich.parseMarkdownRichBlocks(source, getSlowLineStarts(source)).length, 0, source);
  }

  const numberHighlightSamples = [
    ['asdf123 123asdf asdf123asdf 한글123끝', ['123', '123', '123', '123']],
    ['id_123', ['123']],
    ['123_id', ['123']],
    ['asdf 1e 23e41 ewqd', ['1', '23', '41']],
    ['v12.34kg -56.78 90', ['12.34', '56.78', '90']],
    ['#123456 word#123456 #123456, #1234567', ['123456', '123456', '1234567']],
    ['"word123" `word456` (word789)', ['123', '456', '789']],
    ['1. item23', ['23']],
    ['asdf1231523'.repeat(200), Array(200).fill('1231523')]
  ];
  const collectTokensOfType = (tokens, type) => tokens.flatMap((token) => [
    ...(token.type === type ? [token.text] : []),
    ...collectTokensOfType(token.children || [], type)
  ]);
  for (const formatId of ['plain', 'markdown']) {
    for (const [content, expectedNumbers] of numberHighlightSamples) {
      const rendered = documentFormats.parseDocumentForRender(content, {
        pathOrName: 'numbers', formatId, tabSize: 4, lineStartOffsets: [0]
      });
      const tokens = rendered.lines[0].tokens;
      assert.deepEqual(collectTokensOfType(tokens, 'number'), expectedNumbers,
        `${formatId} should highlight digit runs next to letters without changing other syntax`);
      assert.equal(flattenTokens(tokens), content, `${formatId} number highlighting must preserve source text`);
      if (content.startsWith('#123456 ')) {
        assert.deepEqual(collectTokensOfType(tokens, 'color'), ['#123456']);
      }
    }
  }
  const numberedComment = documentFormats.parseDocumentForRender('<!-- word123 #123456 --> word789', {
    pathOrName: 'numbers.md', formatId: 'markdown', tabSize: 4, lineStartOffsets: [0]
  });
  assert.deepEqual(collectTokensOfType(numberedComment.lines[0].tokens, 'number'), ['789']);
  assert.deepEqual(collectTokensOfType(numberedComment.lines[0].tokens, 'color'), ['#123456']);

  const offsetSamples = [
    '',
    'plain text',
    'first\nsecond\n',
    'first\r\nsecond\r\n',
    'first\r\nsecond\nthird\r\nfourth',
    '\r\n\r\n'
  ];

  for (const content of offsetSamples) {
    const index = offsets.createTextOffsetIndex(content);
    assert.equal(index.textareaValue, content.replace(/\r\n/g, '\n'));
    assert.deepEqual(index.lineStartOffsets, getSlowLineStarts(content));

    for (let offset = -1; offset <= content.length + 1; offset += 1) {
      assert.equal(
        offsets.contentOffsetToTextareaOffset(index, offset),
        slowContentOffsetToTextareaOffset(content, offset),
        `content-to-textarea mismatch at ${offset} for ${JSON.stringify(content)}`
      );
    }
    for (let offset = -1; offset <= index.textareaValue.length + 1; offset += 1) {
      assert.equal(
        offsets.textareaOffsetToContentOffset(index, offset),
        slowTextareaOffsetToContentOffset(content, offset),
        `textarea-to-content mismatch at ${offset} for ${JSON.stringify(content)}`
      );
    }
  }

  const commandTrace = [];
  const commandPipeline = new editorCommands.EditorCommandPipeline([
    { id: 'fallback', priority: 30, execute: () => { commandTrace.push('fallback'); return false; } },
    { id: 'first', priority: 10, execute: () => { commandTrace.push('first'); return false; } },
    { id: 'handled', priority: 20, execute: () => { commandTrace.push('handled'); return true; } }
  ]);
  assert.deepEqual(commandPipeline.getOrderedCommandIds(), ['first', 'handled', 'fallback']);
  assert.equal(commandPipeline.execute({ key: 'Enter' }), 'handled');
  assert.deepEqual(commandTrace, ['first', 'handled']);
  assert.throws(
    () => new editorCommands.EditorCommandPipeline([
      { id: 'duplicate', priority: 10, execute: () => false },
      { id: 'duplicate', priority: 20, execute: () => false }
    ]),
    /Duplicate editor command id/
  );
  assert.throws(
    () => new editorCommands.EditorCommandPipeline([
      { id: 'first', priority: 10, execute: () => false },
      { id: 'second', priority: 10, execute: () => false }
    ]),
    /Duplicate editor command priority/
  );

  const maximumOffset = 2_000_000;
  const columns = 1_000;
  const targetOffset = 1_234_567;
  const targetRow = Math.floor(targetOffset / columns);
  const targetColumn = targetOffset % columns;
  let rectCalls = 0;
  const closestOffset = geometry.findClosestRenderedTextOffset(
    maximumOffset,
    targetColumn * 2,
    targetRow * 20 + 10,
    2_000,
    (offset) => {
      rectCalls += 1;
      const row = Math.floor(offset / columns);
      const column = offset % columns;
      return {
        left: column * 2,
        right: column * 2 + 1,
        top: row * 20,
        bottom: row * 20 + 20,
        height: 20
      };
    }
  );
  assert.equal(closestOffset, targetOffset);
  assert.ok(rectCalls <= 40, `long-line hit testing used ${rectCalls} rectangle reads`);

  const xmlLineCount = 15_000;
  const xmlContent = Array.from(
    { length: xmlLineCount },
    (_, index) => `<item id="${index}">value ${index}</item>`
  ).join('\n');
  const xmlIndex = offsets.createTextOffsetIndex(xmlContent);
  const renderCache = documentFormats.createDocumentRenderCache();
  const xmlStartLine = xmlLineCount - 61;
  const parseStartedAt = performance.now();
  const xmlResult = documentFormats.parseDocumentForRender(xmlContent, {
    pathOrName: 'large.xml',
    tabSize: 4,
    lineStartOffsets: xmlIndex.lineStartOffsets,
    lineRange: { startLine: xmlStartLine, endLine: xmlLineCount - 1 },
    renderCache
  });
  const xmlParseDuration = performance.now() - parseStartedAt;

  assert.equal(xmlResult.format.id, 'xml');
  assert.equal(xmlResult.lines.length, 61);
  for (let index = 0; index < xmlResult.lines.length; index += 1) {
    const sourceLine = `<item id="${xmlStartLine + index}">value ${xmlStartLine + index}</item>`;
    assert.equal(flattenTokens(xmlResult.lines[index].tokens), sourceLine);
  }
  assert.ok(
    xmlParseDuration < 1_500,
    `large XML visible-range parse took ${xmlParseDuration.toFixed(1)}ms`
  );

  assert.deepEqual(autoPair.createDefaultAutoPairAllowedFollowingStrings(), ['=', ':']);
  assert.deepEqual(autoPair.parseAutoPairAllowedFollowingStrings(null), ['=', ':']);
  assert.deepEqual(autoPair.parseAutoPairAllowedFollowingStrings('[]'), []);
  assert.deepEqual(autoPair.parseAutoPairAllowedFollowingStrings('["=","="," : "]'), ['=', ':']);
  assert.deepEqual(autoPair.parseAutoPairAllowedFollowingStrings('{broken'), ['=', ':']);
  assert.equal(autoPair.canInsertAutoPairAt('', 0, ['=', ':']), true);
  assert.equal(autoPair.canInsertAutoPairAt('body', 0, ['=', ':']), false);
  assert.equal(autoPair.canInsertAutoPairAt(' body', 0, []), true);
  assert.equal(autoPair.canInsertAutoPairAt('\tbody', 0, []), true);
  assert.equal(autoPair.canInsertAutoPairAt('\nbody', 0, []), true);
  assert.equal(autoPair.canInsertAutoPairAt('=body', 0, ['=', ':']), true);
  assert.equal(autoPair.canInsertAutoPairAt(': body', 0, ['=', ':']), true);
  assert.equal(autoPair.canInsertAutoPairAt('=> body', 0, ['=>']), true);
  assert.equal(autoPair.canInsertAutoPairAt('prefix value', 7, ['value']), true);
  assert.equal(autoPair.canInsertAutoPairAt('prefix value', 7, []), false);

  const nestedDelimiterContent = '({["value"]})';
  const nestedDelimiterIndex = pairedDelimiterHighlighting.createPairedDelimiterIndex(nestedDelimiterContent);
  const delimiterLines = '[] ["xy"] don\'t\r\n( )\r{ \'{x}\' }\nopen [\nclosed ]\n"end"';
  const delimiterIndex = pairedDelimiterHighlighting.createPairedDelimiterIndex(delimiterLines);
  for (let caret = 0; caret <= delimiterLines.length; caret++) {
    assert.deepEqual(
      pairedDelimiterHighlighting.getLocalPairedDelimiterHighlight(delimiterLines, caret),
      pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(delimiterLines, caret, delimiterIndex)
    );
  }
  assert.deepEqual(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      nestedDelimiterContent,
      1,
      nestedDelimiterIndex
    ),
    { opening: 0, closing: 12, kind: 'paren' }
  );
  assert.deepEqual(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      nestedDelimiterContent,
      2,
      nestedDelimiterIndex
    ),
    { opening: 1, closing: 11, kind: 'brace' }
  );
  assert.deepEqual(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      nestedDelimiterContent,
      3,
      nestedDelimiterIndex
    ),
    { opening: 2, closing: 10, kind: 'bracket' }
  );
  assert.deepEqual(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      nestedDelimiterContent,
      4,
      nestedDelimiterIndex
    ),
    { opening: 3, closing: 9, kind: 'quote' }
  );
  assert.deepEqual(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      nestedDelimiterContent,
      10,
      nestedDelimiterIndex
    ),
    { opening: 2, closing: 10, kind: 'bracket' },
    'the pair whose inner edge touches the caret wins between adjacent closers'
  );
  assert.deepEqual(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      nestedDelimiterContent,
      nestedDelimiterContent.length,
      nestedDelimiterIndex
    ),
    { opening: 0, closing: 12, kind: 'paren' }
  );

  const bracketInsideQuoteContent = '"([{}])"';
  const bracketInsideQuoteIndex = pairedDelimiterHighlighting.createPairedDelimiterIndex(bracketInsideQuoteContent);
  assert.equal(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      bracketInsideQuoteContent,
      2,
      bracketInsideQuoteIndex
    ),
    null
  );
  assert.deepEqual(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      bracketInsideQuoteContent,
      1,
      bracketInsideQuoteIndex
    ),
    { opening: 0, closing: 7, kind: 'quote' }
  );

  const escapedQuoteContent = '"a\\"b"';
  const escapedQuoteIndex = pairedDelimiterHighlighting.createPairedDelimiterIndex(escapedQuoteContent);
  assert.deepEqual(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      escapedQuoteContent,
      1,
      escapedQuoteIndex
    ),
    { opening: 0, closing: 5, kind: 'quote' }
  );
  assert.equal(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      escapedQuoteContent,
      4,
      escapedQuoteIndex
    ),
    null
  );

  const singleQuoteContent = "'quoted' and don't";
  const singleQuoteIndex = pairedDelimiterHighlighting.createPairedDelimiterIndex(singleQuoteContent);
  assert.deepEqual(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      singleQuoteContent,
      1,
      singleQuoteIndex
    ),
    { opening: 0, closing: 7, kind: 'quote' }
  );
  assert.equal(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      singleQuoteContent,
      singleQuoteContent.lastIndexOf("'") + 1,
      singleQuoteIndex
    ),
    null,
    'apostrophes inside words are not quote delimiters'
  );

  const adjacentSingleQuoteContent = "'first' then 'second'";
  const adjacentSingleQuoteIndex = pairedDelimiterHighlighting.createPairedDelimiterIndex(adjacentSingleQuoteContent);
  assert.deepEqual(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      adjacentSingleQuoteContent,
      1,
      adjacentSingleQuoteIndex
    ),
    { opening: 0, closing: 6, kind: 'quote' },
    'separate single-quoted values use their nearest valid closing quote'
  );
  const separatedQuotes = "ABC 'DEF' G 'HI' JKLMN";
  const separatedTokens = tokenizer.tokenizeLine(separatedQuotes);
  assert.equal(flattenTokens(separatedTokens), separatedQuotes);
  assert.deepEqual(separatedTokens.filter(token => token.type === 'string').map(token => flattenTokens([token])), ["'DEF'", "'HI'"]);
  const quoteCases = [
    ["asdfasd 'asdfasdf'asdfasdfsdaf", ["'asdfasdf'"]],
    ['asdfasd "asdfasdf"asdfasdfsdaf', ['"asdfasdf"']],
    ["'hello'world 'next'tail", ["'hello'", "'next'"]],
    ["don't John's dogs'", []],
    ["l'homme aujourd'hui qu'il", []],
    ["l'amico un'amica", []],
    ["d'acord l'home d'fhág O'Neill", []],
    ["Ankara'ya Türkiye'nin 2024'te", []],
    ["п'ять об'єкт м'який з'їзд аб'ект надвор'е", []],
    ["'s morgens en 't huis in '90s", []],
    ["'tis the season 'cause we're here", []],
    ["'don't stop'next", ["'don't stop'"]],
    ["'l'homme arrive'ensuite", ["'l'homme arrive'"]],
    ["'un'amica arriva'ancora", ["'un'amica arriva'"]],
    ["'Ankara'ya gittim'sonra", ["'Ankara'ya gittim'"]],
    ["'п'ять слів'далі", ["'п'ять слів'"]],
    ["'dogs' collars'", ["'dogs' collars'"]],
    ["'dogs' collars'outside", ["'dogs' collars'"]],
    ["'un po' di pane'ancora", ["'un po' di pane'"]],
    ["'cats' and 'dogs'", ["'cats'", "'dogs'"]],
    ["'s' 't' '90s'", ["'s'", "'t'", "'90s'"]],
    ["'don't", []],
    ["'l'homme", []],
    ["'foo\\'bar'next", ["'foo\\'bar'"]],
    ["\\'word\\'", []],
    ["’tis l’homme OʼNeill", []],
    ["' spaced 'next ''", ["' spaced '", "''"]]
  ];
  for (const [source, expected] of quoteCases) {
    const tokens = tokenizer.tokenizeLine(source);
    assert.equal(flattenTokens(tokens), source);
    assert.deepEqual(tokens.filter(token => token.type === 'string').map(token => flattenTokens([token])), expected, source);
    const index = pairedDelimiterHighlighting.createPairedDelimiterIndex(source);
    const pairs = index.openingOffsets.flatMap((opening, position) => {
      const closing = index.openingMatches[position];
      return closing < 0 ? [] : [source.slice(opening, closing + 1)];
    });
    assert.deepEqual(pairs, expected, `caret pair and rendered ranges agree: ${source}`);
  }
  assert.deepEqual(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      adjacentSingleQuoteContent,
      adjacentSingleQuoteContent.lastIndexOf("'"),
      adjacentSingleQuoteIndex
    ),
    {
      opening: adjacentSingleQuoteContent.indexOf("'", 7),
      closing: adjacentSingleQuoteContent.lastIndexOf("'"),
      kind: 'quote'
    }
  );

  const multilineDelimiterContent = '(\r\n  [value]\r\n)';
  const multilineDelimiterIndex = pairedDelimiterHighlighting.createPairedDelimiterIndex(multilineDelimiterContent);
  assert.equal(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      multilineDelimiterContent,
      multilineDelimiterContent.length,
      multilineDelimiterIndex
    ),
    null
  );
  const mismatchedDelimiterContent = '([)]';
  const mismatchedDelimiterIndex = pairedDelimiterHighlighting.createPairedDelimiterIndex(mismatchedDelimiterContent);
  assert.equal(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      mismatchedDelimiterContent,
      0,
      mismatchedDelimiterIndex
    ),
    null
  );
  assert.equal(
    pairedDelimiterHighlighting.getPairedDelimiterHighlightAtCaret(
      mismatchedDelimiterContent,
      2,
      mismatchedDelimiterIndex
    ),
    null,
    'crossed bracket nesting does not leave a guessed inner pair'
  );

  assert.deepEqual(jsonPairEnter.getJsonPairEnterEdit('{}', 1, '\n', '    '), {
    content: '{\n    \n}',
    caret: 6
  });
  assert.deepEqual(jsonPairEnter.getJsonPairEnterEdit('[]', 1, '\r\n', '    '), {
    content: '[\r\n    \r\n]',
    caret: 7
  });
  const indentedPairSource = '  "items": [],';
  const indentedPairCaret = indentedPairSource.indexOf(']');
  assert.deepEqual(
    jsonPairEnter.getJsonPairEnterEdit(indentedPairSource, indentedPairCaret, '\r\n', '    '),
    {
      content: '  "items": [\r\n      \r\n  ],',
      caret: indentedPairCaret + '\r\n      '.length
    }
  );
  const nestedPairSource = '{"value": {}}';
  const nestedPairCaret = nestedPairSource.indexOf('}');
  assert.deepEqual(jsonPairEnter.getJsonPairEnterEdit(nestedPairSource, nestedPairCaret, '\n', '    '), {
    content: '{"value": {\n    \n}}',
    caret: nestedPairCaret + '\n    '.length
  });
  assert.equal(jsonPairEnter.getJsonPairEnterEdit('"{}"', 2, '\n', '    '), null);
  assert.equal(jsonPairEnter.getJsonPairEnterEdit('// {}', 4, '\n', '    '), null);
  assert.equal(jsonPairEnter.getJsonPairEnterEdit('/* [] */', 4, '\n', '    '), null);
  assert.equal(jsonPairEnter.getJsonPairEnterEdit('{]', 1, '\n', '    '), null);
  assert.equal(jsonPairEnter.getJsonPairEnterEdit('{ }', 1, '\n', '    '), null);

  const arrowSubstitutionSamples = [
    ['->', '→ '],
    ['-->', '→ '],
    ['<-', '← '],
    ['<--', '← '],
    ['<->', '↔ '],
    ['<-->', '↔ '],
    ['==>', '⇒ '],
    ['<==', '⇐ '],
    ['<=>', '⇔ '],
    ['<==>', '⇔ ']
  ];
  for (const [trigger, expected] of arrowSubstitutionSamples) {
    assert.deepEqual(arrowSubstitution.getArrowSubstitutionSpaceEdit(trigger, trigger.length), {
      content: expected,
      selection: { start: expected.length, end: expected.length }
    });
  }
  assert.deepEqual(arrowSubstitution.getArrowSubstitutionSpaceEdit('before\r\n->after', 10), {
    content: 'before\r\n→ after',
    selection: { start: 10, end: 10 }
  });
  assert.equal(arrowSubstitution.getArrowSubstitutionSpaceEdit('word->', 6), null);
  assert.equal(arrowSubstitution.getArrowSubstitutionSpaceEdit('=>', 2), null);
  assert.equal(arrowSubstitution.getArrowSubstitutionSpaceEdit('<=', 2), null);
  assert.equal(arrowSubstitution.getArrowSubstitutionSpaceEdit('>=', 2), null);

  const cachedTokens = renderCache.xml.tokens;
  documentFormats.parseDocumentForRender(xmlContent, {
    pathOrName: 'large.xml',
    tabSize: 4,
    lineStartOffsets: xmlIndex.lineStartOffsets,
    lineRange: { startLine: 0, endLine: 60 },
    renderCache
  });
  assert.strictEqual(renderCache.xml.tokens, cachedTokens, 'XML tokens were rebuilt for an unchanged document');

  assert.equal(budgets.MAX_INTERACTIVE_TABLE_CELLS, 2_000);
  const orderedMarkerEdit = listMarkers.getListMarkerBackspaceEdit('1. body', 3);
  assert.deepEqual(orderedMarkerEdit, { text: '1body', caret: 1 });
  const nestedMarkerEdit = listMarkers.getListMarkerBackspaceEdit('    (1) body', 8);
  assert.deepEqual(nestedMarkerEdit, { text: '    (1body', caret: 6 });
  const unorderedMarkerEdit = listMarkers.getListMarkerBackspaceEdit('• body', 2);
  assert.deepEqual(unorderedMarkerEdit, { text: 'body', caret: 0 });
  assert.equal(listMarkers.getListMarkerBackspaceEdit('1. body', 4), null);

  // Ordered list sequence synchronization: marker creation/edit, indentation/outdentation, deletion, and merging.
  for (const newline of ['\n', '\r\n']) {
    const list = ['1. 첫째', '    ', '    ', '    - 하위', '      ', '2. 다음', '    ', '3. 끝', '', '4. 별개'].join(newline);
    const first = listMarkers.getListMarkerAtStart(list);
    const options = { tabSize: 4, isLineFencedCode: () => false };
    const following = list.indexOf(newline) + newline.length;
    const renumber = (input, extra) => listMarkers.renumberFollowingListMarkerSequence(input, following,
      first, null, '2', { ...options, ...extra });
    assert.equal(renumber(list), list.replace('2. 다음', '3. 다음').replace('3. 끝', '4. 끝'));
    assert.equal(renumber(list, { operation: 'remove' }), list.replace('2. 다음', '1. 다음').replace('3. 끝', '2. 끝'));
    assert.equal(renumber(list, { isLineFencedCode: start => start === following }), list);
    assert.equal(listMarkers.findPreviousConnectedListMarker(list, list.indexOf('2. 다음'), 0)?.marker.label, '1');
    const edited = '7' + list.slice(1);
    assert.equal(listMarkers.syncOrderedListsAfterEdit(list, edited, { start: 1, end: 1 },
      { change: textChanges.getTextChange(list, edited) }).content, edited.replace('2. 다음', '8. 다음').replace('3. 끝', '9. 끝'));
    const nested = '    A. -';
    assert.equal(listMarkers.getNestedMarkerReplacement(nested, listMarkers.getListMarkerAtStart(nested)), '    - ');
    assert.equal(listMarkers.getNestedMarkerReplacement('    A. 본문 -', listMarkers.getListMarkerAtStart(nested)), null);
  }
  {
    const beforeRestart = '1. aaaaa\n2. bbbbb\n\n1.\n3. ccccc\n4. ddddd';
    const afterRestart = '1. aaaaa\n2. bbbbb\n\n1. \n3. ccccc\n4. ddddd';
    const restartChange = textChanges.getTextChange(beforeRestart, afterRestart);
    assert.deepEqual(
      listMarkers.syncOrderedListsAfterEdit(beforeRestart, afterRestart, { start: 22, end: 22 }, {
        change: restartChange,
        inputType: 'insertText'
      }),
      {
        content: '1. aaaaa\n2. bbbbb\n\n1. \n2. ccccc\n3. ddddd',
        selection: { start: 22, end: 22 }
      }
    );

    const beforeCrlfRestart = beforeRestart.replaceAll('\n', '\r\n');
    const afterCrlfRestart = afterRestart.replaceAll('\n', '\r\n');
    assert.deepEqual(
      listMarkers.syncOrderedListsAfterEdit(beforeCrlfRestart, afterCrlfRestart, { start: 25, end: 25 }, {
        change: textChanges.getTextChange(beforeCrlfRestart, afterCrlfRestart),
        inputType: 'insertText'
      }),
      {
        content: '1. aaaaa\r\n2. bbbbb\r\n\r\n1. \r\n2. ccccc\r\n3. ddddd',
        selection: { start: 25, end: 25 }
      }
    );

    const beforeEditLabel = '1. aaaaa\n2. bbbbb\n\n3. ccccc\n4. ddddd\n1. separate\n2. separate';
    const afterEditLabel = '1. aaaaa\n2. bbbbb\n\n1. ccccc\n4. ddddd\n1. separate\n2. separate';
    assert.deepEqual(
      listMarkers.syncOrderedListsAfterEdit(beforeEditLabel, afterEditLabel, { start: 20, end: 20 }, {
        change: textChanges.getTextChange(beforeEditLabel, afterEditLabel),
        inputType: 'insertText'
      }),
      {
        content: '1. aaaaa\n2. bbbbb\n\n1. ccccc\n2. ddddd\n1. separate\n2. separate',
        selection: { start: 20, end: 20 }
      }
    );

    const beforeNestedSkip = '1.\n    A. sub\n3. ccccc\n4. ddddd';
    const afterNestedSkip = '1. \n    A. sub\n3. ccccc\n4. ddddd';
    assert.deepEqual(
      listMarkers.syncOrderedListsAfterEdit(beforeNestedSkip, afterNestedSkip, { start: 3, end: 3 }, {
        change: textChanges.getTextChange(beforeNestedSkip, afterNestedSkip),
        inputType: 'insertText'
      }),
      {
        content: '1. \n    A. sub\n2. ccccc\n3. ddddd',
        selection: { start: 3, end: 3 }
      }
    );

    const beforeRoman = 'I.\nIII. third\nIV. fourth';
    const afterRoman = 'I. \nIII. third\nIV. fourth';
    assert.deepEqual(
      listMarkers.syncOrderedListsAfterEdit(beforeRoman, afterRoman, { start: 3, end: 3 }, {
        change: textChanges.getTextChange(beforeRoman, afterRoman),
        inputType: 'insertText'
      }),
      {
        content: 'I. \nII. third\nIII. fourth',
        selection: { start: 3, end: 3 }
      }
    );

    const beforeBodyOnly = '1. aaaaa\n3. ccccc';
    const afterBodyOnly = '1. aaaaax\n3. ccccc';
    assert.equal(
      listMarkers.syncOrderedListsAfterEdit(beforeBodyOnly, afterBodyOnly, { start: 9, end: 9 }, {
        change: textChanges.getTextChange(beforeBodyOnly, afterBodyOnly),
        inputType: 'insertText'
      }),
      null
    );
    assert.equal(
      listMarkers.syncOrderedListsAfterEdit(beforeRestart, afterRestart, { start: 22, end: 22 }, {
        change: restartChange,
        inputType: 'insertFromPaste'
      }),
      null
    );
    assert.equal(
      listMarkers.syncOrderedListsAfterEdit(beforeRestart, afterRestart, { start: 22, end: 22 }, {
        change: restartChange,
        inputType: 'insertText',
        isLineFencedCode: () => true
      }),
      null
    );

    const beforeMultiDelete = '1. aaaaa\n2. bbbbb\n3. ccccc\n4. ddddd\n5. eeeee';
    const afterMultiDelete = '1. aaaaa\n4. ddddd\n5. eeeee';
    assert.deepEqual(
      listMarkers.syncOrderedListsAfterEdit(beforeMultiDelete, afterMultiDelete, { start: 9, end: 9 }, {
        change: textChanges.getTextChange(beforeMultiDelete, afterMultiDelete),
        inputType: 'deleteContentBackward'
      }),
      {
        content: '1. aaaaa\n2. ddddd\n3. eeeee',
        selection: { start: 9, end: 9 }
      }
    );

    const beforeTopDelete = '1. aaaaa\n2. bbbbb\n3. ccccc\n4. ddddd';
    const afterTopDelete = '3. ccccc\n4. ddddd';
    assert.deepEqual(
      listMarkers.syncOrderedListsAfterEdit(beforeTopDelete, afterTopDelete, { start: 0, end: 0 }, {
        change: textChanges.getTextChange(beforeTopDelete, afterTopDelete),
        inputType: 'deleteContentBackward'
      }),
      {
        content: '1. ccccc\n2. ddddd',
        selection: { start: 0, end: 0 }
      }
    );

    const beforeMerge = '1. aaaaa\n2. bbbbb\n\n1. ccccc\n2. ddddd';
    const afterMerge = '1. aaaaa\n2. bbbbb\n1. ccccc\n2. ddddd';
    assert.deepEqual(
      listMarkers.syncOrderedListsAfterEdit(beforeMerge, afterMerge, { start: 18, end: 18 }, {
        change: textChanges.getTextChange(beforeMerge, afterMerge),
        inputType: 'deleteContentForward'
      }),
      {
        content: '1. aaaaa\n2. bbbbb\n3. ccccc\n4. ddddd',
        selection: { start: 18, end: 18 }
      }
    );

    const listSource = '1. aaaaa\n2. bbbbb\n3. ccccc\n4. ddddd';
    const indentedSecond = listMarkers.indentRenderLines(listSource, { start: 17, end: 17 }, false, { indentUnit: '    ' });
    assert.deepEqual(indentedSecond, {
      content: '1. aaaaa\n    A. bbbbb\n2. ccccc\n3. ddddd',
      selection: { start: 21, end: 21 }
    });
    const outdentedSecond = listMarkers.indentRenderLines(indentedSecond.content, indentedSecond.selection, true, { indentUnit: '    ' });
    assert.deepEqual(outdentedSecond, {
      content: listSource,
      selection: { start: 17, end: 17 }
    });

    const indentedThird = listMarkers.indentRenderLines(indentedSecond.content, { start: 30, end: 30 }, false, { indentUnit: '    ' });
    assert.deepEqual(indentedThird, {
      content: '1. aaaaa\n    A. bbbbb\n    B. ccccc\n2. ddddd',
      selection: { start: 34, end: 34 }
    });

    const indentedWithChildren = listMarkers.indentRenderLines(
      '1. aaaaa\n    A. a1\n2. bbbbb\n    A. b1\n    B. b2\n3. ccccc',
      { start: 27, end: 27 },
      false,
      { indentUnit: '    ' }
    );
    assert.equal(
      indentedWithChildren?.content,
      '1. aaaaa\n    A. a1\n    B. bbbbb\n    C. b1\n    D. b2\n2. ccccc'
    );

    const indentedFirst = listMarkers.indentRenderLines('1. a\n2. b\n3. c', { start: 4, end: 4 }, false, { indentUnit: '    ' });
    assert.equal(indentedFirst?.content, '    A. a\n1. b\n2. c');
    const outdentedFirst = listMarkers.indentRenderLines(indentedFirst.content, indentedFirst.selection, true, { indentUnit: '    ' });
    assert.equal(outdentedFirst?.content, '1. a\n2. b\n3. c');

    const indentedMulti = listMarkers.indentRenderLines(
      '1. a\n2. b\n3. c\n4. d',
      { start: 5, end: 14, direction: 'backward' },
      false,
      { indentUnit: '    ' }
    );
    assert.deepEqual(indentedMulti, {
      content: '1. a\n    A. b\n    B. c\n2. d',
      selection: { start: 5, end: 22, direction: 'backward' }
    });

    const outdentedMiddleChild = listMarkers.indentRenderLines(
      '1. a\n    A. c1\n    B. c2\n    C. c3\n2. b',
      { start: 24, end: 24 },
      true,
      { indentUnit: '    ' }
    );
    assert.equal(
      outdentedMiddleChild?.content,
      '1. a\n    A. c1\n2. c2\n    A. c3\n3. b'
    );

    assert.equal(
      listMarkers.indentRenderLines('    A. solo', { start: 11, end: 11 }, true, { indentUnit: '    ' })?.content,
      'I. solo'
    );
    assert.equal(
      listMarkers.indentRenderLines('1. a\n2. b\n1. x\n2. y', { start: 9, end: 9 }, false, { indentUnit: '    ' })?.content,
      '1. a\n    A. b\n1. x\n2. y'
    );
    assert.equal(
      listMarkers.indentRenderLines('1. code', { start: 7, end: 7 }, false, {
        indentUnit: '    ',
        isLineFencedCode: () => true
      })?.content,
      '    1. code'
    );

    const alphaWithChild = 'G. before\nH. parent\n    A. child\nI. next';
    const prevAlpha = listMarkers.findPreviousConnectedListMarker(
      alphaWithChild,
      alphaWithChild.indexOf('I. next'),
      0,
      { separator: 'dot' }
    );
    assert.equal(prevAlpha?.marker.label, 'H');
  }

  // Format-aware text formatting shortcuts (Markdown, XML, SRT, WebVTT, Plain, YAML, JSONC, INI, JSON).
  {
    const mkEvt = (overrides) => ({
      key: '',
      code: '',
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      ...overrides
    });
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: 'b', code: 'KeyB' })), 'bold');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: 'i', code: 'KeyI' })), 'italic');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: 'u', code: 'KeyU' })), 'underline');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: 'X', code: 'KeyX', shiftKey: true })), 'strikethrough');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: 'e', code: 'KeyE' })), 'inline-code');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: '`', code: 'Backquote' })), 'inline-code');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: 'k', code: 'KeyK' })), 'link');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: '/', code: 'Slash' })), 'comment');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: '1', code: 'Digit1' })), 'heading-1');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: '0', code: 'Digit0' })), 'heading-clear');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: 'Q', code: 'KeyQ', shiftKey: true })), 'blockquote');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: '>', code: 'Period', shiftKey: true })), 'blockquote');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: '&', code: 'Digit7', shiftKey: true })), 'ordered-list');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: '*', code: 'Digit8', shiftKey: true })), 'unordered-list');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: '(', code: 'Digit9', shiftKey: true })), 'checkbox-list');
    assert.equal(textFormatting.getTextFormattingCommandFromEvent(mkEvt({ key: 'b', code: 'KeyB', altKey: true })), null);

    const md = { formatId: 'markdown', commentSyntax: { block: [{ start: '<!--', end: '-->' }] } };
    let state = { content: 'hello world', selection: { start: 0, end: 5, direction: 'backward' } };
    state = textFormatting.applyTextFormattingEdit(state.content, state.selection, 'bold', md);
    assert.deepEqual(state, { content: '**hello** world', selection: { start: 2, end: 7, direction: 'backward' } });
    state = textFormatting.applyTextFormattingEdit(state.content, state.selection, 'italic', md);
    assert.deepEqual(state, { content: '***hello*** world', selection: { start: 3, end: 8, direction: 'backward' } });
    state = textFormatting.applyTextFormattingEdit(state.content, state.selection, 'bold', md);
    assert.deepEqual(state, { content: '*hello* world', selection: { start: 1, end: 6, direction: 'backward' } });
    state = textFormatting.applyTextFormattingEdit(state.content, state.selection, 'italic', md);
    assert.deepEqual(state, { content: 'hello world', selection: { start: 0, end: 5, direction: 'backward' } });

    // Peeling outer wrappers across mixed formats (strikethrough + bold + underline)
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('~~**hello**~~', { start: 4, end: 9 }, 'strikethrough', md),
      { content: '**hello**', selection: { start: 2, end: 7 } }
    );
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('**<u>hello</u>**', { start: 5, end: 10 }, 'bold', md),
      { content: '<u>hello</u>', selection: { start: 3, end: 8 } }
    );
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('hello ', { start: 0, end: 6 }, 'bold', md),
      { content: '**hello** ', selection: { start: 2, end: 7 } }
    );
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('**one** two **three**', { start: 9, end: 9 }, 'bold', md),
      { content: '**one** **two** **three**', selection: { start: 11, end: 11 } }
    );
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('**hello world**', { start: 5, end: 5 }, 'bold', md),
      { content: 'hello world', selection: { start: 3, end: 3 } }
    );
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('first\n\nsecond', { start: 0, end: 13 }, 'bold', md),
      { content: '**first**\n\n**second**', selection: { start: 0, end: 21 } }
    );

    // Inline code with embedded backticks
    const nestedCode = textFormatting.applyTextFormattingEdit('a`b', { start: 0, end: 3 }, 'inline-code', md);
    assert.deepEqual(nestedCode, { content: '``a`b``', selection: { start: 2, end: 5 } });
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit(nestedCode.content, nestedCode.selection, 'inline-code', md),
      { content: 'a`b', selection: { start: 0, end: 3 } }
    );

    // Links (plain text vs URL vs empty)
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('docs', { start: 0, end: 4 }, 'link', md),
      { content: '[docs](url)', selection: { start: 7, end: 10 } }
    );
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('https://example.com', { start: 0, end: 19 }, 'link', md),
      { content: '[](https://example.com)', selection: { start: 1, end: 1 } }
    );

    // Headings, blockquote, lists, and block comments
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('Title', { start: 5, end: 5 }, 'heading-2', md),
      { content: '## Title', selection: { start: 8, end: 8 } }
    );
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('## Title', { start: 8, end: 8 }, 'heading-2', md),
      { content: 'Title', selection: { start: 5, end: 5 } }
    );
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('### Title', { start: 9, end: 9 }, 'heading-clear', md),
      { content: 'Title', selection: { start: 5, end: 5 } }
    );
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('a\n\nb', { start: 0, end: 4 }, 'blockquote', md),
      { content: '> a\n>\n> b', selection: { start: 0, end: 9 } }
    );
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('a\nb\n1. c\n2. d', { start: 0, end: 3 }, 'ordered-list', md),
      { content: '1. a\n2. b\n3. c\n4. d', selection: { start: 0, end: 9 } }
    );
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('  hello', { start: 5, end: 5 }, 'comment', md),
      { content: '  <!-- hello -->', selection: { start: 10, end: 10 } }
    );
    assert.deepEqual(
      textFormatting.applyTextFormattingEdit('  <!-- hello -->', { start: 10, end: 10 }, 'comment', md),
      { content: '  hello', selection: { start: 5, end: 5 } }
    );
    assert.equal(
      textFormatting.applyTextFormattingEdit('hello', { start: 0, end: 5 }, 'bold', { ...md, isLineFencedCode: () => true }),
      null
    );

    // Format-specific rules: XML, SRT, WebVTT, Plain, JSON, JSONC, YAML, INI
    const xml = { formatId: 'xml', commentSyntax: { block: [{ start: '<!--', end: '-->' }] } };
    assert.equal(textFormatting.applyTextFormattingEdit('val', { start: 0, end: 3 }, 'bold', xml)?.content, '<b>val</b>');
    assert.equal(textFormatting.applyTextFormattingEdit('<strong>val</strong>', { start: 8, end: 11 }, 'bold', xml)?.content, 'val');
    assert.equal(textFormatting.applyTextFormattingEdit('val', { start: 0, end: 3 }, 'inline-code', xml)?.content, '<code>val</code>');
    assert.equal(textFormatting.applyTextFormattingEdit('val', { start: 0, end: 3 }, 'comment', xml)?.content, '<!-- val -->');

    const srt = { formatId: 'srt' };
    assert.equal(textFormatting.applyTextFormattingEdit('1\n00:00:00,000 --> 00:00:02,000\n대사', { start: 32, end: 34 }, 'bold', srt)?.content, '1\n00:00:00,000 --> 00:00:02,000\n<b>대사</b>');
    assert.equal(textFormatting.applyTextFormattingEdit('1\n00:00:00,000 --> 00:00:02,000\n대사', { start: 2, end: 14 }, 'bold', srt), null);
    assert.equal(textFormatting.applyTextFormattingEdit('line', { start: 0, end: 4 }, 'strikethrough', srt)?.content, '<s>line</s>');

    const vtt = { formatId: 'webvtt' };
    assert.equal(textFormatting.applyTextFormattingEdit('WEBVTT\n\nhello', { start: 8, end: 13 }, 'italic', vtt)?.content, 'WEBVTT\n\n<i>hello</i>');
    assert.equal(textFormatting.applyTextFormattingEdit('WEBVTT\n\nhello', { start: 0, end: 6 }, 'italic', vtt), null);
    assert.equal(textFormatting.applyTextFormattingEdit('hello', { start: 0, end: 5 }, 'strikethrough', vtt), null);

    const plain = { formatId: 'plain' };
    assert.equal(textFormatting.applyTextFormattingEdit('hello', { start: 0, end: 5 }, 'bold', plain), null);
    assert.equal(textFormatting.applyTextFormattingEdit('code', { start: 0, end: 4 }, 'inline-code', plain)?.content, '`code`');
    assert.equal(textFormatting.applyTextFormattingEdit('task', { start: 4, end: 4 }, 'checkbox-list', plain)?.content, '[] task');

    assert.equal(textFormatting.applyTextFormattingEdit('{"a": 1}', { start: 1, end: 4 }, 'bold', { formatId: 'json' }), null);
    assert.equal(textFormatting.applyTextFormattingEdit('{"a": 1}', { start: 1, end: 4 }, 'comment', { formatId: 'json' }), null);
    assert.equal(
      textFormatting.applyTextFormattingEdit('  "a": 1', { start: 4, end: 4 }, 'comment', { formatId: 'jsonc', commentSyntax: { line: [{ marker: '//' }] } })?.content,
      '  // "a": 1'
    );
    assert.equal(
      textFormatting.applyTextFormattingEdit('# key: val', { start: 5, end: 5 }, 'comment', { formatId: 'ini', commentSyntax: { line: [{ marker: ';' }, { marker: '#' }] } })?.content,
      'key: val'
    );
  }

  assert.deepEqual(checkboxMarkers.getCheckboxMarkerAtStart('[] task'), {
    indent: '',
    marker: '[]',
    checked: false,
    spacing: ' ',
    prefix: '[] '
  });
  assert.deepEqual(checkboxMarkers.getCheckboxMarkerAtStart('[V] task'), {
    indent: '',
    marker: '[V]',
    checked: true,
    spacing: ' ',
    prefix: '[V] '
  });
  assert.deepEqual(checkboxMarkers.getCheckboxMarkerAtStart('    [] task'), {
    indent: '    ',
    marker: '[]',
    checked: false,
    spacing: ' ',
    prefix: '    [] '
  });
  assert.deepEqual(checkboxMarkers.getCheckboxMarkerAtStart('\t[V] task'), {
    indent: '\t',
    marker: '[V]',
    checked: true,
    spacing: ' ',
    prefix: '\t[V] '
  });
  for (const invalidCheckbox of ['[]', '[V]', '[]task', '[V]task', '[]\ttask', '    []task', '    []\ttask']) {
    assert.equal(checkboxMarkers.getCheckboxMarkerAtStart(invalidCheckbox), null);
  }

  const uncheckedCheckboxLine = '[] task';
  assert.deepEqual(
    checkboxMarkers.getCheckboxEnterEdit(uncheckedCheckboxLine, uncheckedCheckboxLine.length, '\n'),
    { text: '[] task\n[] ', caret: uncheckedCheckboxLine.length + 4 }
  );
  const checkedCheckboxLine = '[V] done';
  assert.deepEqual(
    checkboxMarkers.getCheckboxEnterEdit(checkedCheckboxLine, checkedCheckboxLine.length, '\r\n'),
    { text: '[V] done\r\n[] ', caret: checkedCheckboxLine.length + 5 }
  );
  const indentedCheckedCheckboxLine = '    [V] done';
  assert.deepEqual(
    checkboxMarkers.getCheckboxEnterEdit(
      indentedCheckedCheckboxLine,
      indentedCheckedCheckboxLine.length,
      '\r\n'
    ),
    {
      text: '    [V] done\r\n    [] ',
      caret: indentedCheckedCheckboxLine.length + '\r\n    [] '.length
    }
  );
  assert.deepEqual(
    checkboxMarkers.getCheckboxEnterEdit('[] beforeafter', '[] before'.length, '\n'),
    { text: '[] before\n[] after', caret: '[] before\n[] '.length }
  );
  assert.deepEqual(checkboxMarkers.getCheckboxEnterEdit('[] ', 3, '\n'), { text: '', caret: 0 });
  assert.deepEqual(checkboxMarkers.getCheckboxEnterEdit('[V] ', 4, '\n'), { text: '', caret: 0 });
  assert.deepEqual(
    checkboxMarkers.getCheckboxEnterEdit('    [] ', 7, '\n'),
    { text: '    ', caret: 4 }
  );
  assert.equal(checkboxMarkers.getCheckboxEnterEdit('[] task', 2, '\n'), null);

  assert.deepEqual(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('#', 1), {
    content: '# ',
    selection: { start: 2, end: 2 }
  });
  assert.deepEqual(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('##Title', 2), {
    content: '## Title',
    selection: { start: 3, end: 3 }
  });
  assert.deepEqual(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('#### Existing', 1), {
    content: '# Existing',
    selection: { start: 2, end: 2 }
  });
  assert.deepEqual(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('  ####### Existing', 4), {
    content: '  ## Existing',
    selection: { start: 5, end: 5 }
  });
  assert.deepEqual(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('before\r\n###Title\r\nafter', 11), {
    content: 'before\r\n### Title\r\nafter',
    selection: { start: 12, end: 12 }
  });
  assert.equal(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('#######Title', 7), null);
  assert.equal(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('text ##Title', 7), null);
  assert.equal(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('    #Title', 5), null);
  assert.equal(markdownHeadingEdit.canInsertMarkdownHeadingReplacementMarker('## Existing', 0), true);
  assert.equal(markdownHeadingEdit.canInsertMarkdownHeadingReplacementMarker('### Existing', 1), true);
  assert.equal(markdownHeadingEdit.canInsertMarkdownHeadingReplacementMarker('###### Existing', 5), true);
  assert.equal(markdownHeadingEdit.canInsertMarkdownHeadingReplacementMarker('####### Existing', 6), false);
  assert.equal(markdownHeadingEdit.canInsertMarkdownHeadingReplacementMarker('Plain text', 0), false);
  assert.deepEqual(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('## ###', 6), {
    content: '### ',
    selection: { start: 4, end: 4 }
  });
  assert.deepEqual(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('## ###제목', 6), {
    content: '### 제목',
    selection: { start: 4, end: 4 }
  });
  assert.deepEqual(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('### #제목', 5), {
    content: '# 제목',
    selection: { start: 2, end: 2 }
  });
  assert.deepEqual(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('## ##제목', 5), {
    content: '## 제목',
    selection: { start: 3, end: 3 }
  });
  assert.deepEqual(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('  ## ###제목', 8), {
    content: '  ### 제목',
    selection: { start: 6, end: 6 }
  });
  assert.deepEqual(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('top\r\n## ###제목\r\nbottom', 11), {
    content: 'top\r\n### 제목\r\nbottom',
    selection: { start: 9, end: 9 }
  });
  assert.deepEqual(
    markdownHeadingEdit.getMarkdownHeadingSpaceEdit('## **###제목**', 8, { leadingHiddenSyntaxEnd: 5 }),
    { content: '### **제목**', selection: { start: 6, end: 6 } }
  );
  assert.deepEqual(
    markdownHeadingEdit.getMarkdownHeadingSpaceEdit('## [###제목](https://example.com)', 7, { leadingHiddenSyntaxEnd: 4 }),
    { content: '### [제목](https://example.com)', selection: { start: 5, end: 5 } }
  );
  assert.equal(
    markdownHeadingEdit.getMarkdownHeadingSpaceEdit('## `###code`', 7, { leadingHiddenSyntaxEnd: 4 }),
    null
  );
  assert.equal(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('## #######제목', 10), null);
  assert.equal(markdownHeadingEdit.getMarkdownHeadingSpaceEdit('## 본문 ###제목', 9), null);

  for (const [open, close] of [['(', ')'], ['[', ']'], ['{', '}'], ['"', '"'], ["'", "'"], ['`', '`']]) {
    assert.deepEqual(
      autoPair.getAutoPairSelectionWrapEdit('foo bar baz', { start: 4, end: 7 }, open, close),
      { content: `foo ${open}bar${close} baz`, selection: { start: 5, end: 8 } }
    );
  }
  assert.deepEqual(
    autoPair.getAutoPairSelectionWrapEdit('foo bar baz', { start: 4, end: 7, direction: 'backward' }, '(', ')'),
    { content: 'foo (bar) baz', selection: { start: 5, end: 8, direction: 'backward' } }
  );
  assert.deepEqual(
    autoPair.getAutoPairSelectionWrapEdit('a\nb\nc', { start: 0, end: 3 }, '[', ']'),
    { content: '[a\nb]\nc', selection: { start: 1, end: 4 } }
  );
  assert.deepEqual(
    autoPair.getAutoPairSelectionWrapEdit('a\r\nb\r\nc', { start: 0, end: 4 }, '{', '}'),
    { content: '{a\r\nb}\r\nc', selection: { start: 1, end: 5 } }
  );
  assert.equal(
    autoPair.getAutoPairSelectionWrapEdit('foo', { start: 1, end: 1 }, '(', ')'),
    null
  );

  const selectedMarkdownRender = documentFormats.parseDocumentForRender('## Heading', {
    pathOrName: 'Heading',
    formatId: 'markdown',
    tabSize: 4,
    lineStartOffsets: [0]
  });
  assert.equal(selectedMarkdownRender.format.id, 'markdown');
  assert.equal(selectedMarkdownRender.lines[0].headingLevel, 2);

  const checkboxContent = [
    '[] pending',
    '[V] complete',
    '[]',
    '[V]',
    '[]attached',
    '[V]attached',
    '[]\ttabbed',
    ' [] indented',
    ' []attached',
    '```',
    '[] code',
    '```'
  ].join('\r\n');
  const checkboxIndex = offsets.createTextOffsetIndex(checkboxContent);
  const checkboxRender = documentFormats.parseDocumentForRender(checkboxContent, {
    pathOrName: 'tasks.md',
    tabSize: 4,
    lineStartOffsets: checkboxIndex.lineStartOffsets,
    lineRange: { startLine: 0, endLine: checkboxIndex.lineStartOffsets.length - 1 }
  });
  assert.equal(checkboxRender.lines[0].tokens[0].type, 'checkbox');
  assert.equal(checkboxRender.lines[0].tokens[0].text, '[]');
  assert.equal(checkboxRender.lines[1].tokens[0].type, 'checkbox');
  assert.equal(checkboxRender.lines[1].tokens[0].text, '[V]');
  assert.equal(checkboxRender.lines[7].tokens[0].type, 'text');
  assert.equal(checkboxRender.lines[7].tokens[0].text, ' ');
  assert.equal(checkboxRender.lines[7].tokens[1].type, 'checkbox');
  assert.equal(checkboxRender.lines[7].tokens[1].text, '[]');
  for (const lineIndex of [2, 3, 4, 5, 6, 8]) {
    assert.equal(checkboxRender.lines[lineIndex].tokens.some((token) => token.type === 'checkbox'), false);
  }
  assert.equal(checkboxRender.lines[10].tokens[0].type, 'code');
  for (let index = 0; index < checkboxRender.lines.length; index += 1) {
    const sourceLine = checkboxContent.split(/\r?\n/u)[index];
    assert.equal(flattenTokens(checkboxRender.lines[index].tokens), sourceLine);
  }

  const plainCheckboxRender = documentFormats.parseDocumentForRender('[V] plain task', {
    pathOrName: 'tasks.txt',
    tabSize: 4,
    lineStartOffsets: [0]
  });
  assert.equal(plainCheckboxRender.format.id, 'plain');
  assert.equal(plainCheckboxRender.lines[0].tokens[0].type, 'checkbox');

  const attachedPlainCheckboxRender = documentFormats.parseDocumentForRender('[]plain task', {
    pathOrName: 'tasks.txt',
    tabSize: 4,
    lineStartOffsets: [0]
  });
  assert.equal(
    attachedPlainCheckboxRender.lines[0].tokens.some((token) => token.type === 'checkbox'),
    false
  );

  const jsonArrayRender = documentFormats.parseDocumentForRender('[]', {
    pathOrName: 'data.json',
    tabSize: 4,
    lineStartOffsets: [0]
  });
  assert.notEqual(jsonArrayRender.lines[0].tokens[0].type, 'checkbox');

  const tableRow = Array.from({ length: 10 }, (_, index) => `value-${index}`).join(',');
  const interactiveTableContent = Array.from({ length: 200 }, () => tableRow).join('\n');
  const oversizedTableContent = `${interactiveTableContent}\n${tableRow}`;
  assert.ok(delimited.parseDelimitedTableWithinCellLimit(
    interactiveTableContent,
    ',',
    budgets.MAX_INTERACTIVE_TABLE_CELLS
  ));
  assert.equal(delimited.parseDelimitedTableWithinCellLimit(
    oversizedTableContent,
    ',',
    budgets.MAX_INTERACTIVE_TABLE_CELLS
  ), null);

  const csvInitialContent = documentFormats.getNewDocumentInitialContent('csv');
  const tsvInitialContent = documentFormats.getNewDocumentInitialContent('tsv');
  assert.equal(csvInitialContent, ',\n,');
  assert.equal(tsvInitialContent, '\t\n\t');
  assert.deepEqual(
    delimited.parseDelimitedTableWithinCellLimit(csvInitialContent, ',', budgets.MAX_INTERACTIVE_TABLE_CELLS)?.rows,
    [['', ''], ['', '']]
  );
  assert.deepEqual(
    delimited.parseDelimitedTableWithinCellLimit(tsvInitialContent, '\t', budgets.MAX_INTERACTIVE_TABLE_CELLS)?.rows,
    [['', ''], ['', '']]
  );
  assert.equal(documentFormats.getNewDocumentInitialContent('markdown'), '');
  assert.equal(documentFormats.defaultNewDocumentFormatId, 'markdown');
  assert.equal(documentFormats.isConfigurableDocumentFormatId('markdown'), true);
  assert.equal(documentFormats.isConfigurableDocumentFormatId('future-format'), false);
  assert.equal(documentFormats.getDocumentFormatById('markdown')?.defaultExtension, 'md');

  const tableDocument = {
    rows: [['a', 'b'], ['c', 'd'], ['e', 'f']],
    separator: ',',
    lineEnding: '\n',
    hasTrailingLineEnding: false
  };
  const updatedTable = delimited.updateDelimitedTableCell(tableDocument, 1, 1, 'changed');
  assert.notStrictEqual(updatedTable.rows, tableDocument.rows);
  assert.strictEqual(updatedTable.rows[0], tableDocument.rows[0]);
  assert.notStrictEqual(updatedTable.rows[1], tableDocument.rows[1]);
  assert.strictEqual(updatedTable.rows[2], tableDocument.rows[2]);
  assert.equal(updatedTable.rows[1][1], 'changed');
  assert.equal(tableDocument.rows[1][1], 'd');

  const nativeBefore = {
    content: 'alpha\r\nbeta\r\ngamma',
    selection: { start: 7, end: 7 }
  };
  const nativeBeforeIndex = offsets.createTextOffsetIndex(nativeBefore.content);
  const nativeTextareaValue = nativeBeforeIndex.textareaValue.replace('beta', 'BETA!');
  const nativeSelection = nativeTextareaValue.indexOf('BETA!') + 'BETA!'.length;
  const nativeInput = editorInput.getSnapshotFromTextareaInput(
    nativeBefore,
    nativeBeforeIndex,
    nativeTextareaValue,
    nativeSelection,
    nativeSelection
  );
  assert.equal(nativeInput.snapshot.content, 'alpha\r\nBETA!\r\ngamma');
  assert.deepEqual(nativeInput.change, {
    rangeStart: 7,
    beforeText: 'beta',
    afterText: 'BETA!'
  });
  assert.strictEqual(nativeInput.offsetIndex.content, nativeInput.snapshot.content);

  const inputHistory = new editorUndo.EditorUndoHistory(nativeBefore);
  inputHistory.record(nativeBefore, nativeInput.snapshot, { change: nativeInput.change });
  assert.deepEqual(inputHistory.undo(nativeInput.snapshot), nativeBefore);

  const selectedDuplication = editorDuplication.getEditorDuplicationEdit(
    'ABCD',
    { start: 1, end: 3 },
    '\n'
  );
  assert.deepEqual(selectedDuplication, {
    content: 'ABCBCD',
    selection: { start: 3, end: 5 }
  });

  const lfLineDuplication = editorDuplication.getEditorDuplicationEdit(
    'ABCD\nnext',
    { start: 2, end: 2 },
    '\n'
  );
  assert.deepEqual(lfLineDuplication, {
    content: 'ABCD\nABCD\nnext',
    selection: { start: 7, end: 7 }
  });

  const crlfLineDuplication = editorDuplication.getEditorDuplicationEdit(
    'ABCD\r\nnext',
    { start: 2, end: 2 },
    '\r\n'
  );
  assert.deepEqual(crlfLineDuplication, {
    content: 'ABCD\r\nABCD\r\nnext',
    selection: { start: 8, end: 8 }
  });

  const finalLineDuplication = editorDuplication.getEditorDuplicationEdit(
    'before\nABCD',
    { start: 9, end: 9 },
    '\n'
  );
  assert.deepEqual(finalLineDuplication, {
    content: 'before\nABCD\nABCD',
    selection: { start: 14, end: 14 }
  });

  const emptyLineDuplication = editorDuplication.getEditorDuplicationEdit(
    '',
    { start: 0, end: 0 },
    '\n'
  );
  assert.deepEqual(emptyLineDuplication, {
    content: '\n',
    selection: { start: 1, end: 1 }
  });

  const duplicationHistory = new editorUndo.EditorUndoHistory({
    content: 'ABCD',
    selection: { start: 1, end: 3 }
  });
  duplicationHistory.record(
    { content: 'ABCD', selection: { start: 1, end: 3 } },
    selectedDuplication,
    { change: textChanges.getTextChange('ABCD', selectedDuplication.content) }
  );
  assert.deepEqual(duplicationHistory.undo(selectedDuplication), {
    content: 'ABCD',
    selection: { start: 1, end: 3 }
  });
  assert.deepEqual(
    duplicationHistory.redo({ content: 'ABCD', selection: { start: 1, end: 3 } }),
    selectedDuplication
  );

  const mergePrefix = 'x'.repeat(100_000);
  const mergeInitial = {
    content: `${mergePrefix}END`,
    selection: { start: mergePrefix.length, end: mergePrefix.length }
  };
  const mergeHistory = new editorUndo.EditorUndoHistory(mergeInitial);
  const mergeFirst = {
    content: `${mergePrefix}aEND`,
    selection: { start: mergePrefix.length + 1, end: mergePrefix.length + 1 }
  };
  const mergeSecond = {
    content: `${mergePrefix}abEND`,
    selection: { start: mergePrefix.length + 2, end: mergePrefix.length + 2 }
  };
  mergeHistory.record(mergeInitial, mergeFirst, {
    mergeKey: 'insert-text',
    timestamp: 1,
    change: textChanges.getTextChange(mergeInitial.content, mergeFirst.content)
  });
  mergeHistory.record(mergeFirst, mergeSecond, {
    mergeKey: 'insert-text',
    timestamp: 2,
    change: textChanges.getTextChange(mergeFirst.content, mergeSecond.content)
  });
  assert.equal(mergeHistory.exportState().transactions.length, 1);
  assert.deepEqual(mergeHistory.undo(mergeSecond), mergeInitial);
  assert.deepEqual(mergeHistory.redo(mergeInitial), mergeSecond);

  const deleteInitial = { content: 'prefixAB', selection: { start: 8, end: 8 } };
  const deleteFirst = { content: 'prefixA', selection: { start: 7, end: 7 } };
  const deleteSecond = { content: 'prefix', selection: { start: 6, end: 6 } };
  const deleteHistory = new editorUndo.EditorUndoHistory(deleteInitial);
  deleteHistory.record(deleteInitial, deleteFirst, {
    mergeKey: 'delete-backward',
    timestamp: 1,
    change: textChanges.getTextChange(deleteInitial.content, deleteFirst.content)
  });
  deleteHistory.record(deleteFirst, deleteSecond, {
    mergeKey: 'delete-backward',
    timestamp: 2,
    change: textChanges.getTextChange(deleteFirst.content, deleteSecond.content)
  });
  assert.deepEqual(deleteHistory.undo(deleteSecond), deleteInitial);
  const compositionInitial = { content: '0123456789', selection: { start: 3, end: 6 } };
  const compositionFirst = { content: '012abc6789', selection: { start: 6, end: 6 } };
  const compositionSecond = { content: '012aXc6789', selection: { start: 5, end: 5 } };
  const compositionHistory = new editorUndo.EditorUndoHistory(compositionInitial);
  compositionHistory.record(compositionInitial, compositionFirst, {
    mergeKey: 'composition',
    timestamp: 1,
    change: textChanges.getTextChange(compositionInitial.content, compositionFirst.content)
  });
  compositionHistory.record(
    { ...compositionFirst, selection: { start: 6, end: 6 } },
    compositionSecond,
    {
      mergeKey: 'composition',
      timestamp: 2,
      change: textChanges.getTextChange(compositionFirst.content, compositionSecond.content)
    }
  );
  assert.equal(compositionHistory.exportState().transactions.length, 1);
  assert.deepEqual(compositionHistory.undo(compositionSecond), compositionInitial);
  assert.deepEqual(compositionHistory.redo(compositionInitial), compositionSecond);


  const uniformLineCount = 250_000;
  const uniformContent = Array.from({ length: uniformLineCount }, () => 'x').join('\n');
  const uniformIndex = offsets.createTextOffsetIndex(uniformContent);
  const uniformCache = editorLayout.createEditorLineLayoutCache();
  const uniformStartedAt = performance.now();
  const uniformLayout = editorLayout.getEditorLineLayout(uniformCache, {
    content: uniformContent,
    lineStartOffsets: uniformIndex.lineStartOffsets,
    contentWidth: 80,
    fencedCodeRanges: [],
    wrapEnabled: false,
    measurements: { content: '', context: '', heights: {} },
    measurementContext: 'source',
    measuredLineHeight: 20,
    fencedCodeHorizontalPadding: 12,
    tabSize: 4,
    measureTextEndWidth: (text, start = 0) => start + text.length,
    measureTextWidth: (text) => text.length,
    getListContinuationIndent: (marker) => listMarkers.getListContinuationIndent(marker, 4)
  });
  const uniformDuration = performance.now() - uniformStartedAt;
  assert.equal(uniformLayout.lineCount, uniformLineCount);
  assert.equal(uniformLayout.totalHeight, uniformLineCount * 20);
  assert.equal(uniformLayout.visitedLineCount, 0);
  assert.equal(uniformLayout.listLayouts.length, 0);
  assert.equal(uniformLayout.findLineIndex(4_321_234), 216_061);
  const modeContent = '1. item\n   continuation';
  const modeIndex = offsets.createTextOffsetIndex(modeContent);
  const modeCache = editorLayout.createEditorLineLayoutCache();
  const modeOptions = {
    content: modeContent,
    lineStartOffsets: modeIndex.lineStartOffsets,
    contentWidth: 12,
    fencedCodeRanges: [],
    measurements: { content: '', context: '', heights: {} },
    measurementContext: 'mode-switch',
    measuredLineHeight: 20,
    fencedCodeHorizontalPadding: 12,
    tabSize: 4,
    measureTextEndWidth: (text, start = 0) => start + text.length,
    measureTextWidth: (text) => text.length,
    getListContinuationIndent: (marker) => listMarkers.getListContinuationIndent(marker, 4)
  };
  editorLayout.getEditorLineLayout(modeCache, { ...modeOptions, wrapEnabled: false });
  const wrappedAfterSource = editorLayout.getEditorLineLayout(modeCache, {
    ...modeOptions,
    wrapEnabled: true
  });
  assert.equal(wrappedAfterSource.visitedLineCount, modeIndex.lineStartOffsets.length);
  assert.equal(wrappedAfterSource.listLayouts.length, modeIndex.lineStartOffsets.length);
  assert.ok(wrappedAfterSource.listLayouts[1]);
  assert.equal(wrappedAfterSource.listLayouts[1].indentGuideCount, 0);
  const sourceAfterWrapped = editorLayout.getEditorLineLayout(modeCache, {
    ...modeOptions,
    wrapEnabled: false
  });
  assert.equal(sourceAfterWrapped.visitedLineCount, 0);
  assert.equal(sourceAfterWrapped.listLayouts.length, 0);

  // 표시 여백은 원문 위치나 연속 줄 구조를 바꾸지 않고 줄바꿈 폭에만 반영한다.
  for (const newline of ['\n', '\r\n']) {
    const mixed = ['1. 상위', '   ', '   ', '   - 하위', '     ', '   상위 본문', '', '   일반'].join(newline);
    const cache = editorLayout.createEditorLineLayoutCache();
    const measure = (content, change) => editorLayout.getEditorLineLayout(cache, {
      ...modeOptions, content, wrapEnabled: true, change,
      lineStartOffsets: offsets.createTextOffsetIndex(content).lineStartOffsets
    });
    const nested = measure(mixed);
    assert.deepEqual(nested.listLayouts.map(line => line?.ownerLineIndex ?? null), [0, 0, 0, 3, 3, 0, null, null]);
    assert.equal(nested.getListOwner(3).parent.marker.label, '1');
    const changed = '9' + mixed.slice(1);
    assert.equal(measure(changed, textChanges.getTextChange(mixed, changed)).getListOwner(5).marker.label, '9');

    for (const indent of ['  ', '    ', '\t']) {
      const base = ['- 상위', indent + '1. 하위', ''].join(newline);
      const number = indent + '2. ';
      for (const extra of ['', ' ', '\t  ']) {
        const item = number + extra;
        const withNumber = base + item;
        const child = measure(withNumber).getListOwner(2);
        const exit = listMarkers.getEmptyListExit(item, child, 4, () => null);
        assert.equal(exit.replacement, '- ');
        assert.equal(listMarkers.getEmptyListExit(item + '내용', child, 4, () => null), null);
        const promoted = base + exit.replacement;
        const parent = measure(promoted, textChanges.getTextChange(withNumber, promoted)).getListOwner(2);
        assert.equal(listMarkers.getEmptyListExit(exit.replacement, parent, 4, () => null).replacement, '');
        assert.equal(measure(base, textChanges.getTextChange(promoted, base)).getListOwner(2), null);
      }
    }

    const fences = editorLayout.createFencedCodeBlockCache();
    const ranges = (source, change) => editorLayout.getFencedCodeBlockRanges(fences, source,
      offsets.createTextOffsetIndex(source).lineStartOffsets, change);
    const open = ['  ````js', 'code', '  ```'].join(newline);
    assert.equal(ranges(open)[0].closingLineIndex, undefined);
    const closed = open + '`';
    assert.equal(ranges(closed, textChanges.getTextChange(open, closed))[0].closingLineIndex, 2);
    assert.equal(ranges('``` inline ```').length, 0);
    const insetContent = ['1. abcdef', '   abcdef', 'ordinary'].join(newline);
    const insetIndex = offsets.createTextOffsetIndex(insetContent);
    const insetLayout = editorLayout.getEditorLineLayout(editorLayout.createEditorLineLayoutCache(), {
      ...modeOptions,
      content: insetContent,
      lineStartOffsets: insetIndex.lineStartOffsets,
      wrapEnabled: true
    });
    for (const lineIndex of [0, 1]) {
      assert.equal(insetLayout.listLayouts[lineIndex].prefixLength, 3);
      assert.equal(insetLayout.listLayouts[lineIndex].visualIndentWidth, 4);
      assert.equal(insetLayout.listLayouts[lineIndex].prefixWidth, 3);
      assert.equal(insetLayout.getLineHeight(lineIndex), 40);
      assert.equal(insetLayout.listLayouts[lineIndex].indentGuideCount, 0);
    }
    assert.equal(insetLayout.listLayouts[1].ownerLineIndex, 0);
    assert.equal(insetLayout.listLayouts[2], null);
    assert.equal(insetLayout.getLineTop(2), 80);
  }

  assert.equal(editorScrollExtent.getEditorScrollHeight({
    baseBottomPadding: 8,
    clientHeight: 500,
    renderedContentHeight: 1_184,
    topPadding: 8
  }), 1_200);
  assert.equal(editorScrollExtent.getEditorScrollHeight({
    baseBottomPadding: 8,
    clientHeight: 500,
    renderedContentHeight: 200,
    topPadding: 8
  }), 500);
  assert.equal(editorScrollExtent.getRenderWheelScrollDelta({
    deltaMode: 0,
    deltaY: 240,
    lineHeight: 20,
    pageHeight: 500,
    shiftKey: false
  }), 240);
  assert.equal(editorScrollExtent.getRenderWheelScrollDelta({
    deltaMode: 1,
    deltaY: -3,
    lineHeight: 20,
    pageHeight: 500,
    shiftKey: false
  }), -60);
  assert.equal(editorScrollExtent.getRenderWheelScrollDelta({
    deltaMode: 2,
    deltaY: 1,
    lineHeight: 20,
    pageHeight: 500,
    shiftKey: false
  }), 500);
  assert.equal(editorScrollExtent.getRenderWheelScrollDelta({
    deltaMode: 0,
    deltaY: 240,
    lineHeight: 20,
    pageHeight: 500,
    shiftKey: true
  }), 0);

  const caretScheduler = createFakeRenderViewportScheduler();
  const caretSyncs = [];
  const caretController = new renderViewport.RenderViewportController({
    scheduler: caretScheduler.scheduler,
    resizeDebounceMs: 80,
    caretRevealSettleDelayMs: 200,
    isWrapSettlingEnabled: () => true,
    onViewportWidthChange() {},
    onViewportHeightChange() {},
    onWrapSettlingChange() {},
    onCaretSync: (revealCaret) => caretSyncs.push(revealCaret)
  });
  caretController.requestCaretReveal();
  caretController.syncCaretAfterLayout();
  assert.equal(caretScheduler.timeoutCount, 1);
  caretController.cancelCaretReveal();
  assert.equal(caretScheduler.timeoutCount, 0);
  caretScheduler.flushTimeouts();
  caretController.syncCaretAfterLayout();
  caretController.requestCaretReveal();
  caretScheduler.flushTimeouts();
  assert.deepEqual(caretSyncs, [true, true, false, true, true]);
  caretController.requestCaretReveal(false);
  assert.equal(caretSyncs.length, 5);
  assert.equal(caretScheduler.timeoutCount, 1);
  caretScheduler.flushTimeouts();
  assert.deepEqual(caretSyncs, [true, true, false, true, true, true]);

  const viewportScheduler = createFakeRenderViewportScheduler();
  const viewportWidths = [];
  const viewportHeights = [];
  const wrapSettlingStates = [];
  const viewportController = new renderViewport.RenderViewportController({
    scheduler: viewportScheduler.scheduler,
    resizeDebounceMs: 80,
    caretRevealSettleDelayMs: 200,
    isWrapSettlingEnabled: () => true,
    onViewportWidthChange: (width) => viewportWidths.push(width),
    onViewportHeightChange: (height) => viewportHeights.push(height),
    onWrapSettlingChange: (isSettling) => wrapSettlingStates.push(isSettling),
    onCaretSync() {}
  });
  viewportController.connectViewport(500, 400);
  viewportController.observeViewportSize(510, 410);
  assert.deepEqual(wrapSettlingStates, []);
  viewportScheduler.flushTimeouts();
  assert.deepEqual(viewportWidths, [500, 510]);
  assert.equal(viewportScheduler.animationFrameCount, 1);
  viewportScheduler.flushAnimationFrame();
  viewportScheduler.flushAnimationFrame();
  viewportController.observeViewportSize(620, 420);
  viewportController.observeViewportSize(640, 430);
  assert.deepEqual(wrapSettlingStates, [true]);
  assert.equal(viewportScheduler.timeoutCount, 1);
  viewportScheduler.flushTimeouts();
  assert.deepEqual(viewportWidths, [500, 510, 640]);
  assert.deepEqual(viewportHeights, [400, 410, 420, 430]);
  viewportScheduler.flushAnimationFrame();
  assert.deepEqual(wrapSettlingStates, [true]);
  viewportScheduler.flushAnimationFrame();
  assert.deepEqual(wrapSettlingStates, [true, false]);
  viewportController.observeViewportSize(640, 435);
  assert.equal(viewportScheduler.timeoutCount, 0);
  assert.equal(viewportScheduler.animationFrameCount, 0);
  assert.deepEqual(viewportWidths, [500, 510, 640]);
  viewportController.observeViewportSize(700, 440);
  assert.deepEqual(wrapSettlingStates, [true, false, true]);
  viewportController.disconnectViewport();
  assert.equal(viewportScheduler.timeoutCount, 0);
  assert.equal(viewportScheduler.animationFrameCount, 0);
  assert.deepEqual(wrapSettlingStates, [true, false, true, false]);
  viewportScheduler.flushTimeouts();
  assert.deepEqual(viewportWidths, [500, 510, 640]);

  // 입력 시작 시에는 대기 중인 전체 입력창 폭을 즉시 확정한다.
  viewportController.connectViewport(700, 440);
  assert.equal(viewportController.hasPendingViewportWidth(), false);
  viewportController.observeViewportSize(760, 440);
  assert.equal(viewportController.hasPendingViewportWidth(), true);
  viewportController.flushPendingViewportWidth();
  assert.equal(viewportController.hasPendingViewportWidth(), false);
  assert.equal(viewportScheduler.timeoutCount, 0);
  assert.equal(viewportWidths.at(-1), 760);
  const flushedWidthCount = viewportWidths.length;
  viewportController.flushPendingViewportWidth();
  assert.equal(viewportWidths.length, flushedWidthCount);
  viewportController.dispose();
  viewportController.flushPendingViewportWidth();
  viewportScheduler.flushAnimationFrame();
  assert.equal(viewportWidths.length, flushedWidthCount);

  const nestedModeContent = '    1. item\n       continuation';
  const nestedModeIndex = offsets.createTextOffsetIndex(nestedModeContent);
  const nestedModeLayout = editorLayout.getEditorLineLayout(editorLayout.createEditorLineLayoutCache(), {
    ...modeOptions,
    content: nestedModeContent,
    lineStartOffsets: nestedModeIndex.lineStartOffsets,
    wrapEnabled: true
  });
  assert.ok(nestedModeLayout.listLayouts[1]);
  assert.equal(nestedModeLayout.listLayouts[1].indentGuideCount, 0);

  for (const newline of ['\n', '\r\n']) {
    for (const tabSize of [4, 8]) {
      const unit = ' '.repeat(tabSize);
      const guideContent = [
        `${unit}parent`, `${unit.repeat(2)}1. item`, `${unit.repeat(3)}a) nested`,
        `${unit.repeat(3)}   continuation`, '', '1. root', `${unit}A. nested`, '',
        `${unit.repeat(2)}normal`, `${unit.repeat(3)}- first`, `${unit}* outdent`,
        `${unit.repeat(3)}+ deeper`
      ].join(newline);
      const guideCache = editorLayout.createEditorLineLayoutCache();
      const guideOptions = {
        ...modeOptions, content: guideContent, tabSize, wrapEnabled: true,
        lineStartOffsets: offsets.createTextOffsetIndex(guideContent).lineStartOffsets
      };
      const guideLayout = editorLayout.getEditorLineLayout(guideCache, guideOptions);
      assert.deepEqual(guideLayout.listLayouts.map(line => line?.indentGuideCount ?? null),
        [null, 1, 1, 1, null, 0, 0, null, null, 2, 1, 1]);

      // 목록 원문은 그대로여도 앞선 일반 줄의 들여쓰기 변경을 캐시 종료 조건에 반영한다.
      const changedContent = guideContent.slice(unit.length);
      const changedGuideOptions = {
        ...guideOptions, content: changedContent,
        lineStartOffsets: offsets.createTextOffsetIndex(changedContent).lineStartOffsets,
        change: textChanges.getTextChange(guideContent, changedContent)
      };
      const changedGuideLayout = editorLayout.getEditorLineLayout(guideCache, changedGuideOptions);
      assert.deepEqual(changedGuideLayout.listLayouts.map(line => line?.indentGuideCount ?? null),
        [null, 0, 0, 0, null, 0, 0, null, null, 2, 1, 1]);
      const freshGuideLayout = editorLayout.getEditorLineLayout(editorLayout.createEditorLineLayoutCache(), changedGuideOptions);
      assert.deepEqual(changedGuideLayout.listLayouts, freshGuideLayout.listLayouts);
    }
  }


  const wrappedLineCount = 12_000;
  const wrappedContent = Array.from(
    { length: wrappedLineCount },
    (_, index) => index % 7 === 0 ? `${index + 1}. wrapped body text` : `plain line ${index}`
  ).join('\n');
  const wrappedIndex = offsets.createTextOffsetIndex(wrappedContent);
  const fencedCache = editorLayout.createFencedCodeBlockCache();
  const fencedRanges = editorLayout.getFencedCodeBlockRanges(
    fencedCache,
    wrappedContent,
    wrappedIndex.lineStartOffsets
  );
  const layoutOptions = {
    content: wrappedContent,
    lineStartOffsets: wrappedIndex.lineStartOffsets,
    contentWidth: 16,
    fencedCodeRanges: fencedRanges,
    wrapEnabled: true,
    measurements: { content: '', context: '', heights: {} },
    measurementContext: 'render',
    measuredLineHeight: 20,
    fencedCodeHorizontalPadding: 12,
    tabSize: 4,
    measureTextEndWidth: (text, start = 0) => start + text.length,
    measureTextWidth: (text) => text.length,
    getListContinuationIndent: (marker) => listMarkers.getListContinuationIndent(marker, 4)
  };
  const incrementalLayoutCache = editorLayout.createEditorLineLayoutCache();
  editorLayout.getEditorLineLayout(incrementalLayoutCache, layoutOptions);
  const wrappedChange = {
    rangeStart: wrappedContent.lastIndexOf('plain line'),
    beforeText: 'plain',
    afterText: 'PLAIN'
  };
  const changedWrappedContent = textChanges.applyTextChange(wrappedContent, wrappedChange);
  const changedWrappedIndex = offsets.createTextOffsetIndex(changedWrappedContent);
  const changedFencedRanges = editorLayout.getFencedCodeBlockRanges(
    fencedCache,
    changedWrappedContent,
    changedWrappedIndex.lineStartOffsets,
    wrappedChange
  );
  const incrementalLayout = editorLayout.getEditorLineLayout(incrementalLayoutCache, {
    ...layoutOptions,
    content: changedWrappedContent,
    lineStartOffsets: changedWrappedIndex.lineStartOffsets,
    fencedCodeRanges: changedFencedRanges,
    change: wrappedChange
  });
  assert.ok(incrementalLayout.visitedLineCount <= 2, `layout revisited ${incrementalLayout.visitedLineCount} lines`);
  assert.ok(fencedCache.visitedLineCount <= 2, `fence scan revisited ${fencedCache.visitedLineCount} lines`);
  const freshLayout = editorLayout.getEditorLineLayout(editorLayout.createEditorLineLayoutCache(), {
    ...layoutOptions,
    content: changedWrappedContent,
    lineStartOffsets: changedWrappedIndex.lineStartOffsets,
    fencedCodeRanges: changedFencedRanges,
    change: null
  });
  assert.equal(incrementalLayout.totalHeight, freshLayout.totalHeight);
  for (const lineIndex of [0, 1, 6, 7, wrappedLineCount - 2, wrappedLineCount - 1]) {
    assert.equal(incrementalLayout.getLineTop(lineIndex), freshLayout.getLineTop(lineIndex));
    assert.equal(incrementalLayout.getLineHeight(lineIndex), freshLayout.getLineHeight(lineIndex));
    assert.deepEqual(incrementalLayout.listLayouts[lineIndex], freshLayout.listLayouts[lineIndex]);
  }

  function assertCheckpointedRender(pathOrName, content, range, cacheField) {
    const index = offsets.createTextOffsetIndex(content);
    const cache = documentFormats.createDocumentRenderCache();
    const cached = documentFormats.parseDocumentForRender(content, {
      pathOrName,
      tabSize: 4,
      lineStartOffsets: index.lineStartOffsets,
      lineRange: range,
      renderCache: cache
    });
    const initialVisits = cache[cacheField].visitedLineCount;
    const repeated = documentFormats.parseDocumentForRender(content, {
      pathOrName,
      tabSize: 4,
      lineStartOffsets: index.lineStartOffsets,
      lineRange: range,
      renderCache: cache
    });
    const repeatedVisits = cache[cacheField].visitedLineCount;
    const fresh = documentFormats.parseDocumentForRender(content, {
      pathOrName,
      tabSize: 4,
      lineStartOffsets: index.lineStartOffsets,
      lineRange: range
    });
    assert.deepEqual(repeated.lines, fresh.lines, `${pathOrName} cached tokens changed`);
    assert.deepEqual(cached.lines, fresh.lines, `${pathOrName} initial cached tokens changed`);
    assert.ok(initialVisits > 1_000, `${pathOrName} did not exercise a deep prefix`);
    assert.ok(repeatedVisits <= 320, `${pathOrName} revisited ${repeatedVisits} lines`);
    return { cache, index };
  }

  const markdownLines = Array.from({ length: 12_000 }, (_, index) => {
    if (index === 2) return '<!--';
    if (index === 11_850) return '-->';
    return `markdown ${index}`;
  });
  const markdownContent = markdownLines.join('\n');
  const markdownRange = { startLine: 11_700, endLine: 11_760 };
  const markdownCheckpoint = assertCheckpointedRender(
    'large.md',
    markdownContent,
    markdownRange,
    'lineOriented'
  );
  const markdownChange = {
    rangeStart: markdownCheckpoint.index.lineStartOffsets[11_990],
    beforeText: 'markdown',
    afterText: 'MARKDOWN'
  };
  const changedMarkdown = textChanges.applyTextChange(markdownContent, markdownChange);
  const changedMarkdownIndex = offsets.createTextOffsetIndex(changedMarkdown);
  const changedMarkdownRange = { startLine: 11_980, endLine: 11_999 };
  const changedMarkdownCached = documentFormats.parseDocumentForRender(changedMarkdown, {
    pathOrName: 'large.md',
    tabSize: 4,
    lineStartOffsets: changedMarkdownIndex.lineStartOffsets,
    lineRange: changedMarkdownRange,
    renderCache: markdownCheckpoint.cache,
    contentChange: markdownChange
  });
  const changedMarkdownFresh = documentFormats.parseDocumentForRender(changedMarkdown, {
    pathOrName: 'large.md',
    tabSize: 4,
    lineStartOffsets: changedMarkdownIndex.lineStartOffsets,
    lineRange: changedMarkdownRange
  });
  assert.deepEqual(changedMarkdownCached.lines, changedMarkdownFresh.lines);
  assert.ok(
    markdownCheckpoint.cache.lineOriented.visitedLineCount <= 520,
    `markdown edit revisited ${markdownCheckpoint.cache.lineOriented.visitedLineCount} lines`
  );

  const plainLines = Array.from({ length: 12_000 }, (_, index) => {
    if (index === 2 || index === 11_850) return '```';
    return `plain ${index}`;
  });
  assertCheckpointedRender(
    'large.txt',
    plainLines.join('\n'),
    { startLine: 11_700, endLine: 11_760 },
    'lineOriented'
  );

  const jsoncContent = ['{', '  /*', ...Array.from({ length: 6_000 }, (_, i) => `  comment ${i}`), '  */', '  "ok": true', '}'].join('\n');
  assertCheckpointedRender(
    'large.jsonc',
    jsoncContent,
    { startLine: 5_700, endLine: 5_760 },
    'jsonc'
  );
  const yamlContent = ['message: |', ...Array.from({ length: 6_000 }, (_, i) => `  value ${i}`), 'done: true'].join('\n');
  assertCheckpointedRender(
    'large.yaml',
    yamlContent,
    { startLine: 5_700, endLine: 5_760 },
    'yaml'
  );

  const lru = new boundedCollections.BoundedLruCache(2);
  lru.set('a', 1);
  lru.set('b', 2);
  assert.equal(lru.get('a'), 1);
  lru.set('c', 3);
  assert.equal(lru.get('b'), undefined);
  assert.equal(lru.size, 2);
  assert.equal(lru.delete('a'), true);
  assert.equal(lru.delete('missing'), false);
  assert.equal(lru.get('a'), undefined);
  assert.equal(lru.size, 1);
  const recent = new boundedCollections.BoundedRecentSet(2);
  recent.add('a');
  recent.add('b');
  recent.add('c');
  assert.equal(recent.has('a'), false);
  assert.equal(recent.has('c'), true);

  const budgetHistories = new Map();
  for (const id of ['first', 'second', 'active']) {
    const initial = { content: '', selection: { start: 0, end: 0 } };
    const after = { content: id.repeat(1_000), selection: { start: id.length * 1_000, end: id.length * 1_000 } };
    const history = new editorUndo.EditorUndoHistory(initial, { maxBytes: 1_000_000 });
    history.record(initial, after, { change: textChanges.getTextChange(initial.content, after.content) });
    budgetHistories.set(id, history);
  }
  const windowBudget = new editorUndo.EditorUndoWindowBudget(14_000);
  windowBudget.touch('first');
  windowBudget.touch('second');
  windowBudget.touch('active');
  const remainingUndoBytes = windowBudget.enforce(budgetHistories, 'active');
  assert.ok(remainingUndoBytes <= 14_000);
  assert.equal(budgetHistories.get('active').canUndo(), true);
  assert.equal(budgetHistories.get('first').canUndo(), false);

  const fakeWorkers = [];
  const workerClient = new diagnosticClient.DocumentDiagnosticWorkerClient(() => {
    const worker = {
      onmessage: null,
      onerror: null,
      request: null,
      terminated: false,
      postMessage(request) { this.request = request; },
      terminate() { this.terminated = true; }
    };
    fakeWorkers.push(worker);
    return worker;
  });
  const firstDiagnostic = workerClient.diagnose({ requestId: 1, content: '{}', pathOrName: 'a.json', featureSettings: {}, locale: 'en' });
  const firstCancellation = assert.rejects(
    firstDiagnostic,
    (error) => error instanceof diagnosticClient.DocumentDiagnosticCancelledError
  );
  const secondDiagnostic = workerClient.diagnose({ requestId: 2, content: '{}', pathOrName: 'b.json', featureSettings: {}, locale: 'en' });
  await firstCancellation;
  assert.equal(fakeWorkers[0].terminated, true);
  fakeWorkers[1].onmessage({ data: { requestId: 2, diagnostic: null, durationMs: 1 } });
  assert.equal((await secondDiagnostic).requestId, 2);
  assert.equal(fakeWorkers[1].terminated, true);

  assert.equal(documentStats.countDocumentCharacters(''), 0);
  assert.equal(documentStats.countDocumentCharacters('hello world\t!'), 13);
  assert.equal(documentStats.countDocumentCharacters('안녕\n하세요'), 5);
  assert.equal(documentStats.countDocumentCharacters('안녕\r\n하세요'), 5);
  assert.equal(documentStats.countDocumentCharacters('안녕\r하세요'), 5);
  assert.equal(documentStats.countDocumentCharacters('😀'), 1);
  assert.equal(documentStats.countDocumentCharacters('a😀b'), 3);
  assert.equal(documentStats.countDocumentCharacters('\uD83D'), 1);
  assert.equal(documentStats.countDocumentCharacters('\uDE00'), 1);

  const charCache = new documentStats.DocumentCharacterCountCache();
  assert.equal(charCache.get('tab-1', 'hello'), 5);
  assert.equal(charCache.inspectedCharacters, 5);
  assert.equal(charCache.get('tab-1', 'hello'), 5);
  assert.equal(charCache.inspectedCharacters, 0);

  const editCases = [
    ['hello', 'hello world'],
    ['hello world', 'hello\r\nworld'],
    ['hello\r\nworld', 'hello world'],
    ['a😀b', 'a😀XYb'],
    ['a😀b', 'ab'],
    ['a😀b', 'a\uD83Db'],
    ['a\uD83Db', 'a😀b'],
    ['a\uD83DX\uDE00b', 'a😀b'],
    ['\uD83D\uDE00', '\uD83D'],
    ['\uD83D', '😀']
  ];
  for (const [index, [beforeText, afterText]] of editCases.entries()) {
    const tabId = `edit-${index}`;
    assert.equal(charCache.get(tabId, beforeText), documentStats.countDocumentCharacters(beforeText));
    const change = textChanges.getTextChange(beforeText, afterText);
    const updatedCount = charCache.applyChange(tabId, beforeText, afterText, change);
    assert.equal(updatedCount, documentStats.countDocumentCharacters(afterText));
    assert.equal(charCache.get(tabId, afterText), updatedCount);
    assert.equal(charCache.inspectedCharacters, 0);
  }

  assert.equal(charCache.get('tab-a', 'alpha\nbeta'), 9);
  assert.equal(charCache.get('tab-b', '123456'), 6);
  assert.equal(charCache.get('tab-a', 'alpha\nbeta'), 9);
  assert.equal(charCache.inspectedCharacters, 0);
  charCache.deleteTab('tab-a');
  assert.equal(charCache.get('tab-a', 'alpha\nbeta'), 9);
  assert.equal(charCache.inspectedCharacters, 10);

  assert.equal(charCache.applyChange('tab-fallback', 'stale', 'fresh text', null), 10);
  assert.equal(charCache.inspectedCharacters, 10);
  assert.equal(charCache.applyChange('tab-skip', 'unknown', 'unknown!', { rangeStart: 7, beforeText: '', afterText: '!' }), 8);
  assert.equal(charCache.inspectedCharacters, 8);

  const largeDoc = 'a'.repeat(1_000_000);
  assert.equal(charCache.get('large-tab', largeDoc), 1_000_000);
  const largeEdited = `${largeDoc.slice(0, 500_000)}X${largeDoc.slice(500_000)}`;
  const largeChange = { rangeStart: 500_000, beforeText: '', afterText: 'X' };
  const largeUpdated = charCache.applyChange('large-tab', largeDoc, largeEdited, largeChange);
  assert.equal(largeUpdated, 1_000_001);
  assert.ok(charCache.inspectedCharacters <= 3, `expected <= 3 inspected chars, got ${charCache.inspectedCharacters}`);
  assert.equal(charCache.get('large-tab', largeEdited), 1_000_001);
  assert.equal(charCache.inspectedCharacters, 0);

  const selectionCache = new documentStats.DocumentSelectionCharacterCountCache();
  assert.equal(selectionCache.getSingleRange(largeDoc, 5, 5, 1_000_000), 0);
  assert.equal(selectionCache.inspectedCharacters, 0);
  assert.equal(selectionCache.getSingleRange(largeDoc, 0, largeDoc.length, 1_000_000), 1_000_000);
  assert.equal(selectionCache.inspectedCharacters, 0);
  assert.equal(selectionCache.getSingleRange(largeDoc, 100_000, 600_000, 1_000_000), 500_000);
  assert.equal(selectionCache.getSingleRange(largeDoc, 100_000, 600_000, 1_000_000), 500_000);
  assert.equal(selectionCache.inspectedCharacters, 0);
  assert.equal(selectionCache.getSingleRange(largeDoc, 100_000, 600_001, 1_000_000), 500_001);
  assert.equal(selectionCache.inspectedCharacters, 1);
  assert.equal(selectionCache.getSingleRange(largeDoc, 100_002, 600_001, 1_000_000), 499_999);
  assert.equal(selectionCache.inspectedCharacters, 2);

  const freshSelectionCache = new documentStats.DocumentSelectionCharacterCountCache();
  assert.equal(freshSelectionCache.getSingleRange(largeDoc, 0, 999_999, 1_000_000), 999_999);
  assert.equal(freshSelectionCache.inspectedCharacters, 1);

  const emojiDoc = 'a😀b\r\nc😀d';
  const emojiTotal = documentStats.countDocumentCharacters(emojiDoc);
  assert.equal(emojiTotal, 6);
  const emojiSelectionCache = new documentStats.DocumentSelectionCharacterCountCache();
  for (let start = 0; start <= emojiDoc.length; start += 1) {
    for (let end = start; end <= emojiDoc.length; end += 1) {
      const actual = emojiSelectionCache.getSingleRange(emojiDoc, start, end, emojiTotal);
      assert.equal(actual, documentStats.countDocumentCharacters(emojiDoc, start, end));
    }
  }
  assert.equal(emojiSelectionCache.getSingleRange('😀😀', 0, 2, 2), 1);
  assert.equal(emojiSelectionCache.getSingleRange('😀😀', 1, 3, 2), 2);
  assert.equal(emojiSelectionCache.getSingleRange('😀😀', 2, 4, 2), 1);

  assert.deepEqual(
    documentStats.countMultiCaretSelectedCharacters('abcd\nefgh', [{ anchor: 1, head: 1 }, { anchor: 6, head: 6 }], 8),
    { hasSelection: false, count: 0, inspectedCharacters: 0 }
  );
  assert.deepEqual(
    documentStats.countMultiCaretSelectedCharacters('a😀\r\nb😀', [{ anchor: 0, head: 3 }, { anchor: 8, head: 6 }], 5),
    { hasSelection: true, count: 3, inspectedCharacters: 5 }
  );

  console.log(
    `Validated render core: CRLF offsets, logarithmic hit testing (${rectCalls} reads), `
      + `XML range cache (${xmlParseDuration.toFixed(1)}ms), 250k-line uniform layout (${uniformDuration.toFixed(1)}ms), `
      + `incremental layout/parser checkpoints, viewport lifecycle, prioritized editor commands, shared input diffs, bounded caches/undo, worker cancellation, `
      + `auto-pair right-context rules, paired-delimiter highlighting, JSON pair Enter, arrow substitutions, editor duplication, list-marker backspace, Markdown heading application, render checkboxes, new-table templates, `
      + `table copy-on-write, and softened content-weighted column widths with a 100px minimum.`
  );
} finally {
  await server.close();
}
