# Natural Text Editing Guidelines

[한국어](natural-text-editing.md)

This document defines behavioral guidelines for editors that provide syntax highlighting or structured presentation while remaining as predictable as a plain text editor. It is based on the current editing contract of the `text-pad` render mode and is written so the same principles can be applied to desktop applications and web services.

In this document, source text means the actual string that is saved, while the rendered layer means syntax highlighting and structural presentation drawn over that source. The caret indicates where the next character will be inserted, and the selection is the source range that the next edit will replace.

## Goals

Natural editing is not editing with the most features. It is editing that does not violate the user's expectation of what happens next.

- Input must appear at the same location in both the visible editor and the saved source text.
- Even when the application assists a single key press by inserting or removing multiple characters, the user must experience the complete result as one action.
- The caret and selection must retain the same semantic position before and after an edit.
- When an assistance rule does not apply, the editor must safely fall back to the operating system and input element's default behavior.
- The rendered layer must never normalize or rewrite source text without an explicit edit from the user.

## Source-based editing model

- Allowed caret positions and deletion ranges come from a source-to-display character model. Virtualized paragraphs outside the viewport use the same model; missing display elements must not permit input inside hidden markers or tags. For example, typing at the document end of `<p>end</p>` produces `<p>endX</p>`.
- Collapsed bodies are excluded from movement and character deletion. Disclosure state survives a trip outside the viewport without changing source text, and the editing model and display use the same state.
- Synchronize actual scroll position and virtualized display rows before keyboard or pointer input. Do not drop an add-caret key immediately after moving to the document start, or interpret a click after scrolling to the top using rows from the previous viewport.
- Single and multiple selections preserve direction through an anchor and a moving head. After input, Undo, Redo, and a round trip between tabs, backward selections extend from the same anchor. Selecting `abc[def]` from right to left, replacing it, and undoing makes Shift+Left extend to `ab[cdef]`.
- Ordinary highlighted lines and rich paragraphs containing links or HTML use the same displayed-character boundary rules. Both `**abc**` and `**abc** user@example.com` allow movement, input, and deletion inside bold text without damaging hidden asterisks. Emoji clusters and character references are deleted as one displayed character.
- Structural commands for lists, checkboxes, and indentation take precedence over displayed-character commands. Enter at the end of either `- plain` or `- user@example.com` creates the next `- ` item. Backspace at the start of a quote body removes the current line's quote prefix. Each change is one Undo step.
- Single and multiple carets use the same actual visual-row search for vertical movement. After locating the adjacent row through the inter-row gap, resolve its horizontal position at the glyph height's center. Heading sizes and paragraph margins are not treated as fixed line heights, and consecutive vertical movement preserves the original horizontal position across short lines. Display elements provide coordinates and drawing.

## Display-only wrapping in source mode

- Source mode also wraps at the window width. Prefer whitespace boundaries and break within a word when that word exceeds the available width. Display wrapping does not change source text, copying, saving, dirty state, or Undo history. For example, `가나다 abcdef` remains `가나다 abcdef` in the source even when a narrow window displays it across several rows.
- Preserve source selection offsets when changing the window width or mode. The input element's native caret, clicks, dragging, Up/Down arrows, and Home/End follow wrapped display rows. The input element draws the source caret directly, and search highlights use the same font, display width, and scroll position.
- Render-only editing assistance, including automatic pairs and indentation continuation, does not apply in source mode. Preserve spaces, tabs, and newlines entered by the user.

## Arrow keys and selection across formatting

- When there is no preceding visual row, `ArrowUp` moves to the first reachable caret position on the current row; when there is no following visual row, `ArrowDown` moves to its last reachable position. Source mode uses the input element's native behavior, while render mode uses actual visual rows and allowed source boundaries.
- For a rendered list, the first position is the body start after its marker and structural whitespace. Left from the body start moves to the previous line's end. For example, from `- ab|cd`, Up moves to `- |abcd` and Down moves to `- abcd|`.
- Preserve ordinary vertical movement while another visual row exists through soft wrapping or display-only structural expansion. Apply the boundary movement only after reaching the first or last visual row.
- Arrow keys with and without `Shift` follow the rendered structure. While holding `Shift`, keep the original anchor when shrinking the selection or extending it past the anchor in the opposite direction. Arrow-key movement and selection preserve source text, dirty state, and Undo history even at either end of the document. IME composition and Ctrl/Alt/Meta combinations keep their existing handling.

## Multiple-caret editing

- In both source and render modes, the primary and additional carets share one blink cycle and turn on and off together. Adding a caret later or redisplaying it after a screen update never shifts its phase; restarting the blink after movement or input applies to every caret together.
- In source and rendered document text, `Alt+ArrowUp` or `Alt+ArrowDown` adds a caret at the primary caret's horizontal position on the preceding or following visual row, making the new caret primary. Soft wraps count as visual rows. Clamp short rows to their end and never duplicate an existing position. Keep existing table input inside table cells.
- Hold the middle mouse button and drag up or down to create a caret on each visual row crossed from the starting row. Moving horizontally also creates a rectangular selection between the starting and current horizontal positions on each row. Retain the carets and selections after release, and scroll when dragging beyond the editing viewport.
- Apply text insertion, Backspace/Delete, Enter/Tab, and paste to all carets or selections together. Insert the requested strings literally during multiple-caret editing, without chaining single-caret automatic pairing, list continuation, or substitutions. Render mode uses allowed display boundaries and preserves hidden formatting outside the selected text. Delete emoji and combining sequences as whole graphemes and preserve LF/CRLF source line endings.
- Arrow keys and Home/End move all carets; Shift combinations retain each selection anchor. Merge overlapping selections and duplicate carets so the same source is never edited twice.
- Copy joins selected fragments in document order with newlines. If all carets are collapsed, copy each caret's source line. When the pasted line count matches the caret count, distribute one line to each caret in document order; otherwise insert the entire string at every position. For example, pasting `가\n나\n다` at three carets inserts `가`, `나`, and `다` respectively. Cut removes the same copied ranges.
- Compose Korean and other IME input at the primary caret using the operating system input method, then apply the committed string to the other carets. Keep composition and replication in one Undo action. Consecutive ordinary typing/deletion uses the existing time-based grouping for the same caret set; paste, selection replacement, and newline insertion are independent actions. Undo and Redo restore every caret, selection direction, and the primary caret.
- Escape or an ordinary click that moves the document caret clears additional carets and selections. Mode/tab switching, Select All, and document search also clear multiple-caret state. Creating, moving, or clearing carets alone never changes source text, dirty state, or Undo history.

## Rendered layout and pointer selection

- Moving the window or restoring editor focus alone must not scroll back to the caret. Window interaction and focus loss cancel any pending caret reveal while preserving source text and selection. Subsequent actual keyboard navigation, clicks, and edits reveal the input position again.

- When measured visible-line heights increase the document height at the scroll bottom, preserve the bottom position. Do not force a return to the bottom after the user scrolls upward or the editor viewport changes.
- When rendered lines or tables enter or leave the viewport during scrolling, browser selection notifications must not scroll back to the caret if the source selection range is unchanged. Wheel input anywhere in the editor, including table cells, also cancels a pending caret reveal after editing. Subsequent actual keyboard navigation, clicks, and edits reveal the input position again.

- During continuous window-width changes, visible text immediately wraps at the current width. Keep syntax highlighting and line numbers visible, and update line positions, the caret, and selection backgrounds from actual displayed-line heights and text coordinates. Preserve source text and selection offsets. Only offscreen estimates and full-document wrapping in the transparent input wait until width changes stop for 80ms; synchronize the input width before pointer presses, keyboard navigation, text input, or composition starts. Height-only changes must not delay the pending width update.

- Render mode prefers whitespace boundaries and moves a whole word to the next display row. Only a word longer than the available row width may break inside the word. Hyphens and syntax token boundaries are not separate preferred wrapping points. Source newlines remain unchanged.
- The actual height of each displayed line determines subsequent line positions, line numbers, and scroll extent. After content or presentation changes, remeasure displayed lines even when their dimensions are unchanged. Offscreen estimates are not authoritative heights for displayed lines.
- Clicks, Shift-clicks, and both drag endpoints map visible rendered text to source offsets. Selection does not use the transparent input element's separate wrapping geometry. Backward selection and drag autoscrolling outside the viewport are supported.
- Double-click word selection also starts from the rendered text position. Selection backgrounds and the caret use the same rendered ranges; browsers without custom highlights use actual text rectangles for selection backgrounds.
- Show the selection background throughout a drag, before the pointer button is released. Update the endpoint from pointer movement events, and do not repeatedly cancel a pending paint. Use the current theme’s selection background color.
- Clicking and dragging do not change source text or undo history. Subsequent typing and undo use the existing source-offset conversion and edit history paths.

## Document search

- Ctrl+F or Find in the Edit menu searches only the active tab's source text. Tab titles, file paths, menus, and other tabs are excluded. Search is literal with case sensitivity enabled by default, and the search toolbar provides a toggle to switch case sensitivity on or off; the source input and rendered layer never count the same content twice.
- The search toolbar places the search input on the left, followed by the case-sensitivity toggle, current result and total count, previous/next buttons, Replace all button, and close button. Enter/F3 moves forward, Shift+Enter/Shift+F3 moves backward, and navigation wraps at either end. Escape closes search and returns to the editor. Enter used to confirm an IME composition does not navigate results.
- In render mode, highlights use the source boundaries and rectangles of the actual displayed glyphs, including code, bold text, quotes, tables, and soft wrapping. They never use the transparent source input's geometry. Source mode and table inputs use their own actual font, padding, and scroll position.
- When vertical scrolling is available, match positions are marked along the vertical scrollbar track using the theme's search highlight colors, with stronger emphasis on the current match. Markers never block scrollbar interaction and are hidden when there are no matches or no vertical scrollbar.
- Search results use yellow highlights independent of code backgrounds and text selections, with a stronger background and border for the current result. Settings → Editor → Render mode → Colors provides separate colors for all results and the current result in each theme; both source and render modes use these colors.
- Result navigation changes only the source selection. It does not alter content, dirty state, or Undo history; Undo while editing the query stays within the search input. Switching tabs or editing content recomputes the active document's results. Scrolling and resizing update highlight positions.
- Clicking the Replace all button opens a popup with a replacement input and Apply button. Pressing Escape while the popup is open closes only the popup and keeps search open. Applying via the button or a non-composing Enter replaces every current match literally without interpreting replacement patterns, records the whole operation as a single Undo/Redo step (without creating a step or marking dirty when text is unchanged), and reports the count in the status bar.
- Matches without displayed glyphs, such as hidden formatting markers or collapsed content, offer a button to view the source. The display mode stays unchanged until the user chooses it.

## Soft wrapping of keys and values

- In render mode, lines recognized by the syntax parser as a key, separator, and value align subsequent display rows with the value start. This also applies to ENV `export API_URL = value`, INI, Properties, TOML, and JSON/YAML key/value rows. Do not reinterpret `=` or `:` inside strings or comments as separators.
- Measure actual displayed widths, including fonts, tabs, and separator spacing, and remeasure after width or setting changes. Use ordinary wrapping if the value does not start on the first display row or the prefix exceeds 80% of the row width.
- Apply the first-row hanging indent for value alignment only to the outer display row. Unquoted URLs and words between numeric or Boolean value segments must not shift over the key or appear twice; the caret and selection follow the actual displayed glyph positions.
- Consecutive and trailing spaces each occupy width and wrap onto subsequent display rows. Added display indentation and soft wraps do not change source text, copying, saving, or undo history. Clicks, drags, Up/Down, Home/End, and Shift selection follow actual displayed positions. Preserve default source-mode editing.

## Display-only formatting of structured data

- Complete structures within one source line are automatically arranged into display rows in render mode: JSON/JSONC/JSON Lines objects and arrays, YAML flow collections, TOML arrays and inline tables, and XML elements. Line numbers, diagnostics, and JSON Lines record boundaries remain based on source text.
- Display line breaks, configured indentation, and spacing after colons do not insert or replace source characters. For example, `{"items":[1,2]}` appears as follows on screen while copying or saving still produces the original single line.

```json
{
    "items": [
        1,
        2
    ]
}
```

- Do not split structural symbols inside strings or comments. Preserve YAML block/multiline scalars, TOML multiline strings, and XML character data, CDATA, and mixed content. Skip expansion for XML documents containing `xml:space="preserve"`.
- Clicks, drags, selection highlights, and the caret share the same source offsets. Within expanded lines and adjacent source lines, Up/Down, Home/End, PageUp/PageDown, and Shift selection follow actual display rows. At a source boundary shared by two display rows, show the caret at the chosen preceding row end or following row start. Ctrl combinations retain existing document navigation.
- Clicking or moving vertically into an expanded row's indentation padding places the caret before its first character. Font-dependent native hit testing must not skip that character, while positions on subsequent soft-wrapped rows remain intact.
- Typing, deletion, and pasting affect only the selected source range and use existing undo history. Formatting and mode switches create neither dirty state nor undo entries. Source mode and formats with rendering disabled do not expand structures.
- Incomplete or mismatched structures, and lines exceeding 2,000 display rows or 64 nesting levels, retain the basic presentation. CSV/TSV keep their existing tables; do not arbitrarily expand plain text, logs, or INI-like formats with meaningful line boundaries. On narrow windows, cap indentation at 60% of the display row width and remeasure actual heights.

## Core principles

### Use source text as the single source of truth

- Saving, undo, redo, selections, and dirty-state tracking are always based on source text.
- Syntax highlighting, indentation guides, soft wrapping, and virtualization are derived from source text.
- Display-only soft wrapping must not insert newline characters into source text.
- Change only the range the user explicitly edits. Do not normalize whitespace, newlines, delimiters, or quotation marks across the document as a convenience.

### Treat user actions as atomic transactions

- Even if one key press inserts or removes multiple characters, one Undo command must revert the complete result.
- Capture the source text and selection before the edit, then record the final source text and selection once after the feature finishes.
- Do not expose intermediate calculation states as separate Undo steps.
- An action that does not change source text must not create an Undo record.

### Preserve the meaning of the caret and selection

- Adding indentation before a line must leave a caret in the body between the same two characters.
- If the length of a list marker changes, preserve caret and selection positions relative to the body text.
- When multiple selected lines are transformed, update the selection to account for prefixes that were added or removed.
- Undo and Redo must restore not only source text, but also the caret and selection from before and after the edit.

### Define clear boundaries for editing assistance

- In `text-pad`, editing assistance intercepts key input only in render mode.
- Source mode uses the default Tab, Backspace, Enter, bracket, and quotation-mark behavior of the HTML `textarea` multiline input element.
- Decide whether render mode is active once in the top-level input path. Lower-level transformation functions should only calculate their own edit when called.
- Render-mode editing assistance must not intervene during IME composition, including Korean text composition.
- General character assistance must not intercept operating-system or application shortcuts combined with Ctrl, Alt, or Meta, the macOS Command key.

## Automatic character pairing

Automatic pairing inserts a closing character when the user types an opening character, then places the caret between the pair.

The current pairs are:

| Opening character | Closing character |
| --- | --- |
| `(` | `)` |
| `[` | `]` |
| `{` | `}` |
| `"` | `"` |
| `'` | `'` |
| `` ` `` | `` ` `` |

The behavioral contract is:

- Apply pairing in render mode when the setting is enabled, for either a collapsed caret or an active selection.
- Create a new automatic pair only when the caret is at the end of the text or the text to its right begins with whitespace or a configured exception string. Whitespace is always an exception and cannot be removed. The default configurable exception strings are `=` and `:`; users can add or remove other strings in the render-mode editing settings.
- In an allowed right-side context, typing one opening character inserts both characters and moves the caret between them. When disallowed text is to the right, automatic pairing does not intervene and the `textarea` default behavior inserts only the typed character.
- When typing a single quote `'` immediately after a Unicode letter, combining mark, or number, neither automatic pair creation nor closing-quote skipping applies, regardless of the text to the right. Default input inserts just one quote. For example, typing `'` at `don|` produces `don'|`; `п|` and `2024|` also receive just one quote. This uses the existing ordinary-input Undo path.
- If the character at the caret is the same closing bracket, quote, or backtick that the user types and its pair is confirmed on the same source line, leave the source unchanged and move the caret past it. Typing `"` twice therefore leaves only `""` with the caret after the closing quote. Do not skip an unmatched quote on the right when entering a new opening quote.
- If a quote or backtick remains open on the same source line, typing that character inserts only one closing character. Display wrapping does not split the source line; quotes on another source line do not affect the decision.
- Expand the third backtick after optional indentation at the start of a line only outside a code block. When the right-side context allows a new automatic pair, insert an opening fence, an empty code line, a closing fence, and a following line with the same indentation. Leave the caret inside the empty code line and preserve the newline convention and indentation.
- Inside an open block, enter leading backticks one at a time. A line containing only whitespace and a run of at least as many backticks as the opener closes the existing block. For example, after a three-backtick opener, typing once after two closing backticks leaves just three on that line.
- Deleting or cutting all visible text of an inline code span also removes both hidden backtick runs. This includes selections extending into surrounding text and backward drags. Partial deletion preserves the pair. For example, deleting all of `abc` in ``앞 `abc` 뒤`` leaves `앞  뒤`, while deleting only `b` leaves ``앞 `ac` 뒤``. One Undo restores the source and selection direction.
- With an active selection (single-line or multi-line, outside IME composition and without Ctrl, Alt, or Meta), typing an opening pair character `(`, `[`, `{`, `"`, `'`, or `` ` `` wraps the exact selected source text with its matching opening and closing characters without applying the collapsed-caret right-context, preceding-word, or open-quote checks. Keep the wrapped inner text selected and preserve both selection direction (forward or backward) and LF/CRLF line endings so repeated wrapping such as `hello` → `(hello)` → `"(hello)"` works naturally. Typing a closing-only bracket (`)`, `]`, or `}`) uses default selection replacement, selections that partially cross a fenced code delimiter remain blocked by the fenced-code guard, and multi-caret editing inserts the typed character literally without single-caret pair wrapping.
- Pressing Backspace between an empty automatic pair removes both the opening and closing characters.
- Inside rich formatting such as HTML or blockquotes, handle empty automatic pair deletion before deleting a general displayed character.
- Delete a confirmed empty bracket pair on the same source line even when nested, as in `((|))`. Also delete the central pair of symmetric repeated quotes such as `""|""`. Do not guess a match for unpaired characters.
- Automatic insertion, selection wrapping, paired deletion, and backtick code-block expansion are each one Undo action. Undoing selection wrapping restores both the source text and the original selection (including direction). Skipping over a closing character does not change source text and therefore creates no Undo record.
- In Markdown render mode, pressing Left or Right at the inside edge of inline code skips the corresponding backtick run in one step. The outer position is reachable at the start or end of a visual row. Up and Down use the outer position when moving to that row edge.
- The positions before the opening fence and after the closing fence are the source boundaries used to select a code block. A collapsed caret skips fence rows and stays at the nearest edge of the code when there is no adjacent editable line in the direction of travel. Drag between the two boundaries to select the code and its fences without the surrounding line breaks. When the document contains only a code block with no content row, record the first input and creation of the content row as one edit.
- Code blocks and Markdown tables inside blockquotes also expose their exact start and end positions.
- Pressing Backspace within the leading whitespace of the line immediately after a closing fence keeps the code content and line structure, but reduces each run of opening and closing backticks to two characters so only fenced-block syntax is disabled. Place the caret immediately after the two remaining closing backticks, at the position where the removed backticks were. Selection deletion that includes both fences and the complete block remains allowed. Disabling the fences is one Undo action.

## Highlighting paired brackets and quotation marks

In render mode, the editor shows the other end of the paired character touching the caret so the active editing boundary is immediately visible.

- The supported pairs are parentheses `()`, square brackets `[]`, braces `{}`, double quotation marks `""`, and single quotation marks `''`. Backticks remain part of the separate inline and fenced-code behavior, while `< >` is excluded because it conflicts with comparisons and tags.
- With a collapsed caret and editor focus, if the supported character immediately before or after the caret belongs to a complete pair, highlight both the opening and closing character. When two adjacent pairs touch the same caret position, prefer the inner boundary immediately after an opener or immediately before a closer.
- Match brackets only on the same source line, with matching type and nesting order. Display wrapping remains within the same source line. Do not guess a pair for mismatched or unclosed brackets, and do not treat brackets inside a complete quoted string as structural brackets.
- Double and single quotation marks require a closing mark on the same line and honor backslash escapes. An apostrophe used inside a word for contraction or possession is not treated as a paired quotation mark.
- A single-quoted span ends at its first valid closing quote. In `ABC 'DEF' G 'HI' JKLMN`, only `DEF` and `HI` are enclosed; `G` remains ordinary text.
- Complete quoted and bracketed spans retain their existing nesting-depth colors, including the enclosed letters. Script-specific colors must not override these spans; ordinary letters outside them use their script colors.
- Clear the pair highlight when a selection is created, the editor loses focus, or source mode is activated. Draw only ranges that are currently visible; when a virtualized opposite end enters the viewport, render it again from the same source offset.
- This feature is presentation-only and does not change source text, the caret, the selection, or undo history.

### Distinguishing single quotes from apostrophes

- Outside a quotation, a `'` immediately after a Unicode letter, combining mark, or number is a word-internal or trailing apostrophe and does not open a quotation. This applies across scripts.
- A quotation opened at a word boundary ends at its first valid closer. Letters after the closer and whitespace at the inner edges do not prevent closing. `asdfasd 'asdfasdf'asdfasdfsdaf` encloses only `'asdfasdf'`, and `' spaced 'next` encloses only `' spaced '`.
- Inside quotations, skip apostrophes recognized through common contraction suffixes, elision prefixes, Cyrillic combinations, representative Turkish suffixes after proper names or numbers, and another closer within the same word. `'don't stop'next`, `'l'homme arrive'ensuite`, and `'п'ять слів'далі` do not close at internal apostrophes.
- Leading elisions such as `'s morgens`, `'t huis`, `'tis`, and `'90s` do not open quotations. Immediately closed forms such as `'s'`, `'t'`, and `'90s'` are quotations.
- Keep trailing possessives and elisions inside a quotation when a separate closer appears before a new quotation starts. Enclose all of `'dogs' collars'` and `'un po' di pane'`, but treat `'cats' and 'dogs'` as two quotations.
- Color spans and caret-pair highlights share the same decisions. Escaped quotes are excluded as boundaries, and matching never crosses line breaks. `’` and `ʼ` are not automatically converted to straight quotes.
- These rules do not detect languages or fully validate grammar. Recognized apostrophe forms take precedence in ambiguous text such as `'word's`, which could also be a quotation followed by letters. Dialects, names, and unfamiliar elisions may be misclassified; double quotes or whitespace can make ambiguous quotation boundaries explicit.

| Representative context | Examples retained as apostrophes |
| --- | --- |
| English | `don't`, `John's`, `dogs'` |
| French | `l'homme`, `aujourd'hui`, `qu'il` |
| Italian | `l'amico`, `un'amica`, `po'` |
| Catalan, Irish, and names | `d'acord`, `l'home`, `d'fhág`, `O'Neill` |
| Turkish | `Ankara'ya`, `Türkiye'nin`, `2024'te` |
| Cyrillic | `п'ять`, `об'єкт`, `аб'ект` |
| Leading elision | `'s morgens`, `'t huis`, `'tis`, `'90s` |

See [Unicode's word-boundary discussion](https://www.unicode.org/reports/tr29/tr29-49.html#Apostrophe) for apostrophe ambiguity. Representative forms are informed by [Cambridge on English contractions](https://dictionary.cambridge.org/grammar/british-grammar/contractions), [OQLF on French elision](https://vitrinelinguistique.oqlf.gouv.qc.ca/21786/lorthographe/elision-et-apostrophe/elision-facultative), [TDK on Turkish apostrophes](https://tdk.gov.tr/icerik/yazim-kurallari/kesme-isareti/), and [Taaladvies on Dutch elisions](https://taaladvies.net/s-avonds-of-s-avonds-hoofdletter/). These display rules do not implement each language's complete grammar.

## Editing Markdown headings

- In render-enabled `.md` and `.markdown` documents, recognize `# ` through `###### ` after no more than three leading spaces as heading levels 1 through 6.
- In render mode, when a collapsed caret is immediately after `#` through `######` at the start of a line, pressing Space inserts one space and immediately applies that heading level. For example, pressing Space in `##|Heading` produces `## |Heading` and renders a level 2 heading. Here `|` represents the caret.
- Entering `#` through `######` followed by Space at the start of an existing heading replaces its level. For example, typing `#` before an existing level 3 heading to form `#|### Existing heading` and pressing Space produces `# |Existing heading` (level 1). Re-typing `#` through `######` followed by Space immediately after the existing heading marker (`## ###|Heading` or empty `## ###|`), or at the first visible character behind leading hidden inline formatting openers (`## **###|Heading**`, `## [###|Heading](url)`, excluding inline code), also replaces the heading level while preserving 0–3 leading spaces and the inline formatting wrappers.
- While replacing an existing heading level, keep the caret before the hidden old marker so the user can type up to six consecutive hashes. Release this temporary replacement position when an edit other than Space or a caret movement begins.
- The default setting hides the leading heading marker, but keeps the same source range as hidden syntax so source text and selections remain stable. Do not hide or reinterpret the same markers inside a fenced code block.
- Per-level size and weight, marker visibility, and level 1 and 2 dividers are shared display settings for every Markdown document. Changing them alters neither source text nor Undo history.
- Headings containing links or HTML use the same size, weight, marker visibility, and divider settings as plain headings. Rich prose shares the editor's font size, line height, and tab size.
- Typing `#` itself remains ordinary character input. Applying a heading or replacing an existing level with Space keeps the new heading marker and space as Markdown source, and records the complete Space input and old-marker replacement as one Undo action.
- Do not intercept heading application when there is an active selection, IME composition is in progress, Ctrl, Alt, or Meta is pressed, the marker is not after no more than three leading spaces at line start, there are seven or more hashes, the line is inside a fenced code block, or the editor is in source mode.
- Pointer placement, arrow movement, and selection on a heading map the actual rendered glyph widths back to source positions. Do not leave a collapsed caret trapped inside a hidden marker range.
- With heading markers hidden, Backspace just before the first character of the heading text deletes one whitespace character from the end of the marker. For example, `## |Heading` directly below a list item becomes `##|Heading` on the same line. Undo restores the original heading format and caret position.
- Links, emphasis, and inline code inside a heading keep their exact source ranges, and saved text never receives display-only size, weight, color, or divider data.

## Markdown tables

- Body tables must not have an internal vertical scrollbar. Tables and multiline cells display their full height and scroll vertically with the document. Tables wider than the available width may scroll horizontally within the table; the final row's insertion button and focus outline must remain unclipped.

- The shared CSV/TSV and Markdown table editor starts with no cell selected. Highlight a cell and its row/column only after a click or keyboard entry, and clear the selection highlight when focus leaves. Moving to another cell selects only that cell. Keep the header's normal styling independent of selection highlights.
- Render body tables with consecutive header and pipe-delimiter rows using the same cell, row, and column editor as CSV/TSV. Place the table directly in the document without a separate format label, toolbar, or enclosing border. Rendering and mode changes do not modify source text. Keep tables inside code, comments, or lists, and tables exceeding the budget, as source text; display tables inside blockquotes as part of their preview.
- Map cell selection and caret boundaries to actual source positions, including escaped pipes, character references, and `<br>` line breaks. Editing an existing cell changes its content and any delimiters needed for its column, preserving surrounding prose and other cells' whitespace and delimiters. Clearing the first or last cell in a table without exterior pipes adds the exterior pipe needed to keep that column. Row and column operations normalize only that table range while preserving its newline style and column alignment.
- Merge consecutive input only within the same table and cell; record each row or column operation independently. Undo and redo restore both source text and cell selection. Do not intercept cell-navigation keys during IME composition.
- Cell paste, cut, and selection replacement form separate Undo actions from surrounding ordinary input. Keep one Korean composition atomic from start to confirmation even across a pause longer than one second or intermediate character replacement. End ordinary input groups at composition start/end and when leaving a cell. Apply the same rule to CSV/TSV.
- Left and Right pass through character boundaries and across cells. Up and Down pass through visual rows and the table boundaries. A `Shift` selection that starts in a cell keeps its anchor when it reaches another cell or the surrounding prose. Selecting from the start to the end of the table selects its source including the delimiters. A partial selection highlights the selected cell text. Highlight the entire table when the selection covers its full source range.
- `Tab`/`Shift+Tab` move between cells and leave the last/first cell for the following/preceding prose. `Escape` leaves for the following prose. `Ctrl+Home`/`Ctrl+End` leave for the preceding/following prose. If one of these keys exits the table at a document boundary with no prose line, create one empty line and record it as an independent Undo step.
- Tables fill the available body width with a minimum of 500 pixels; narrower regions scroll horizontally within the table. Cells wrap to their width without internal scrolling, including breaks within long words. Each row and its inputs grow or shrink to fit the tallest cell. Window or column resizing and visual wrapping alone add neither source newlines nor Undo records. Apply this layout to the shared CSV/TSV editor as well.
- Allocate column widths in proportion to the square root of each column's total character count, including headers but excluding newlines. Soften a 1:16 character-count ratio to a 1:4 width ratio so shorter columns do not become excessively narrow. Keep each column at least 100 pixels wide and distribute the remaining space among the other columns using their adjusted proportions. Use equal widths for an entirely empty table; if there are too many columns to fit their minimum widths, widen the table and scroll horizontally. Recalculate after content edits until the user adjusts widths manually, then prioritize the manual proportions and minimum width without applying the square-root adjustment. Width changes affect neither source text nor Undo history.
- The table's full height determines subsequent prose positions and scroll extent; long tables scroll vertically with the document. Source selections and copying started outside the table include its source string. Within cells, use the shared table editor's text selection.
- Unfocused Markdown cells safely render emphasis, tags, character references, links, and images. Clicking a cell body selects its entire Markdown input value; keyboard entry uses its existing selection. Restore formatted display on blur. This transition changes neither the document's source mode nor Undo history. Links and disclosure summaries retain their existing actions.
- Preserve the Markdown meaning of tags, character references, and emphasis escapes through cell edits and row/column moves. Display `&lt;kbd&gt;` literally, distinct from `<kbd>`. Map `<br>` outside code to an editable newline and escaped pipes to editable `|`, retaining actual source boundaries. Keep `<br>` inside code literal. Apply actual preview/image height and editing source height to row layout. Leave CSV/TSV plain-text editing unchanged.
- Example: `| 품목 | 수량 |` followed by `| :--- | ---: |` and `| 연필 | 2 |` produces a two-column table aligned left/right. Replacing `연필` with `연필 세트` preserves other cells and surrounding prose; one undo restores `연필`.

## Markdown formatting and HTML

- Long lists rendered in sections around the viewport keep continuous numbering. Caret movement and deletion across those sections use the same source boundaries as a single list.

- Hide bold, italic, strikethrough, inline-code, and hidden heading markers on ordinary lines with zero horizontal layout width while retaining their source text nodes so surrounding text sits flush with no gaps, and compute caret placement, click positions, and Undo from the visible characters.
- Interpret `**bold *nested italic* end**`, `*italic **nested bold** end*`, `***both***`, and emphasis inside quotation marks. Keep intraword underscores, escaped asterisks, unmatched markers, and markers with adjacent inner whitespace literal. Emphasis markers inside inline or fenced code remain text.
- Consecutive `>` lines form one quote area with a left border; a bare `>` separates internal paragraphs and `> >` creates a nested quote. Render emphasis, lists, tables, and code within the quote; use Markdown paragraph boundaries for lazy continuation lines and the end of the area. Promote a multi-line paragraph to a rich block for emphasis only when an emphasis span actually crosses a line break; single-line emphasis inside a multi-line paragraph stays on ordinary lines. Edit quotes and multiline emphasis directly in render mode, preserving existing source newlines. Empty trailing quote lines and empty items in rich lists retain their own caret positions.
- Render paragraphs containing HTML, images, links, or character references, and horizontal rules, as safe rich previews. Example: `<p align="center"><strong>Title</strong><br><sub>Description</sub></p>`.
- Show each ordinary source newline as a visible line break in rich Markdown paragraphs, including paragraphs with email links or multiline emphasis. Editing on either side of a break uses the corresponding source position.
- Preserve the displayed width and caret position of every space at the end of a rich Markdown paragraph, before a line break, and within consecutive spaces—including links, blockquotes, multiline emphasis, and inline HTML. For example, typing consecutive spaces after `user@example.com` or before a line break in `> First line` advances the caret on that line without snapping backward or jumping to the next line, so typing can continue after the spaces.
- Navigate and delete a horizontal rule as one displayed element mapped to the complete source marker, and allow Undo. Enter at its end creates a new line below it.
- Click, Shift-click, drag, and double-click rich text to place the caret or select text, then type, paste, and undo without leaving render mode. Connect display boundaries to source ranges consumed by the parser; repeated words, tags, character references, and CRLF must not shift editing positions. Keep IME composition on the existing input path. Show only blocks with unverifiable boundaries as editable source.
- Deleting, cutting, or replacing a partial selection across formatting boundaries changes the selected displayed characters while preserving hidden wrapping syntax. Deleting `bcde` from `<b>abc</b><i>def</i>` produces `<b>a</b><i>f</i>`. Selecting an entire block or document removes its tags as well. Do not protect ordinary source line breaks as formatting tags.
- Show wrapping HTML tags literally and allow direct editing when they contain no text, including no whitespace. Display `<b></b>` as written; apply formatting to `<b>text</b>` and `<b> </b>`. Also reveal outer tags containing only nested empty tags and tags whose pair is not yet complete. Elements with displayed content, such as images and line breaks, do not count as empty.
- Show the entire syntax of a Markdown link with an empty label, such as `[](https://example.com)`, so users can type inside `[]`. Apply link formatting once a label exists.
- Display email addresses in prose or lists, such as `first_last@example.com` and `first-last@example.com`, as mail links even on a line of their own. Keep the source spelling and per-character editing positions of the address, and render surrounding emphasis. Addresses in code remain text.
- Display web addresses as automatic links even when they appear alone without other formatting. Preserve the source spelling of `%20`, internationalized domains, and angle-bracket autolinks so clicks, Home/End, insertion, and deletion use the source position of the displayed character. Keep destination URL normalization and safety checks.
- Preserve the parent list's nesting and numbering for child items containing email addresses or links. Do not mistake a four-space-indented item for a code block; editing and Undo must preserve the surrounding list structure.
- In table cells inside quotes or lists, display `x\|y` as `x|y`, including code cells. Deleting the pipe removes the entire source `\|`; insertion, deletion, and Undo preserve the table and quote formatting.
- During a Korean composition replacing text across formatting boundaries, do not force changes to the input value or selection. Restore wrapping syntax at composition confirmation and record it in the same Undo action as the composition. Apply a manual edit's source and selection together before the next key input.
- Arrow keys and Home/End follow displayed text. Backspace/Delete remove one displayed character, including its entire character reference, without deleting individual hidden tag characters. Enter inserts `<br>` in HTML prose, a hard break with the current quote prefix in Markdown prose, and a source newline inside code. Use the existing Undo history for each edit.
- Edit link labels and disclosure summaries with a normal click; use Ctrl-click (or Command-click) to open links or toggle disclosures. Keep disclosures open while editing their contents. The `‹/›` button switches to source mode and selects the block for editing syntax such as tags and destinations. Table preview links and disclosures retain their existing behavior.
- Apply the actual height of `<details><summary>More</summary>…</details>` disclosure changes, image loading, and width changes to following paragraphs and scroll extent. Disclosure state and source-mode switching change neither source text nor Undo history.
- Keep tags inside code literal. Never execute document scripts, events, or arbitrary styles. Tables inside rich HTML or blockquotes remain part of their preview; other Markdown tables retain the existing cell editor.

## Rendered line checkboxes

- In plain-text and Markdown documents, start rendering an unchecked or checked checkbox when the first content after optional leading indentation is `[]` or `[V]` and the marker is immediately followed by a literal Space (U+0020). Consecutive checkbox lines retain ordinary-line checkbox rendering when single-line emphasis such as bold, italic, or strikethrough is applied, and line-start `[] ` and `[V] ` checkboxes inside rich blocks (such as underline `<u>`, links, or multiline emphasis) also keep checkbox rendering and click toggling. Do not reinterpret the same strings inside a fenced code block.
- Treat bare `[]` and `[V]`, attached forms such as `[]body` and `[V]body`, and markers followed by a tab instead of a Space as ordinary source text. Only uppercase `V` is a checked marker; unsupported markers such as `[v]`, `[x]`, and `[ ]` also remain ordinary source text.
- Keep the marker's real source text node, but draw the checkbox inside a fixed visual width. Although `[]` and `[V]` have different source lengths, their final checkbox width, following body start, and gap must be identical, and wrapping and caret geometry use that final visual layout.
- Clicking a checkbox in render mode changes only that marker between `[]` and `[V]` and preserves the rest of the line exactly, including the required following Space. Do not intercept clicks or default text editing in source mode.
- Backspace immediately after the marker or its required Space, or Delete immediately before the marker, removes the entire marker while preserving the following Space. Deletion is one Undo action.
- Because the marker changes between two and three characters, move carets and selection endpoints after the marker by the length delta and clamp positions inside the marker to the new range.
- With a collapsed selection and the caret after the marker and required Space, plain `Enter` splits the current line at the caret and starts the next line with the same leading indentation and a new unchecked marker `[] `. Even when the current item is checked as `[V]`, the new item starts as `[] `.
- At the end of an empty item containing only leading indentation and `[] ` or `[V] `, plain `Enter` ends the checkbox list by removing the current marker and required Space instead of creating another item. Preserve the existing leading indentation. `Shift+Enter` remains an ordinary newline that does not create another checkbox.
- Automatic continuation and empty-item exit preserve the document's CRLF or LF newline style. Each check, uncheck, automatic continuation, or empty-item exit is one Undo transaction, and Undo and Redo restore both source text and selection.

## Indentation and outdentation

Treat Tab as a command that makes the current line structurally deeper, not as a character that inserts spaces at the caret.

- With no selection, indent the entire line containing the caret.
- With a selection, indent every line touched by the selection in one operation.
- One indentation level is currently four spaces.
- A completely blank source line with zero length is indented like any other line. Tab adds one indentation level and leaves the caret after it so the next text input starts at the indented position.
- Shift+Tab removes one leading tab or up to four leading spaces.
- Shift+Tab on a line with no leading whitespace changes neither source text nor Undo history.
- Move body-relative caret and selection positions by the prefix-length delta so they still point to the same place in the body.
- When Backspace is pressed inside leading indentation, remove whitespace back to the previous four-column boundary instead of deleting one space at a time. Remove one tab character at a time.
- Tab always applies to the entire line even when the caret is in the body and never inserts spaces in the middle of the body. Outside leading indentation, Backspace keeps its default deletion behavior.
- On a checkbox line, Tab and Shift+Tab add or remove only leading indentation while preserving the `[]` or `[V]` marker and its current checked state.
- Even when one Tab or Shift+Tab changes multiple lines and list markers, it remains one Undo action.

## List markers

### Recognition

- A deeper item can use a different marker family. An explicit leading marker takes precedence over a continuation. After `1. 상위`, press `Shift+Enter` and type `- 하위`. The next `Enter` continues with `- `, and another on the empty item returns to `2. `.
- Typing a marker of the other family and a space in the empty body of a nested item replaces the existing marker. For example, a space after `    A. -` produces `    - `. Leave existing body text and pasted text unchanged.
- In this section, a blank line that breaks a list has zero source characters. Lines containing only the body indentation from `Shift+Enter` still belong to the item, even when repeated. After a nested list, returning to the parent body indentation resumes the parent's continuation for both display and editing.

A list marker starts after the line's leading whitespace and must be followed by at least one space or tab.

The current recognized forms are:

- Decimal: `1. `, `1) `, `(1) `
- Single Latin letter: `A. `, `a) `, `(a) `
- Valid Roman numeral: `I. `, `II. `, `iv. `
- Unordered marker: `- `, `* `, `+ `, `• `

`-`, `*`, and `+` are widely used lightweight-markup markers, while `•` is common in ordinary documents. Only the first space or tab immediately after the marker is structural spacing and is preserved when continuing the list. Further spaces are editable body text and are not copied into the next item's structural spacing. For example, the item after `-   body` starts with `- `. Identical text in the middle of a line is not treated as a list marker.

### Rendered body cell and boundary editing

- In render mode, a recognized list line is laid out as a two-column grid with a marker cell and a body cell. The body cell is a real layout region with its own wrapping width, not text positioned by drawing spaces after the marker.
- Display every ordered and unordered list line with an additional left inset measured as four spaces in the active render font. Add this inset once to existing leading indentation and apply the same inset to soft-wrapped rows and `Shift+Enter` continuation lines. Do not add it to the source or continuation-line structural whitespace, and do not include it in mode conversion, copied or saved text, or Undo history.
- The visual inset contains no characters that a caret can visit or a selection can include. Clicking it maps to the body start of that visual row. On marker and continuation lines, draw only the outer indentation guides inherited from the preceding ordinary line; list nesting alone never creates guides. Deeper list items add no guides, while shallower items end the levels they leave. An unindented blank line or fenced code block ends inheritance, and the next ordinary line establishes its own indentation context. Inherited guides use the same document-left origin as ordinary lines. Draw all guides using the configured theme color at 50% opacity. Do not create a guide for the inset itself. Both off-screen height estimates and the actual body cell subtract this inset from the available wrapping width, while caret and selection placement follow the final rendered text geometry.
- If the browser reports a collapsed range at a soft-wrap boundary as the end of the preceding row, use the next glyph's left edge for caret and click geometry when that glyph actually starts the next visual row. Clicking the inset must not skip the first character.
- First-line body text, soft-wrapped display rows, and `Shift+Enter` continuation lines all use the same left edge of the body cell. Leading whitespace on a continuation line remains only as source-compatible structure and is neither editable body whitespace nor an indentation level in render mode, so it does not produce an indentation guide. Only outer guides inherited from the preceding ordinary line remain visible.
- Clicking the marker cell or the structural area of a continuation line clamps a collapsed caret to the body start. A collapsed caret cannot remain in that structural area, and unmodified `ArrowLeft` at the body start of a list item or continuation line moves to the previous line's last reachable position without traversing markers or structural spaces. If there is no previous line, keep the caret at the body start.
- Pressing `Backspace` at the body start of a marker line removes the marker's last visible character together with its following structural gap. Therefore `1. body` removes the period first and becomes `1body`, ending list treatment, while `• body` becomes `body` in one action.
- Pressing `Backspace` at a continuation body start removes the preceding newline and continuation structure together, joining the body to the previous line.
- Removing a marker-tail character and joining a continuation line are each one Undo action.

### Indentation depth and marker style

When a list line is indented or outdented, choose its marker style again from the target depth and marker family. Ordered markers use the following styles.

| Depth | Style | Example |
| ---: | --- | --- |
| 0 | Uppercase Roman numeral with a period | `I. Title1` |
| 1 | Uppercase Latin letter with a period | `A. Title2` |
| 2 | Decimal number with a period | `1. Title3` |
| 3 | Lowercase Roman numeral with a period | `i. Title4` |
| 4 | Lowercase Latin letter with a period | `a. Title5` |
| 5 | Decimal number with a right parenthesis | `1) Title6` |
| 6 | Lowercase Latin letter with a right parenthesis | `a) Title7` |
| 7 | Decimal number in parentheses | `(1) Title8` |
| 8 | Lowercase Latin letter in parentheses | `(a) Title9` |

From depth 9 onward, repeat decimal and lowercase Latin markers as a pair while cycling delimiters in this order:

1. Period: `1. `, `a. `
2. Right parenthesis: `1) `, `a) `
3. Parentheses: `(1) `, `(a) `
4. Return to the period

Default unordered markers cycle by depth through `- `, `* `, `+ `, and `• `. Return to `- ` at depth 4.

When tabs and spaces are mixed, use the next tab stop at the configured tab width for display, item ownership, and numbering. For unordered markers, the target depth after the move takes precedence over the marker's previous symbol.

When ordered list lines are indented or outdented with `Tab` or `Shift+Tab`, keep connected numbering synchronized with the moved lines:

- If a connected preceding ordered sibling already exists at the target indentation depth, adopt its delimiter and numbering kind and continue with the next label. If no preceding sibling exists there but a connected following ordered sibling does, adopt that list's style starting from its initial label. Fall back to the depth-based style table above only when no connected ordered sibling exists at the target depth.
- Also renumber connected following ordered items at both the vacated depth and the target depth. Continue from a preceding sibling when one exists; fill from the first vacated label when the leading item moved deeper; and restart from the child style's initial label when a moved item became a shallower parent above remaining child items. Do not overwrite a separate sub-sequence at the vacated depth that already explicitly restarted at its initial label (such as `1.`).
- When multiple lines are selected and indented or outdented together, update every moved item and all connected following items as a single Undo action that restores source text, caret, and selection together. Lines inside fenced code blocks are indented as ordinary text without rewriting list markers.

Example (`Tab` on `2. bbbbb`, then `Shift+Tab`):

```text
1. aaaaa
2. bbbbb
3. ccccc
4. ddddd
```

Result after `Tab`:

```text
1. aaaaa
    A. bbbbb
2. ccccc
3. ddddd
```

Pressing `Shift+Tab` on the same line restores `1. aaaaa`, `2. bbbbb`, `3. ccccc`, `4. ddddd`.

### Create the next item with Enter

- Apply automatic continuation only when the selection is collapsed and the caret is after the complete list marker.
- When the body after a marker is empty or contains only spaces and tabs, plain `Enter` anywhere in the body moves up one level on the same line. A nested item moves to the nearest parent item's indentation, or loses one indentation level when no parent is found. A top-level item becomes an empty ordinary line by removing its marker and following whitespace.
- At the end of `1. 하위` indented under `- 상위`, press `Enter` to create `2. `. Press it again on the empty item to change that same line to `- `, then once more to make it an ordinary line. Keep the caret on this line even when more items follow.
- When a parent marker exists, use its indentation, style, and following whitespace on the same line, with the caret after the marker. Use the next number for an ordered parent marker or the parent's symbol for an unordered marker, regardless of the child item's marker type. Skip deeper items and continuation lines. Stop at a blank line, an ordinary paragraph at the same or shallower depth, or a shallower item.
- Repeated plain `Enter` on the empty item removes one level at a time on the same line. If no parent marker or safe next label exists, keep only the reduced indentation. Removing a top-level marker renumbers consecutive following items at that depth; restoring an earlier parent depth renumbers following items at the parent depth while restarting remaining consecutive child items under the new parent from their style's initial label. `Shift+Enter` still creates a marker-free continuation line.
- Preserve the current indentation, delimiter, and first structural space or tab following the marker.
- Increment decimal numbers, Latin letters, and Roman numerals to their next value.
- In render mode, when an ordered list marker is newly completed or an existing marker's label, delimiter, or indentation is edited, automatically renumber the first contiguous connected following sequence of the same depth, delimiter, and numbering kind starting from the next label after the edited marker. For example, breaking a list and typing `1. ` directly above `3. ccccc` and `4. ddddd` immediately updates them to `2. ccccc` and `3. ddddd`. Do not rewrite source text for body-only edits, pasted text, lines inside fenced code blocks, active IME composition, multi-caret editing, or raw mode.
- Deleting or cutting one or more selected ordered item lines or an entire marker, or removing a marker with Backspace at the body start, renumbers consecutive following items at the same depth and with the same delimiter to fill the gap. Deleting a separating blank line or ordinary paragraph that joins two ordered lists also renumbers the lower list to continue from the upper list. Undo restores the deletion and renumbering together.
- For an unordered list, reuse the current symbol for the next item at the same depth.
- A single-letter marker can be ambiguous between a Roman numeral and a Latin letter. First skip deeper child items and continuation lines to inspect the preceding connected sibling with the same indentation and delimiter; when there is no preceding clue, treat `I` and `i` as the start of a Roman sequence and other single letters as alphabetic.
- If the next marker cannot be calculated safely, do not guess or rewrite source text; fall back to the default Enter behavior.
- If body text exists after the caret, split the line and move that text after the new marker. At the end of the displayed body, `Enter` and `Shift+Enter` keep hidden closing markup for emphasis, links, and inline code on the original line.
- When continuous following ordered items use the same indentation depth and delimiter, increment each of their markers by one. Continue looking for the next item at the same depth across deeper child items and `Shift+Enter` continuation lines without changing those intervening lines.
- End the automatic-sequence range at a completely empty line, a code block, an ordinary paragraph at the same or shallower depth, a different delimiter or unordered symbol at the same depth, or an already broken sequence. Do not rewrite source text beyond that boundary.
- Preserve the document's newline style: use Windows CRLF in a CRLF document and Unix LF in an LF document.

Example:

```text
1. before|after
2. second
3. third
```

Result after Enter:

```text
1. before
2. |after
3. second
4. third
```

The same rule applies to other delimiters.

```text
1) before|after
```

Result after Enter:

```text
1) before
2) |after
```

An unordered list continues with the same symbol.

```text
- before|after
- next
```

Result after Enter:

```text
- before
- |after
- next
```

Ending a list from an empty item with Enter:

```text
1. before
2. |
3. after
```

Result after Enter:

```text
1. before
|
2. after
```

Typing a new `1. ` directly above a split list:

```text
1. aaaaa
2. bbbbb

1.|
3. ccccc
4. ddddd
```

Result after Space:

```text
1. aaaaa
2. bbbbb

1. |
2. ccccc
3. ddddd
```

Restoring an earlier depth from a nested empty item:

```text
1. parent
    A. child
        1. grandchild
        2. |
```

Successive Enter presses change the fourth line to `    B. |`, `2. |`, and `|`. The line count stays unchanged.

Continuing the list, moving trailing body text, and renumbering following items together form one Undo action. Each Enter that removes one indentation level and restores a marker, or removes a top-level marker, is a separate single Undo action.

### Break a line inside the same item with Shift+Enter

- When the selection is collapsed and the caret is after the complete list marker, `Shift+Enter` creates a continuation line in the same item without a new marker.
- Measure where the current item's body begins in the active render font and align the continuation line's leading whitespace to the nearest space boundary. Also account for the current tab width when leading indentation or marker spacing contains tabs.
- Move body text after the caret to the new continuation line without changing the numbers of following items.
- When plain `Enter` is pressed on a marker-free continuation line, search backward for an owning marker whose measured body start matches the current indentation, without crossing a blank line or a shallower ordinary paragraph.
- When an owner is found, create its next item and renumber continuous following items under the same automatic-sequence boundary rules. Otherwise, fall back to general indentation preservation.
- Pressing `Shift+Enter` again on a continuation line creates another marker-free continuation line with the same indentation.
- Preserve the current CRLF or LF newline style.

Example:

```text
1. before|after
2. next
```

Result after Shift+Enter:

```text
1. before
    |after
2. next
```

After entering body text on the continuation line, press Enter in this state:

```text
1. before
    continuation|
2. next
```

Result after Enter:

```text
1. before
    continuation
2. |
3. next
```

Creating a `Shift+Enter` continuation line and later pressing plain `Enter` on that line to create the next marker and renumber following items are each one Undo action.

## Enter and empty indented lines

Indented lines that are not list items should also retain their context when a new line is created.

- When the preserve-indentation-on-Enter setting is enabled, copy the current line's leading spaces and tabs to the new line.
- With that setting enabled and a collapsed caret at the end of an ordinary line containing only spaces or tabs, plain `Enter` removes one leading tab or up to four spaces on the same line instead of inserting a newline. Repeated Enter removes one level per press; `Shift+Enter` creates a new line with the indentation preserved.
- With an active selection, replace the selection with the newline and indentation in one operation.
- Pressing Backspace at the end of an otherwise empty, automatically indented line joins it to the previous line and moves the caret to the end of that line.
- Joining an empty indented line takes precedence over deleting one indentation level.
- A list `Shift+Enter` continuation takes precedence over automatic list continuation.
- Removing one level and restoring a marker, or exiting a top-level list, with plain `Enter` on an empty item takes precedence over automatic list continuation.
- Plain `Enter` on a list continuation line is first evaluated as creating the owning marker's next item.
- Direct list continuation, continuation-line item creation, and following-item renumbering take precedence over general indentation preservation.
- Each assisted Enter operation and empty-line join is its own single Undo action.

## Enter between JSON and JSONC delimiters

An empty JSON or JSONC object or array should expand into a structure ready for immediate content entry.

- In render-enabled and render-editable JSON or JSONC, when a collapsed caret is directly between structural braces `{|}` or brackets `[|]`, plain `Enter` expands the pair into three lines. Here `|` represents the caret.
- Keep the source before the opening delimiter on the current line. Put the caret on the second line after the current line's leading indentation plus one four-space indentation level. Move the closing delimiter and all source after the caret to the third line after the current line's original leading indentation.
- Preserve the document's CRLF or LF newline style. The one-level JSON interior indentation is a default behavior even when the general preserve-indentation-on-Enter setting is disabled.
- Do not apply this behavior to delimiters inside JSON strings or JSONC comments, or to mismatched or non-adjacent delimiters. JSON Lines, which must keep one JSON value per line, and source mode use default `textarea` newline behavior.
- Record delimiter expansion and final caret placement as one Undo action.

Example:

```json
{|}
```

Result after Enter:

```json
{
    |
}
```

## Context-aware substitutions

A string substitution should run only when the user enters a delimiter that confirms the intent to convert.

The current arrow substitutions apply after the user types a standalone trigger at the start of the document or after whitespace, then presses Space.

| Input | Result |
| --- | --- |
| `-> ` | `→ ` |
| `--> ` | `→ ` |
| `<- ` | `← ` |
| `<-- ` | `← ` |
| `<-> ` | `↔ ` |
| `<--> ` | `↔ ` |
| `==> ` | `⇒ ` |
| `<== ` | `⇐ ` |
| `<=> ` | `⇔ ` |
| `<==> ` | `⇔ ` |

- Do not convert a trigger in the middle of a word or attached to another character.
- Preserve one space after the substitution to represent the Space key the user pressed.
- Do not substitute when there is an active selection or an IME composition is in progress.
- Record the string replacement and trailing space together as one Undo action.

## Text duplication

`Ctrl+D` is the same duplication command in source mode and render mode while the editor has focus.

- With no selection, duplicate the entire source line containing the caret immediately below it. Move the caret to the same column on the duplicated line.
- When the current line already has a line ending, preserve that line's LF or CRLF. For the final line, insert the document's preferred line ending between the original and duplicate.
- With a single-line selection, insert only the selected string immediately after the selection and select the newly inserted copy. For example, duplicating the selected `BC` in `ABCD` produces `ABCBCD`.
- With a multi-line selection, do not expand to whole lines. Insert the exact selected source range, including any selected line endings, immediately after the selection and make the new copy the resulting selection.
- Do not intercept the shortcut during IME composition or while focus is outside the editor, such as in a settings input.
- Record the complete line or selection duplication as one independent Undo action. Undo and Redo restore the caret or selection from before and after the edit.

## Formatting and comment shortcuts

While the editor has focus, explicit formatting and comment shortcuts work in both source mode and render mode using the syntax appropriate for the active document format. Do not intercept them during IME composition, multi-caret editing, while focus is outside the editor (such as search or settings inputs), or when `Alt` (including `AltGr`) is held.

| Shortcut | Action | Supported formats and syntax |
| --- | --- | --- |
| `Ctrl+B` | Toggle bold | Markdown `**…**`; XML, SRT, WebVTT `<b>…</b>` |
| `Ctrl+I` | Toggle italic | Markdown `*…*`; XML, SRT, WebVTT `<i>…</i>` |
| `Ctrl+U` | Toggle underline | Markdown, XML, SRT, WebVTT `<u>…</u>` |
| `Ctrl+Shift+X` | Toggle strikethrough | Markdown `~~…~~`; XML, SRT `<s>…</s>` |
| `Ctrl+E`, ``Ctrl+` `` | Toggle inline code | Markdown and plain text `` `…` ``; XML `<code>…</code>` |
| `Ctrl+K` | Insert link | Markdown `[label](url)` |
| `Ctrl+1`–`Ctrl+6`, `Ctrl+0` | Toggle heading levels 1–6 / clear heading | Markdown `# `–`###### ` |
| `Ctrl+Shift+Q`, `Ctrl+Shift+.` | Toggle blockquote | Markdown `> ` |
| `Ctrl+Shift+7` | Toggle ordered list | Markdown and plain text `1. ` |
| `Ctrl+Shift+8` | Toggle unordered list | Markdown and plain text `- ` |
| `Ctrl+Shift+9` | Toggle checkbox list | Markdown and plain text `[] ` |
| `Ctrl+/` | Toggle line or block comment | Any format with comment syntax (`// `, `# `, `; `, `<!-- … -->`) |

- In Markdown, `Ctrl+B` and `Ctrl+I` distinguish `*`, `**`, `***` (and `_`, `__`, `___`) counts so bold and italic toggle independently. For example, starting from `hello`: `Ctrl+B` → `**hello**`, `Ctrl+I` → `***hello***`, `Ctrl+B` → `*hello*`, and `Ctrl+I` → `hello`. Nested combinations such as `~~**hello**~~` or `**<u>hello</u>**` also locate and unwrap the targeted outer marker cleanly.
- Keep leading and trailing horizontal whitespace outside inline emphasis delimiters. When a selection crosses blank lines, apply formatting per non-empty paragraph. With a collapsed caret, unwrap an enclosing span of the same format when inside one, wrap the current word when on a word, or insert empty markers with the caret centered when at an empty position or after whitespace.
- Use a longer backtick fence when inline code already contains backticks. `Ctrl+K` produces `[](url)` with the caret inside `[]` when the selected text is already a web or mail URL, and `[label](url)` with `url` selected for ordinary text so the user can immediately type or paste a URL. In render mode, keep the link syntax visible while editing `url`, then render the formatted link once the user presses `Enter` or `Escape` or moves outside the URL range.
- List shortcuts (`Ctrl+Shift+7`/`8`/`9`) convert cleanly between list and checkbox prefixes and synchronize connected ordered-list numbering above and below.
- Do not modify lines inside fenced code blocks, cue index/timestamp/header lines in SRT or WebVTT, or unsupported formats (such as bold or comments in strict JSON, or bold/headings in plain text). Markdown table cells also support inline formatting shortcuts (`Ctrl+B`/`I`/`U`/`Shift+X`/`E`/`K`).
- Each formatting or comment shortcut is recorded as one independent Undo unit, preserving selection direction and LF/CRLF line endings. No-op invocations create no Undo record.

## Undo and Redo

An application with custom editing features should use one history system as the source of truth instead of mixing browser Undo history with application state.

`text-pad` uses a separate in-memory history for each tab.

- Each tab retains at most 500 transactions and an estimated 16 MiB of changed strings. If trimming old records makes the saved position unrecoverable, or one edit exceeds the byte budget, keep the current source text but leave the document marked as modified.

- Each record stores the source range that actually changed, the before and after strings, and the before and after selections.
- Consecutive character insertion, Backspace, and Delete operations merge when they continue at the same location within one second.
- Keep one IME composition session, including Korean input, in a single Undo step through confirmation regardless of intermediate selection/replacement or pauses, and separate it from surrounding ordinary input.
- Paste, cut, menu deletion, newline insertion, line or selection duplication, automatic pairing, backtick code-block expansion and fence disabling, Markdown heading application and level replacement, indentation, and list-marker conversion are each independent actions with a clear semantic boundary.
- Caret movement, selection changes, focus changes, mode switching, and setting changes do not alter source text and therefore create no history record.
- Starting a new application-defined edit closes any active ordinary-input group.
- Starting a new edit after Undo discards the Redo history after the current position.
- Represent the saved state by the current history position, not by a separate Boolean. A document is dirty whenever its current position differs from its saved position.
- Route browser `historyUndo` and `historyRedo` input events to the application's Undo and Redo operations.

## Keep rendered output aligned with input positions

An editor that overlays a rendered backdrop and a real input element must manage both layers as one coordinate system.

- Keep font family, font size, line height, tab size, padding, wrapping width, and scroll position identical across both layers.
- Do not estimate horizontal indent-guide positions with character units such as CSS `ch`, which can differ from the width of actual spaces. Measure the actual width of each indentation block in the current render font so every guide remains on its corresponding leading whitespace even with a proportional font.
- Use the same word-breaking rules for soft wrapping, and never add display wraps to source text.
- While resize-driven wrapping calculations are unstable, prefer the real input text over an outdated rendered backdrop.
- Preserve syntax highlighting during selection, and draw the selection background from the rendered layer's actual glyph boundaries so its position cannot drift from the text. A selection that mixes proportional and monospace text follows the width of each rendered font. Draw a one-space highlight at the rendered end of each selected source line break, including on blank lines. When the selection ends at the start of the next row, leave that row clear.
- Take custom-caret and click positions from the actual DOM ranges of the rendered text nodes after the browser completes layout, rather than recalculating them from character counts or average glyph widths. Use the range's horizontal position, vertical position, and height directly without snapping them back to an estimated line grid or replacing the height. For list bodies, exclude layout-only whitespace between the marker and body cells from coordinate mapping and use only the text ranges inside the body cell. Prefer the browser's native point-to-caret mapping and use a binary search over nearby DOM ranges only as a fallback. Never allocate or scan every character boundary in a long line. Skip empty rendered nodes at a line end and use the right edge of the last real glyph so the caret remains visible at the end of a source line and at the end of the document.
- Measure each visible source line after its final soft wrapping and use that height to position the next source line and its line number. Width estimates are only an initial virtualization fallback for offscreen lines and are replaced with measured heights when those lines enter the viewport.
- In render mode, do not derive the vertical scroll range from the native input's ordinary wrapping height or from separate allowances for individual render conditions. Use one scroll surface whose height is the sum of the final rendered line heights after code-block padding, heading sizing, list layout, and all other presentation rules, plus the editor's top and bottom padding, so the last rendered line remains reachable. Route ordinary vertical wheel input over the input layer to that final render scroll surface as well.
- When the user moves the viewport directly with a wheel, scrollbar drag, or touchpad, update only the caret geometry and visibility for the new scroll position; do not scroll back to reveal an offscreen caret. Reveal the caret only after an input that actually changes its position, such as keyboard navigation, a click, or an edit.
- Render inline code and fenced backtick code blocks with a monospace font by default while keeping the body text's font size and line height. Hide inline-code delimiters only when the backticks contain at least one non-whitespace character; show the backticks for an empty or whitespace-only inline-code span so its empty state remains visible. Hide the complete opening and closing fence lines of multi-line code blocks in render mode, while preserving their layout space for source-position mapping and preventing a collapsed caret from remaining inside hidden syntax. Use only about 12px of each hidden fence line for the block's top and bottom fill padding, inset the fill about 12px from both horizontal editor edges, and keep about 12px of inner padding between the fill edges and code text. Draw a multi-line code block as one continuous filled background from its opening fence through its closing fence without a separate outline, and keep code text and rendered selection highlights above the fill. Treat the default code text color as the lowest-priority fallback so syntax colors for brackets, list markers, strings, numbers, and similar tokens remain visible, and use a less saturated default code text color in the dark theme. Allow the code background and default code text colors to be changed independently for the light and dark themes. Even when proportional and monospace text share a line, calculate click mapping and caret placement from the actual rendered DOM ranges.
- Convert positions in both directions between Windows CRLF source text and the browser `textarea` selection offsets normalized to LF. Build line-start and CRLF-position indexes once per source revision and use binary search for conversions instead of rescanning from the document start on every input event.
- Use the same source-to-display position conversion for editing, Undo, Redo, and tab restoration.

## Input-handling priority

Several features can respond to the same key, so evaluate the most specific context first.

The current render-mode priority is:

The common `Ctrl+D` editing shortcut is handled first as an independent duplication command in both source and render modes. The priority below applies to render-mode editing-assistance input without Ctrl, Alt, or Meta.

Each editing-assistance command registers a unique identifier and a non-duplicated integer priority. `EditorCommandPipeline` sorts commands by that value regardless of their position in the registration array and stops after the first applicable command. A new command must state its intended position between existing commands through its priority; duplicate identifiers or priorities fail during application initialization.

1. Block deletion selections that include only part of a fenced-code delimiter
2. Disable fenced-block syntax on Backspace from the immediately following line
3. Block single-character deletion across a newline adjacent to a fenced-code delimiter
4. Delete an empty automatic pair with Backspace
5. Move, delete, or insert Enter at rich-formatting display boundaries
6. Move to the previous line end with ArrowLeft from the body start of a list item or continuation line
7. Create a marker-free list continuation line with Shift+Enter
8. Continue a checkbox item or end an empty checkbox item with Enter
9. Remove one level and restore a marker, or exit a top-level list, with Enter on an empty item
10. Continue a list marker and renumber following items on Enter
11. Create the next item and renumber following items from a list continuation line on Enter
12. Expand a structural JSON or JSONC delimiter pair with Enter
13. Preserve indentation on Enter for a general line, or remove one level from an empty line
14. Remove the marker-tail character with Backspace at a list body start
15. Join a list continuation line with Backspace at its body start
16. Join an otherwise empty automatically indented line on Backspace
17. Indent or outdent lines with Tab or Shift+Tab
18. Delete leading indentation with Backspace
19. Replace an empty nested item's marker or apply or change a Markdown heading when confirmed by Space
20. Apply a context-aware substitution confirmed by Space
21. Insert an automatic pair, wrap an active selection with an automatic pair, skip over a matching closing character, or expand the third backtick into a code block
22. Fall back to default `textarea` input when none of the conditions match

Do not chain one editing-assistance helper from inside another. The top-level input path selects exactly one feature by priority, and that feature records the final source text and selection only once.

## Procedure for designing a new editing feature

1. Define one user action and its expected result separately for source text, caret, and selection.
2. Define behavior for no selection, a single-line selection, and a multi-line selection.
3. Decide first whether the feature is render-mode-only or also belongs in source mode.
4. Define conditions that prevent interference with IME composition and operating-system shortcuts.
5. Verify that source position calculations have the same meaning in LF and CRLF documents.
6. Define the complete Undo and Redo boundary for the feature.
7. Fall back safely to default input or no operation when the result would not change.
8. Place the feature in the top-level input priority without conflicting with existing behavior.
9. Validate the result and caret using real key input.

## Validation checklist

When editing assistance is added or changed, verify at least the following:

- Does behavior remain natural when the caret is at the line start, inside a prefix, in the middle of the body, and at the line end?
- When a selection spans one or multiple lines, are both source text and the resulting selection correct?
- Is text after the caret preserved without deletion or reordering?
- Does the edit retain the same meaning in LF and CRLF source text?
- Does Korean or other IME composition remain intact without an automatic feature intervening?
- Is the default input behavior of source mode unchanged?
- Does one feature action revert with one Undo and restore the same resulting selection with Redo?
- Does a no-op avoid creating an unnecessary history record or dirty state?
- After soft wrapping, do the rendered layer, real input, caret, and selection still refer to the same position?
- Are intercepted key behaviors validated with real key events, such as browser automation `press()`, rather than only by assigning input values directly?

## text-pad implementation locations

- `src/routes/+page.svelte`: top-level render-mode input, caret and selection conversion, and edit-result recording.
- `src/lib/editor-command-pipeline.ts`: shared execution path that validates unique command identifiers and priorities and stops at the first applicable command.
- `src/lib/arrow-substitution.ts`: arrow-trigger recognition, source replacement, and final-caret calculation confirmed by Space.
- `src/lib/markdown-heading-edit.ts`: calculation of Markdown heading-marker application and existing-level replacement confirmed by Space.
- `src/lib/text-formatting.ts`: format-aware formatting and comment shortcut matching and inline/block toggle edits.
- `src/lib/list-markers.ts`: list-marker recognition, sequence advancement, and depth-based style selection.
- `src/lib/line-oriented-formats.ts` and `src/lib/markdown-settings.ts`: Markdown heading recognition and shared per-level display settings.
- `src/lib/editor-undo.ts`: per-tab Undo and Redo history.
- `docs/features/render-mode.md`: rendered presentation and file-format-specific contracts.
- `docs/features/editor-undo.md`: internal Undo contract.

Whenever a natural render-mode editing feature is added, changed, or removed, update this document and `docs/features/natural-text-editing.md` in the same task so both language versions describe the current behavior.
