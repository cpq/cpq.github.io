// Files of the libraries that the user can add to the project: Mongoose and LittleFS. They are
// stored on this site, and they are read-only

export const MONGOOSE_FILES = ["mongoose/mongoose.c", "mongoose/mongoose.h"];
export const LITTLEFS_FILES = [
  "littlefs/lfs.c", "littlefs/lfs.h", "littlefs/lfs_util.c", "littlefs/lfs_util.h",
];

// Versions of the files in ../mongoose/ and ../littlefs/, and links to their source
export const MONGOOSE_VERSION = { version: "7.24", url: "https://github.com/cesanta/mongoose/tree/7.24" };
export const LITTLEFS_VERSION = {
  version: "v2.11.3",
  url: "https://github.com/littlefs-project/littlefs/tree/v2.11.3",
};

export const hasMongoose = (files) => Object.hasOwn(files, MONGOOSE_FILES[0]);
export const hasLittlefs = (files) => Object.hasOwn(files, LITTLEFS_FILES[0]);

// Return { name: text }
async function fetchFiles(names, folder = "") {
  const load = async (name) => {
    const res = await fetch(folder + name);
    if (!res.ok) throw new Error(`failed to fetch ${folder}${name}: ${res.status}`);
    return [name, await res.text()];
  };
  return Object.fromEntries(await Promise.all(names.map(load)));
}

// Return { path: text } of the selected libraries
export const loadLibraries = ({ hasMongoose, hasLittlefs }) =>
  fetchFiles([...(hasMongoose ? MONGOOSE_FILES : []), ...(hasLittlefs ? LITTLEFS_FILES : [])]);

// Return { path: text } of the files that use the libraries. For placeholders, see mongoose.js
export const loadTemplates = () => fetchFiles(["mongoose_app.c", "mongoose_config.h", "flash.c"], "files/");
