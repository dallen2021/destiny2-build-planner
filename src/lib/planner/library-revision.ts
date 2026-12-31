// A Web Lock orders writers, but a different renderer can still read its old
// localStorage mirror after it acquires the lock. Keep only a fingerprint in
// IndexedDB, whose transactions are ordered across renderers. The library and
// its export format stay in localStorage.
const table = "revisions";

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("d2bp-library-revisions", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(table);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

function read(db: IDBDatabase, key: string) {
  return new Promise<string | undefined>((resolve, reject) => {
    const request = db.transaction(table).objectStore(table).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// If validation, quota or cancellation refuses the local write, abort the
// revision update too. Do not release the Web Lock until the transaction ends.
function publish(
  db: IDBDatabase,
  key: string,
  revision: string,
  write: () => void,
) {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(table, "readwrite");
    let failure: unknown;
    tx.onabort = () => reject(failure ?? tx.error);
    tx.oncomplete = () => resolve();
    tx.objectStore(table).put(revision, key).onsuccess = () => {
      try {
        write();
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
  });
}

export async function libraryRevision(key: string) {
  const db = await open();
  try {
    return {
      expected: await read(db, key),
      publish: (revision: string, write: () => void) =>
        publish(db, key, revision, write),
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

export async function fingerprint(raw: string) {
  const bytes = new TextEncoder().encode(raw);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
}
