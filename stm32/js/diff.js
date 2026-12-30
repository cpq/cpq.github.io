// Changes between a snapshot and the current files: finds them, and shows them like GitHub does,
// see .diff in style.css

import { html, useEffect, useMemo, useSignal } from "./bundle.js";
import { formatTime, getSelected } from "./history.js";
import { packProject } from "./project.js";
import { getMode } from "./util.js";

const MAX_CHANGES = 1000; // Files that differ more are shown as fully replaced
const CONTEXT = 3; // Unchanged lines to show around the changed ones

// Find the shortest list of changes that turns lines a into lines b (Myers algorithm).
// Return [{ sign, text }], sign: "-" is only in a, "+" is only in b, " " is in both
export function compareLines(a, b) {
  const max = Math.min(a.length + b.length, MAX_CHANGES);
  const ends = new Int32Array(2 * max + 3); // How far in a we get on every diagonal
  const at = (k) => k + max + 1;
  // Which way to come to diagonal k: a line of b is added, or a line of a is removed
  const isAdded = (v, k, d) => k === -d || (k !== d && v[at(k - 1)] < v[at(k + 1)]);
  const steps = [];
  let isFound = false;
  for (let d = 0; d <= max && !isFound; d++) {
    steps.push(ends.slice());
    for (let k = -d; k <= d && !isFound; k += 2) {
      let x = isAdded(ends, k, d) ? ends[at(k + 1)] : ends[at(k - 1)] + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      ends[at(k)] = x;
      isFound = x >= a.length && x - k >= b.length;
    }
  }
  const row = (sign) => (text) => ({ sign, text });
  if (!isFound) return [...a.map(row("-")), ...b.map(row("+"))];

  // Walk back from the end
  const rows = [];
  let x = a.length, y = b.length;
  for (let d = steps.length - 1; d >= 0; d--) {
    const added = isAdded(steps[d], x - y, d);
    const k = added ? x - y + 1 : x - y - 1; // The diagonal we came from
    const start = d === 0 ? 0 : added ? steps[d][at(k)] : steps[d][at(k)] + 1;
    while (x > start) {
      rows.push(row(" ")(a[--x]));
      y--;
    }
    if (d > 0) rows.push(added ? row("+")(b[--y]) : row("-")(a[--x]));
  }
  return rows.reverse();
}

// The last line has no line break after it. An empty file has no lines
const splitLines = (text = "") => (text === "" ? [] : text.replace(/\n$/, "").split("\n"));

const isWord = (char) => /\w/.test(char ?? "");

// Find what has changed in a line: whole words between the same start and the same end.
// Set mark: [start, end] of both rows, unless the lines have nothing in common
function markChange(x, y) {
  const a = x.text, b = y.text, max = Math.min(a.length, b.length);
  let start = 0, end = 0; // Length of the same start and end
  while (start < max && a[start] === b[start]) start++;
  while (end < max - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  while (start > 0 && isWord(a[start - 1]) && (isWord(a[start]) || isWord(b[start]))) start--;
  while (end > 0 && isWord(a.at(-end)) && (isWord(a.at(-1 - end)) || isWord(b.at(-1 - end)))) end--;
  if (!(a.slice(0, start) + a.slice(a.length - end)).trim()) return;
  x.mark = [start, a.length - end];
  y.mark = [start, b.length - end];
}

// If several lines are replaced with as many new ones, compare them in pairs
function markChanges(rows) {
  for (let i = 0; i < rows.length;) {
    const count = (sign, from) => {
      let n = 0;
      while (rows[from + n]?.sign === sign) n++;
      return n;
    };
    const removed = count("-", i), added = count("+", i + removed);
    if (removed === added) for (let k = 0; k < added; k++) markChange(rows[i + k], rows[i + removed + k]);
    i += removed + added || 1;
  }
}

// Return the header of rows from start to end, like git does: "@@ -10,7 +10,8 @@ int main(void) {".
// lines: the old text, the header has the last line before the change that is not indented
function makeHeader(rows, start, end, lines) {
  const getRange = (key) => {
    const numbers = rows.slice(start, end).flatMap((x) => x[key] ?? []);
    const first = numbers[0] ?? rows.slice(0, start).findLast((x) => x[key])?.[key] ?? 0;
    return `${first}${numbers.length === 1 ? "" : `,${numbers.length}`}`;
  };
  const place = lines.slice(0, Math.max(0, parseInt(getRange("before")) - 1)).findLast((x) => /^[a-z_$]/i.test(x));
  return `@@ -${getRange("before")} +${getRange("after")} @@ ${place?.slice(0, 80) ?? ""}`;
}

// Compare two texts, undefined means that there is no such file. Return { added, removed,
// rows }: number of lines, and [{ sign, text, before, after, mark }], where before and after are
// line numbers, for mark see markChange(). Unchanged lines far from the changes are left out,
// every group of lines starts with { hunk }, its header
function diffTexts(a, b) {
  const lines = splitLines(a);
  const all = compareLines(lines, splitLines(b));
  markChanges(all);
  let before = 0, after = 0;
  for (const x of all) {
    if (x.sign !== "+") x.before = ++before;
    if (x.sign !== "-") x.after = ++after;
  }
  const isShown = new Uint8Array(all.length);
  all.forEach((x, i) => x.sign !== " " && isShown.fill(1, Math.max(0, i - CONTEXT), i + CONTEXT + 1));
  const rows = [];
  all.forEach((x, i) => {
    if (!isShown[i]) return;
    if (!isShown[i - 1]) {
      const end = isShown.indexOf(0, i);
      rows.push({ hunk: makeHeader(all, i, end < 0 ? all.length : end, lines) });
    }
    rows.push(x);
  });
  const count = (sign) => all.filter((x) => x.sign === sign).length;
  return { added: count("+"), removed: count("-"), rows };
}

const listChanged = (a, b) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((path) => a[path] !== b[path]).sort();

export const isSameFiles = (a, b) => !listChanged(a, b).length;

// Compare two sets of files { path: text }. Return changed files, [{ path, status, texts,
// added, removed, rows }]. texts: old and new one. For the last three see diffTexts()
export const diffFiles = (a, b) => listChanged(a, b).map((path) => ({
  path,
  texts: [a[path], b[path]],
  status: !(path in a) ? "new file" : !(path in b) ? "deleted" : "",
  ...diffTexts(a[path], b[path]),
}));

const loading = {}; // Results of loadTokenizer(), by the mode

// Load the rules for the file, return what highlight() needs
function loadTokenizer(name) {
  const mode = getMode(name);
  return loading[mode] ??= new Promise((resolve) =>
    ace.config.loadModule(["mode", `ace/mode/${mode}`], ({ Mode }) => resolve(new Mode().getTokenizer())));
}

// Translate a token of Ace to the kinds that GitHub has, see .code-* in style.css.
// next: the text after it
function getKind({ type, value }, next) {
  if (/comment/.test(type)) return "comment";
  if (/^string|escape/.test(type) || /^constant\.other/.test(type) && /^\s*["<]/.test(value)) return "string";
  if (/^(identifier|support\.function)/.test(type)) return /^\s*\(/.test(next) ? "function" : "";
  if (type === "storage.type") return /^(struct|enum|union|typedef|class|auto|template)$/.test(value) ? "keyword" : "";
  if (/^(constant|keyword\.operator)/.test(type)) return value === "->" ? "" : "constant";
  return /^(keyword|storage|variable\.language)/.test(type) ? "keyword" : "";
}

// Return [{ value, kind }] for every line, kind is "" for a plain text
function highlight(tokenizer, lines) {
  let state = "start"; // A comment can take several lines
  return lines.map((line) => {
    const result = tokenizer.getLineTokens(line, state);
    state = result.state;
    let end = 0;
    return result.tokens.map((x) => {
      end += x.value.length;
      return { value: x.value, kind: getKind(x, line.slice(end)) };
    });
  });
}

const MAX_ROWS = 2000; // Longer changes of a file make the page slow

// Text of a line. tokens: see highlight(). mark: [start, end] of the changed part, optional
function Code({ tokens, mark = [0, 0] }) {
  let end = 0;
  return tokens.flatMap(({ value, kind }) => {
    const start = end;
    end += value.length;
    const cuts = [start, ...mark.filter((x) => x > start && x < end), end];
    return cuts.slice(1).map((to, i) => {
      const isMarked = cuts[i] >= mark[0] && cuts[i] < mark[1];
      return html`<span
        class="${kind && `code-${kind}`} ${isMarked ? "diff-mark" : ""}"
      >${value.slice(cuts[i] - start, to - start)}<//>`;
    });
  });
}

const CLASSES = { "+": "diff-added", "-": "diff-removed" };

const Row = ({ sign, text, before, after, mark, hunk, tokens }) => html`<div
  class="diff-row ${hunk ? "diff-hunk" : CLASSES[sign] ?? ""}"
>
  <span class="diff-number">${before}<//>
  <span class="diff-number">${after}<//>
  <span class="diff-sign">${sign}<//>
  <span class="diff-code">${hunk ?? html`<${Code} tokens=${tokens ?? [{ value: text, kind: "" }]} mark=${mark} />`}<//>
<//>`;

// Five squares, green and red ones show the share of added and removed lines
function Squares({ added, removed }) {
  const scale = Math.min(1, 5 / (added + removed));
  const count = (n) => (n ? Math.max(1, Math.floor(n * scale)) : 0);
  const green = count(added), red = count(removed);
  const getClass = (i) => (i < green ? "diff-green" : i < green + red ? "diff-red" : "");
  return html`<span class="diff-squares">${[0, 1, 2, 3, 4].map((i) => html`<i class=${getClass(i)} />`)}<//>`;
}

function File({ path, status, added, removed, rows, texts }) {
  const sigTokenizer = useSignal(null);
  useEffect(() => {
    loadTokenizer(path).then((x) => (sigTokenizer.value = x));
  }, [path]);
  const tokenizer = sigTokenizer.value;
  const colorize = (text) => useMemo(
    () => (tokenizer ? highlight(tokenizer, splitLines(text)) : []), [tokenizer, text]);
  const before = colorize(texts[0]), after = colorize(texts[1]);
  const getTokens = (x) => (x.sign === "-" ? before[x.before - 1] : after[x.after - 1]);

  const note = !status && !added && !removed ? "Only the line break at the end has changed"
    : rows.length > MAX_ROWS ? `${rows.length - MAX_ROWS} more lines are not shown` : "";
  return html`<div class="diff-file">
    <div class="diff-header">
      <span class="min-w-0 truncate">${path}<//>
      <span class="font-normal text-muted">${status}<//>
      <span class="ml-auto code-added">+${added}<//>
      <span class="code-removed">-${removed}<//>
      <${Squares} added=${added} removed=${removed} />
    <//>
    ${rows.slice(0, MAX_ROWS).map((x) => html`<${Row} ...${x} tokens=${getTokens(x)} />`)}
    ${note && html`<div class="diff-note">${note}<//>`}
  <//>`;
}

// Changes from the selected snapshot to the current files. Shown in place of the editor
export function DiffView({ sigState }) {
  const snapshot = getSelected(sigState.value);
  const { files } = sigState.value;
  const list = useMemo(
    () => diffFiles(snapshot.files, packProject(sigState.value).files), [snapshot.id, files]);
  const time = formatTime(snapshot.time);
  return html`<div class="diff flex-grow min-h-0 overflow-auto">
    <div class="diff-note">
      ${list.length ? "Changes" : "Nothing has changed"} since ${time}
    <//>
    ${list.map((x) => html`<${File} key=${x.path} ...${x} />`)}
  <//>`;
}
