const Drafts = {
  open(test) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(test ? "tobebrander-drafts-test" : "tobebrander-drafts", 1);
      let blocked = false;
      request.onupgradeneeded = () => request.result.createObjectStore("garments", { keyPath: "id" });
      request.onerror = () => reject(request.error);
      request.onblocked = () => { blocked = true; reject(new Error("IndexedDB is blocked")); };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) db.close();
        else {
          db.onversionchange = () => db.close();
          resolve(db);
        }
      };
    });
  },
  run(db, mode, action) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction("garments", mode);
      const request = action(tx.objectStore("garments"));
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error);
    });
  },
};
