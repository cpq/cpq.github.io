// Looks for errors while the user is typing: compiles the open file after every pause

import { checkFile } from "./build.js";
import { appendLog } from "./log.js";
import { setFileMessages } from "./messages.js";

const PAUSE = 3000; // How long to wait after the last key press, in milliseconds
let timer = null;   // Pause in progress

async function check(sigState) {
  const { file: path, files, micro, isStale } = sigState.value;
  // A build has started after the last change, it finds the same errors
  if (!isStale || !/\.c$/.test(path) || typeof files[path] !== "string") return;
  try {
    // The only message for the console is that the compiler is being loaded
    const { output } = await checkFile(sigState.value, path, (text) => appendLog(sigState, text));
    // If the text has changed during the check, there will be another one
    const now = sigState.value;
    const isValid = now.isStale && now.micro === micro && now.files[path] === files[path];
    if (isValid) setFileMessages(sigState, path, output);
  } catch (err) {
    console.log(`Can't check ${path}:`, err.message);
  }
}

// Look for errors when the user stops typing. Call it after every change of the open file
export function checkLater(sigState) {
  clearTimeout(timer);
  timer = setTimeout(() => check(sigState), PAUSE);
}
