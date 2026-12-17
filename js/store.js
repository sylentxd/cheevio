/* Cheevio: store.js
   Players' loaded stats, saved in this browser (IndexedDB: a big library's achievements are a few
   MB, too much for localStorage), so a profile opens instantly the next time and Steam is only asked
   again when the visitor presses Refresh. One record per profile, by what's in the address (?u=):

     { key, profile, progress: [[appid, achievements], …], failed: [appid, …], outForToday, savedAt }

   It doesn't grow for ever: besides the profiles the page asks to keep (the visitor's own, the
   saved ones and the recent ones), only the KEEP_OTHERS most recently opened stay; older ones are
   removed after each finished save. When the browser says its storage is full, the others are
   removed and the save is tried once more. When it was last opened is kept per profile in
   localStorage (USED_KEY), so finding the oldest doesn't mean reading every big record.

   Every call resolves, never throws: without IndexedDB (private windows in some browsers, storage
   full) get() answers null and put() does nothing, and Cheevio simply loads from Steam as before. */

(() => {
  "use strict";

  const DB = "cheevio";
  const STORE = "players";
  const KEEP_OTHERS = 15;              // profiles kept besides the protected ones
  const USED_KEY = "cheevio.stored";   // { key: when last opened or saved (ms) }
  const { memory } = window.cheevio;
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

  /**
   * Write one record and wait until it is really stored: "ok", "full" (the browser's storage for the
   * site is used up: QuotaExceededError, which only shows when the transaction ends) or "failed".
   */
  async function write(record) {
    const db = await open();
    if (!db) return "failed";
    return new Promise((resolve) => {
      try {
        const transaction = db.transaction(STORE, "readwrite");
        transaction.objectStore(STORE).put(record);
        transaction.oncomplete = () => resolve("ok");
        transaction.onabort = () => resolve(transaction.error?.name === "QuotaExceededError" ? "full" : "failed");
      } catch (error) {
        resolve(error?.name === "QuotaExceededError" ? "full" : "failed");
      }
    });
  }

  /** Note that `key` was just used (opened or saved). */
  function touch(key) {
    memory.set(USED_KEY, { ...memory.get(USED_KEY, {}), [key]: Date.now() });
  }

  /**
   * Remove the saved profiles not worth keeping: everything but `keep` (the protected keys) and the
   * `others` most recently used of the rest.
   */
  async function prune(keep, others = KEEP_OTHERS) {
    const keys = await run("readonly", (players) => players.getAllKeys(), []);
    const used = memory.get(USED_KEY, {});
    const protect = new Set(keep);
    const gone = keys.filter((key) => !protect.has(key))
      .sort((a, b) => (used[b] ?? 0) - (used[a] ?? 0))
      .slice(others);
    for (const key of gone) await run("readwrite", (players) => players.delete(key), null);
    // Forget the times of the profiles removed. (Read again: one opened while these were deleted keeps its new time.)
    const removed = new Set(gone);
    memory.set(USED_KEY, Object.fromEntries(Object.entries(memory.get(USED_KEY, {})).filter(([key]) => !removed.has(key))));
  }

  const store = {
    /** The saved record for `key`, or null. Cleaned too: it may have been saved before api.js cleaned answers. */
    async get(key) {
      const record = await run("readonly", (players) => players.get(key), null);
      if (record) touch(key);
      return window.cheevio.printable(record);
    },

    /**
     * Save (or replace) a record. `keep`: the keys never to remove (the visitor's own, saved and
     * recent profiles). A finished save (complete isn't false) tidies up the old ones after it.
     */
    async put(record, keep = []) {
      const protect = [...keep, record.key];
      let result = await write(record);
      if (result === "full") {
        // Storage full: keep only what's protected, then try once more.
        await prune(protect, 0);
        result = await write(record);
      }
      if (result !== "ok") return;
      touch(record.key);
      if (record.complete !== false) await prune(protect);
    },

    /** How many profiles' stats are saved here (for the settings page). */
    async count() {
      return (await run("readonly", (players) => players.getAllKeys(), [])).length;
    },

    /** Remove every saved profile's stats (the settings page's "Clear saved stats"). */
    async clear() {
      await run("readwrite", (players) => players.clear(), null);
      memory.set(USED_KEY, {});
    },

    /**
     * Ask the browser not to clear Cheevio's saved stats when space runs low. Asked when the visitor
     * marks a profile as theirs or saves one: a clear sign they'll be back. Some browsers decide
     * by themselves, Firefox asks the visitor.
     */
    async persist() {
      try {
        if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
      } catch { /* fine: the browser decides */ }
    },
  };

  window.cheevio.store = store;
})();
