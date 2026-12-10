const DB_NAME = 'apkg-simulator-next-v1';

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      for (const name of ['packages', 'progress', 'settings']) request.result.createObjectStore(name);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function write(names, change) {
  const db = await database();
  try {
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(names, 'readwrite');
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error ?? new Error('変更を保存できませんでした。'));
      change(transaction, reject);
    });
  } finally {
    db.close();
  }
}

export async function packageId(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function loadSession() {
  const db = await database();
  try {
    const activeId = await result(db.transaction('settings').objectStore('settings').get('active'));
    if (!activeId) return undefined;
    const lookup = db.transaction(['packages', 'progress']);
    const [imported, progress] = await Promise.all([
      result(lookup.objectStore('packages').get(activeId)),
      result(lookup.objectStore('progress').get(activeId)),
    ]);
    if (imported) {
      return { id: activeId, ...imported, progress: progress?.answers ?? {}, revision: progress?.revision ?? 0 };
    }
  } finally {
    db.close();
  }
}

export async function savePackage(id, filename, collection) {
  await write(['packages', 'settings'], transaction => {
    transaction.objectStore('packages').put({ filename, collection }, id);
    transaction.objectStore('settings').put(id, 'active');
  });
}

export function saveProgress(id, revision, answers) {
  return write(['progress'], (transaction, reject) => {
    const store = transaction.objectStore('progress');
    const read = store.get(id);
    read.onsuccess = () => {
      if ((read.result?.revision ?? 0) !== revision) {
        reject(new Error('別の画面で演習が進みました。このページを開き直して続けてください。'));
        transaction.abort();
        return;
      }
      store.put({ revision: revision + 1, answers }, id);
    };
  });
}
