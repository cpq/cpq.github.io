// Colors of the VS Code dark theme
ace.define("ace/theme/vscode_dark", ["require", "exports", "module", "ace/lib/dom"], function (require, exports) {
  exports.isDark = true;
  exports.cssClass = "ace-vscode-dark";
  exports.cssText = `
.ace-vscode-dark { background-color: #1e1e1e; color: #d4d4d4 }
.ace-vscode-dark .ace_gutter { background: #1e1e1e; color: #858585 }
.ace-vscode-dark .ace_cursor { color: #aeafad }
.ace-vscode-dark .ace_marker-layer .ace_selection { background: #264f78 }
.ace-vscode-dark .ace_marker-layer .ace_selected-word { background: rgba(87, 87, 87, 0.45) }
.ace-vscode-dark .ace_marker-layer .ace_bracket { margin: -1px 0 0 -1px; border: 1px solid #888 }
.ace-vscode-dark .ace_marker-layer .ace_active-line { background: #282828 }
.ace-vscode-dark .ace_invisible { color: #404040 }
.ace-vscode-dark .ace_comment { color: #6a9955 }
.ace-vscode-dark .ace_string { color: #ce9178 }
.ace-vscode-dark .ace_constant.ace_numeric { color: #b5cea8 }
.ace-vscode-dark .ace_constant.ace_language.ace_escape { color: #d7ba7d }
.ace-vscode-dark .ace_identifier, .ace-vscode-dark .ace_variable { color: #9cdcfe }
.ace-vscode-dark .ace_support.ace_function { color: #dcdcaa }
.ace-vscode-dark .ace_support.ace_class { color: #4ec9b0 }
.ace-vscode-dark .ace_keyword { color: #c586c0 }
.ace-vscode-dark .ace_storage, .ace-vscode-dark .ace_constant.ace_language, .ace-vscode-dark .ace_support.ace_type { color: #569cd6 }
.ace-vscode-dark .ace_keyword.ace_operator { color: #d4d4d4 }
.ace-vscode-dark .ace_invalid { color: #f44747 }
`;
  require("../lib/dom").importCssString(exports.cssText, exports.cssClass, false);
});
