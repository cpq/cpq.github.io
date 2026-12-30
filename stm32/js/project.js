// Saving and opening a project: used by backups, see history.js, by links, see share.js, and by
// .zip files, see zip.js

import { isGenerated } from "./build.js";
import { sigDebug } from "./debug.js";
import { hasLittlefs, hasMongoose, loadLibraries, MONGOOSE_FILES } from "./libs.js";
import { loadFiles } from "./toolbar.js";
import { MAX_PROJECT_SIZE, replaceProject } from "./util.js";

// Libraries and firmware. They can't be edited, and they are not saved. Older projects have files of
// the user in mongoose/, too
export const isReadonly = (path) =>
  isGenerated(path) || path === "mongoose" || MONGOOSE_FILES.includes(path) || /^littlefs(\/|$)/.test(path);

const isText = (data) => typeof data === "string";

// Return names of binary files that belong to the project. They are not saved
export const listBinary = (files) =>
  Object.keys(files).filter((path) => !isReadonly(path) && !isText(files[path]));

// Return the part of the IDE state to save: { board, micro, files, hasMongoose }. files: { path:
// text }. Mongoose is not in the files, openProject() takes it from this site
export const packProject = ({ board, micro, files }) => ({
  board, micro,
  files: Object.fromEntries(Object.entries(files).filter(([path, data]) => !isReadonly(path) && isText(data))),
  hasMongoose: hasMongoose(files),
  hasLittlefs: hasLittlefs(files),
});

// Replace the current project with a saved one. question: ask it first, if not empty. Return
// false if the user does not agree
export async function openProject(sigState, { files, ...project }, question) {
  const { board, micro } = project;
  const all = { ...files, ...await loadLibraries(project) };
  const size = Object.values(all).reduce((sum, x) => sum + x.length, 0);
  if (size > MAX_PROJECT_SIZE) throw new Error("the project is larger than 3 MB");
  if (sigDebug.value) throw new Error("stop debugging and try again");
  if (question && !confirm(question)) return false;
  replaceProject(sigState, { board, micro, files: all });
  loadFiles(sigState); // CMSIS folders
  return true;
}
