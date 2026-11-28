// The autosaved scene lives in IndexedDB: localStorage is too small for a background picture.
const open = () => new Promise((resolve, reject) => {
  const request = indexedDB.open('posecraft', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('scenes');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function run(mode, action) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('scenes', mode);
      const request = action(transaction.objectStore('scenes'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const readScene = key => run('readonly', store => store.get(key));
export const writeScene = (key, value) => run('readwrite', store => store.put(value, key));
