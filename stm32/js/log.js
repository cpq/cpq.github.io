// Console log, sigState.value.logs. Every entry is { id, text, isSerial }.
// isSerial is true for the text received from the board

import { update } from "./util.js";

const MAX_ENTRIES = 200;

// Add texts to the logs, return new logs
export function addEntries(logs, texts, isSerial = false) {
  let id = logs.at(-1)?.id ?? 0;
  const entries = texts.map((text) => ({ id: ++id, text, isSerial }));
  return [...logs, ...entries].slice(-MAX_ENTRIES);
}

// Print a message of the IDE to the console
export function appendLog(sigState, text) {
  update(sigState, { logs: addEntries(sigState.value.logs ?? [], [text]) });
}
