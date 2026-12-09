/* Cheevio: store.js
   Players' loaded stats, saved in this browser (IndexedDB: a big library's achievements are a few
   MB, too much for localStorage), so a profile opens instantly the next time and Steam is only asked
   again when the visitor presses Refresh. One record per profile, by what's in the address (?u=):

     { key, profile, progress: [[appid, achievements], …], failed: [appid, …], outForToday, savedAt }

   Every call resolves, never throws: without IndexedDB (private windows in some browsers, storage
   full) get() answers null and put() does nothing, and Cheevio simply loads from Steam as before. */

(() => {
  "use strict";

  const DB = "cheevio";
  const STORE = "players";
  let opening = null;

  /** The database, opened once; null when the browser won't give one. */
  function open() {
    opening ??= new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "key" });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return opening;
  }

  /** Run one request in a transaction; its result, or `fallback` on any failure. */
  async function run(mode, work, fallback) {
    const db = await open();
    if (!db) return fallback;
    return new Promise((resolve) => {
      try {
        const request = work(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve(request.result ?? fallback);
        request.onerror = () => resolve(fallback);
      } catch {
        resolve(fallback);
      }
    });
  }

  const store = {
    /** The saved record for `key`, or null. Cleaned too: it may have been saved before api.js cleaned answers. */
    get: async (key) => window.cheevio.printable(await run("readonly", (players) => players.get(key), null)),
    /** Save (or replace) a record. */
    put: (record) => run("readwrite", (players) => players.put(record), null),
  };

  window.cheevio.store = store;
})();
