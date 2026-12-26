const storeName = 'app';

export function openStorage(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('focivelo', 5);
    request.onupgradeneeded = event => {
      if (event.oldVersion === 0) request.result.createObjectStore(storeName);
    };
    request.onerror = () => reject('storage');
    request.onsuccess = () => resolve(request.result);
  });
}

export function readState(db: IDBDatabase): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const request = tx.objectStore(storeName).get('state');
    tx.onabort = () => reject('storage');
    tx.oncomplete = () => {
      if (request.result !== undefined && typeof request.result !== 'string') reject('storage');
      else resolve(request.result);
    };
  });
}

export function writeState(db: IDBDatabase, payload: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(payload, 'state');
    tx.onabort = () => reject('storage');
    tx.oncomplete = () => resolve();
  });
}
