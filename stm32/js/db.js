// Small wrapper for IndexedDB, the database of the browser

// Wait for an IndexedDB request, return its result
const waitFor = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

// Open a database, let fn(store) make a request to its only store, return the result.
// Increase the version to drop everything in it
export async function accessDb({ name, version, storeName }, mode, fn) {
  const req = indexedDB.open(name, version);
  req.onupgradeneeded = () => {
    const db = req.result;
    if (db.objectStoreNames.contains(storeName)) db.deleteObjectStore(storeName);
    db.createObjectStore(storeName);
  };
  const db = await waitFor(req);
  try {
    return await waitFor(fn(db.transaction(storeName, mode).objectStore(storeName)));
  } finally {
    db.close();
  }
}
