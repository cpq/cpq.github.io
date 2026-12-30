import { html, useEffect, useLayoutEffect, useRef } from "./bundle.js";
import { compareLines } from "./diff.js";
import { getMode } from "./util.js";

// Tab and Enter accept a suggestion. If the word is already complete, Enter starts a new line
ace.require("ace/autocomplete").Autocomplete.prototype.commands.Return = ({ completer }) => {
  const { popup, completions } = completer;
  const isComplete = popup.getData(popup.getRow())?.value === completions.filterText;
  return !isComplete && completer.insertMatch();
};

// Suggest what ref.getWords(text) returns, except in comments, strings and numbers
const makeCompleter = (ref) => ({
  identifierRegexps: [/\w/],
  getCompletions(editor, session, pos, prefix, callback) {
    const type = session.getTokenAt(pos.row, pos.column)?.type;
    const isWord = /^[A-Za-z_]\w*$/.test(prefix) && !/comment|string/.test(type);
    if (!isWord || !ref.getWords) return callback(null, []);
    const text = session.getValue();
    const end = session.doc.positionToIndex(pos);
    // The word being typed is not a suggestion
    callback(null, ref.getWords(text.slice(0, end - prefix.length) + text.slice(end)));
  },
});

// Highlight a line, return the marker
const addMarker = (session, row, classes, isInFront) =>
  session.addMarker(new ace.Range(row, 0, row, Infinity), classes, "fullLine", isInFront);

// Show errors and warnings: color their lines, and put the text after the code. All messages of a
// line are in the tooltip of its number. Return a function that removes them
function addMessages(session, messages) {
  session.setAnnotations(messages.map(({ line, type, text }) => ({ row: line - 1, type, text })));
  const first = messages.filter((x, i) => messages.findIndex((y) => y.line === x.line) === i);
  const { id } = session.addDynamicMarker({
    // Called when the visible part of the text changes
    update(html, layer, session, config) {
      const { firstRow, lastRow, lineHeight, characterWidth, padding } = config;
      for (const { line, type, text } of first) {
        if (line - 1 < firstRow || line - 1 > lastRow) continue;
        const { row, column } = session.documentToScreenPosition(line - 1, Infinity);
        // Ace gives no access to the element. Pass the text in a CSS variable, see ace.css
        layer.elt(`ace-message ace-message-${type}`, `
          top: ${layer.$getTop(row, config)}px;
          height: ${lineHeight}px;
          line-height: ${lineHeight}px;
          padding-left: ${padding + (column + 3) * characterWidth}px;
          --text: "${text.replace(/["\\]/g, "\\$&")}"`);
      }
    },
  });
  return () => {
    session.removeMarker(id);
    session.clearAnnotations();
  };
}

// Replace the text of the open file. The same lines stay on the screen, with the cursor in the same place
function replaceText({ session, renderer }, text) {
  const { row, column } = session.selection.getCursor();
  const top = session.getScrollTop();
  const rows = []; // Where lines of the old text are in the new one. For deleted lines, it is the next one
  let next = 0;
  for (const { sign } of compareLines(session.getValue().split("\n"), text.split("\n"))) {
    if (sign !== "+") rows.push(next);
    if (sign !== "-") next++;
  }
  const first = Math.floor(top / renderer.lineHeight); // The first line on the screen
  session.setValue(text);
  session.selection.moveTo(rows[row], column);
  // If the text is not scrolled, do not scroll it
  if (top > 0) session.setScrollTop(top + ((rows[first] ?? first) - first) * renderer.lineHeight);
}

// Text editor. highlightLine: where the firmware is stopped, from 0. moveTo: { offset } to
// show, a new object each time. breakpoints: line numbers, from 1. messages: errors and warnings,
// see messages.js
export function Ace({
  code, name, readonly, onchange, highlightLine, showGutter, moveTo, breakpoints, onbreakpoint, getWords,
  messages,
}) {
  const ref = useRef();

  // Layout effects run before the next key press. Otherwise, when the user opens
  // another file and types, the text of the old file could go to the new one
  useLayoutEffect(() => {
    Object.assign(ref, { onchange, onbreakpoint, getWords });
  });

  useLayoutEffect(() => {
    ref.ace = ace.edit(ref.current, {
      useSvgGutterIcons: false,
      showInvisibles: false,
      highlightActiveLine: false,
      highlightGutterLine: false,
      theme: "ace/theme/vscode_dark",
      enableLiveAutocompletion: [makeCompleter(ref)],
      liveAutocompletionThreshold: 2,
      tabSize: 2,
      printMargin: false,
      showFoldWidgets: false,
    });
    window.require ??= () => {};
    ref.ace.session.on("change", (delta) => {
      if (!ref.isLoading) ref.onchange(ref.ace.getValue(), delta);
    });
    // Click on the left margin sets or removes a breakpoint, instead of selecting the line
    ref.ace.on("guttermousedown", (ev) => {
      const isLine = ev.domEvent.target.closest?.(".ace_gutter-cell");
      if (!isLine || ev.getButton() !== 0 || !ref.onbreakpoint) return;
      ev.stop();
      ref.onbreakpoint(ev.getDocumentPosition().row + 1);
    });
  }, []);

  useLayoutEffect(() => {
    ref.ace.session.setMode(`ace/mode/${getMode(name)}`);
  }, [name]);

  useLayoutEffect(() => {
    ref.ace.setReadOnly(readonly);
    ref.ace.renderer.$cursorLayer.element.style.display = readonly ? "none" : "block";
  }, [readonly]);

  useLayoutEffect(() => {
    ref.ace.setOption("showGutter", showGutter);
    ref.current.classList.toggle("has-breakpoints", !!onbreakpoint);
  }, [showGutter, !!onbreakpoint]);

  useLayoutEffect(() => {
    ref.ace.session.setBreakpoints((breakpoints ?? []).map((line) => line - 1));
  }, [name, code, breakpoints]);

  // Show the text, unless it is what the user has just typed. Setting the session
  // value clears the undo history, so that undo can't bring back another file
  useLayoutEffect(() => {
    const text = ref.ace.getValue();
    if (ref.name === name && text === code) return;
    ref.isLoading = true;
    // The text is empty while a new project is being loaded
    if (ref.name === name && text) {
      replaceText(ref.ace, code);
    } else {
      ref.ace.session.setValue(code);
      ref.ace.scrollToRow(0);
      ref.ace.renderer.scrollToX(0);
    }
    ref.name = name;
    ref.isLoading = false;
  }, [name, code]);

  // Without messages, do not touch the ones that Ace itself shows for JSON and CSS
  useLayoutEffect(() => {
    if (messages.length) return addMessages(ref.ace.session, messages);
  }, [messages]);

  useEffect(() => {
    if (ref.marker) ref.ace.session.removeMarker(ref.marker);
    ref.marker = null;
    if (!(highlightLine > 0)) return;
    ref.marker = addMarker(ref.ace.session, highlightLine, "ace-highlight-line");
    ref.ace.scrollToLine(highlightLine, true, true, () => {});
  }, [highlightLine, name]);

  useEffect(() => {
    if (!moveTo) return;
    const { session } = ref.ace;
    const { row, column } = session.getDocument().indexToPosition(moveTo.offset, 0);
    ref.ace.gotoLine(row + 1, column, true);
    const marker = addMarker(session, row, "ace-highlight-line-tmp", true);
    setTimeout(() => session.removeMarker(marker), 1500);
  }, [moveTo]);

  return html`<div class="ace-container" ref=${ref} />`;
}
