// Errors and warnings of the last build, or of a check while typing, shown in the editor.
// sigState.value.messages is a list of { path, line, type, text, code }, errors of a file are
// before its warnings.
//   type - "error" or "warning"
//   code - text of the line when it was compiled. If it has changed, the message is not shown

import { showLine, update } from "./util.js";

const MAX_MESSAGES = 200;

// Find messages of the compiler and the linker in the build output. Return them without the code
function parseMessages(output) {
  const messages = [];
  const add = (type, text, path, line) => {
    const x = { path: path.replace(/^\.?\//, ""), line: +line, type, text };
    // Every source that includes a header repeats its messages
    const isSame = (y) => y.path === x.path && y.line === x.line && y.text === text;
    if (!messages.some(isSame)) messages.push(x);
  };

  let linker = null; // Last message of the linker: [type, text]. Places are on the next lines
  for (const s of output.split("\n")) {
    // main.c:12:5: error: expected ';' after expression
    const own = s.match(/^([^:]+):(\d+):\d+: (?:fatal )?(error|warning): (.+)/);
    // ld.lld: error: undefined symbol: foo
    // ld.lld: error: link.ld:12: unknown directive: bar
    const linked = s.match(/^ld\.lld: (error|warning): (?:([^:\s]+):(\d+): )?(.+)/);
    // >>> referenced by main.c:12
    // >>> defined at hal.c:12 (src/hal.c:12)
    const place = s.match(/^>>> (?:referenced by|defined at) (?:.*\()?([^:()]+):(\d+)\)?$/);
    if (own) add(own[3], own[4], own[1], own[2]);
    if (linked) linker = [linked[1], linked[4]];
    if (linked?.[2]) add(...linker, linked[2], linked[3]);
    if (place && linker) add(...linker, place[1], place[2]);
  }
  return messages;
}

// Return messages for the given file, except those whose lines have changed
export function getMessages({ files, messages = [] }, path) {
  const list = messages.filter((x) => x.path === path);
  if (!list.length || typeof files[path] !== "string") return [];
  const lines = files[path].split("\n");
  return list.filter((x) => lines[x.line - 1] === x.code);
}

// Return messages in the output, with the code, errors first. files: what was compiled
function makeMessages(files, output) {
  const lines = {}; // By path
  return parseMessages(output)
    .filter((x) => typeof files[x.path] === "string")
    .map((x) => ({ ...x, code: (lines[x.path] ??= files[x.path].split("\n"))[x.line - 1] }))
    .sort((a, b) => a.type.localeCompare(b.type))
    .slice(0, MAX_MESSAGES);
}

// Replace messages of one file, after a check
export function setFileMessages(sigState, path, output) {
  const { files, messages = [] } = sigState.value;
  const others = messages.filter((x) => x.path !== path);
  update(sigState, { messages: [...others, ...makeMessages({ [path]: files[path] }, output)] });
}

// Keep messages of the build, and show the first error. files: what was built
export function setMessages(sigState, files, output) {
  const messages = makeMessages(files, output);
  update(sigState, { messages });

  const [first] = messages;
  if (first?.type !== "error") return;
  // The user can change files during the build
  const isValid = getMessages(sigState.value, first.path).includes(first);
  if (isValid) showLine(sigState, first.path, first.line);
}
