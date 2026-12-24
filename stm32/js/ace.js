'use strict';
import {useRef, useEffect, useLayoutEffect, html} from  './bundle.js';

// Tab and Enter accept a suggestion. If the word is already complete, Enter starts a new line
ace.require('ace/autocomplete').Autocomplete.prototype.commands.Return = function({completer}) {
  const {popup, completions} = completer;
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

export function Ace({code, name, readonly = true, onchange, highlightLine, isHidden, showGutter = false, moveToOffset, breakpoints, onbreakpoint, getWords}) {
  const ref = useRef();

  // Layout effects run before the next key press. Otherwise, when the user opens
  // another file and types, the text of the old file could go to the new one
  useLayoutEffect(function() {
    ref.onchange = onchange;
    ref.onbreakpoint = onbreakpoint;
    ref.getWords = getWords;
  });

  useLayoutEffect(function() {
    if (ref.ace) {
      ref.ace.setReadOnly(readonly);
      ref.ace.renderer.$cursorLayer.element.style.display = readonly ? "none" : "block";
    }
  }, [readonly]);

  useLayoutEffect(function() {
    if (!ref.current) return;
    if (!ref.ace) {
      ref.ace = ace.edit(ref.current, {
        useSvgGutterIcons: false,
        showInvisibles: false,
        highlightActiveLine: false,
        highlightGutterLine: false,
        theme: 'ace/theme/github_dark',
        enableLiveAutocompletion: [makeCompleter(ref)],
        liveAutocompletionThreshold: 2,
        //enableEmmet: true,
        tabSize: 2,
        printMargin: false,
        showFoldWidgets: false,
        showGutter,
      });
      if (readonly) ref.ace.setReadOnly(readonly);
      ref.ace.renderer.$cursorLayer.element.style.display = readonly ? "none" : "block";
      ref.ace.session.on('change', function(a, b) {
        if (ref.ignorechange == false) {
          const lineNumber = a.start.row;
          ref.onchange && ref.onchange(ref.ace.getValue(), lineNumber, a);
        }
      });
      // Click on the left margin sets or removes a breakpoint, instead of selecting the line
      ref.ace.on('guttermousedown', function(ev) {
        const isLine = ev.domEvent.target.closest?.('.ace_gutter-cell');
        if (!isLine || ev.getButton() !== 0 || !ref.onbreakpoint) return;
        ev.stop();
        ref.onbreakpoint(ev.getDocumentPosition().row + 1);
      });
    }
    if (!window.require) window.require = function() {};
    let lang = '';
    if (name.endsWith('.js')) lang = 'javascript';
    if (name.endsWith('.c')) lang = 'c_cpp';
    if (name.endsWith('.h')) lang = 'c_cpp';
    if (name.endsWith('.ino')) lang = 'c_cpp';
    if (name.endsWith('.css')) lang = 'css';
    if (name.endsWith('.html')) lang = 'html';
    if (name.endsWith('.json')) lang = 'json';
    if (name.endsWith('Makefile')) lang = 'makefile';
    if (name.endsWith('.md')) lang = 'markdown';
    ref.ace.session.setMode(`ace/mode/${lang || 'text'}`);
  }, [name]);

  useEffect(() => {
    if (!ref.current || !ref.ace) return;

    if (ref.ace.session.highlightLineMarker) {
      ref.ace.session.removeMarker(ref.ace.session.highlightLineMarker);
    }

    if (highlightLine && highlightLine > -1) {
      ref.ace.session.highlightLineMarker = ref.ace.session.addMarker(
        new ace.Range(highlightLine, 0, highlightLine, Infinity),
        "ace-highlight-line",
        "fullLine"
      );
      ref.ace.scrollToLine(highlightLine, true, true, () => {});
    }
  }, [highlightLine, name]);

  // Breakpoints are line numbers, they start from 1
  useLayoutEffect(function() {
    ref.ace?.session.setBreakpoints((breakpoints ?? []).map((line) => line - 1));
  }, [name, code, breakpoints]);

  useLayoutEffect(function() {
    ref.ace?.setOption('showGutter', showGutter);
    ref.current?.classList.toggle('has-breakpoints', !!onbreakpoint);
  }, [showGutter, !!onbreakpoint]);

  // Show the text, unless it is what the user has just typed. Setting the session
  // value clears the undo history, so that undo can't bring back another file
  useLayoutEffect(function() {
    if (!ref.ace) return;
    if (ref.name === name && ref.ace.getValue() === code) return;
    ref.name = name;
    ref.ignorechange = true;
    ref.ace.session.setValue(code);
    ref.ace.scrollToRow(0);
    ref.ace.renderer.scrollToX(0);
    ref.ignorechange = false;
  }, [name, code]);

  useEffect(() => {
    if(!isHidden) {
      // force ace to rerender content
      ref.ace?.resize(true);
    }
  }, [isHidden])

  useEffect(() => {
    if(ref.ace && (moveToOffset?.offset ?? null) !== null) {
      const pos = ref.ace.session.getDocument().indexToPosition(moveToOffset.offset, 0);
      ref.ace.gotoLine(pos.row + 1, pos.column, true);

      if(moveToOffset.isHighlight) {
        const highlightMarkerId = ref.ace.session.addMarker(
          new ace.Range(pos.row, 0, pos.row, Infinity),
          "ace-highlight-line-tmp",
          "fullLine",
          true
        );

        setTimeout(() => {
          ref.ace.session.removeMarker(highlightMarkerId);
        }, 1500)
      }
    }
  }, [moveToOffset?.path, moveToOffset?.offset, moveToOffset?.isHighlight, moveToOffset?.timestamp, ref.ace])

  return html`<div class="ace-container" ref=${ref} />`;
};
