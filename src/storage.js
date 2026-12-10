const DB_NAME = 'apkg-simulator-next-v1';
export const ARCHIVE_CHUNK_SIZE = 4 * 1024 * 1024;

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 4);
    request.onupgradeneeded = event => {
      if (event.oldVersion < 1) {
        for (const name of ['packages', 'progress', 'settings']) request.result.createObjectStore(name);
      }
      if (event.oldVersion < 2) {
        const catalog = request.result.createObjectStore('catalog');
        if (event.oldVersion === 1) {
          const cursor = request.transaction.objectStore('packages').openCursor();
          cursor.onsuccess = () => {
            const entry = cursor.result;
            if (!entry) return;
            catalog.put(entry.value.filename, entry.key);
            entry.continue();
          };
        }
      }
      if (event.oldVersion < 3) request.result.createObjectStore('archiveChunks');
      const reviews = request.result.createObjectStore('reviewHistory', { keyPath: ['packageId', 'reviewId'] });
      reviews.createIndex('packageId', 'packageId');
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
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
      transaction.onerror = event => reject(event.target.error ?? new Error('変更を保存できませんでした。'));
      transaction.onabort = () => reject(transaction.error ?? new Error('変更を保存できませんでした。'));
      try { change(transaction, reject); }
      catch (error) {
        transaction.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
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
      return {
        id: activeId, ...imported, progress: progress?.answers ?? {},
        settings: progress?.settings ?? {}, undo: progress?.undo, daily: progress?.daily,
        edits: progress?.edits ?? {}, addedCards: progress?.addedCards ?? [],
        revision: progress?.revision ?? 0,
      };
    }
  } finally {
    db.close();
  }
}

async function archiveRecord(id) {
  const db = await database();
  try {
    return await result(db.transaction('packages').objectStore('packages').get(id));
  } finally {
    db.close();
  }
}

export async function saveArchive(id, file, onProgress) {
  const existing = (await archiveRecord(id))?.archive;
  if (existing?.id === id && existing.size === file.size) return existing;

  for (let offset = 0, index = 0; offset < file.size; offset += ARCHIVE_CHUNK_SIZE, index++) {
    const piece = await file.slice(offset, offset + ARCHIVE_CHUNK_SIZE).arrayBuffer();
    await write(['archiveChunks'], transaction =>
      transaction.objectStore('archiveChunks').put(piece, [id, index]));
    onProgress?.(Math.min(file.size, offset + piece.byteLength), file.size);
  }
  return { id, size: file.size };
}

export async function loadArchiveChunk(id, index) {
  const db = await database();
  try {
    return await result(db.transaction('archiveChunks').objectStore('archiveChunks').get([id, index]));
  } finally {
    db.close();
  }
}

export async function savePackage(id, filename, collection, archive, byteSize) {
  await write(['packages', 'settings', 'catalog'], transaction => {
    const packages = transaction.objectStore('packages');
    const existing = packages.get(id);
    existing.onsuccess = () => packages.put({
      filename, collection, archive, byteSize, importedAt: existing.result?.importedAt ?? Date.now(),
    }, id);
    transaction.objectStore('settings').put(id, 'active');
    transaction.objectStore('catalog').put(filename, id);
  });
}

export async function listPackages() {
  const db = await database();
  try {
    const catalog = db.transaction('catalog').objectStore('catalog');
    const [ids, names] = await Promise.all([result(catalog.getAllKeys()), result(catalog.getAll())]);
    return ids.map((id, index) => ({ id, name: names[index] }));
  } finally {
    db.close();
  }
}

export function selectPackage(id) {
  return write(['settings'], transaction => transaction.objectStore('settings').put(id, 'active'));
}

export async function loadReviewHistory(id) {
  const db = await database();
  try {
    const store = db.transaction('reviewHistory').objectStore('reviewHistory');
    return await result(store.index('packageId').getAll(id));
  } finally {
    db.close();
  }
}

function changeHistory(store, id, change) {
  if (change.add) store.add({ ...change.add, packageId: id });
  if (change.undo !== undefined) store.delete([id, change.undo]);
  if (change.reset?.size) {
    const cursor = store.index('packageId').openCursor(IDBKeyRange.only(id));
    cursor.onsuccess = () => {
      const entry = cursor.result;
      if (!entry) return;
      if (change.reset.has(entry.value.cardId)) entry.delete();
      entry.continue();
    };
  }
}

export function saveProgress({ id, revision, progress, settings, undo, daily, edits, addedCards }, historyChange) {
  const stores = historyChange ? ['progress', 'reviewHistory'] : ['progress'];
  return write(stores, (transaction, reject) => {
    const store = transaction.objectStore('progress');
    const read = store.get(id);
    read.onsuccess = () => {
      if ((read.result?.revision ?? 0) !== revision) {
        reject(new Error('別の画面で演習が進みました。このページを開き直して続けてください。'));
        transaction.abort();
        return;
      }
      store.put({ revision: revision + 1, answers: progress, settings, undo, daily, edits, addedCards }, id);
      if (historyChange) changeHistory(transaction.objectStore('reviewHistory'), id, historyChange);
    };
  });
}

export async function readSyncSnapshot(id) {
  const db = await database();
  try {
    const lookup = db.transaction(['progress', 'reviewHistory']);
    const [progress, history] = await Promise.all([
      result(lookup.objectStore('progress').get(id)),
      result(lookup.objectStore('reviewHistory').index('packageId').getAll(id)),
    ]);
    if (progress?.addedCards?.length || Object.keys(progress?.edits ?? {}).length) {
      throw new Error('このデッキには端末内の追加・編集があります。現在の同期ではそのデータを扱えません。');
    }
    const settings = progress?.settings ?? {};
    return {
      revision: progress?.revision ?? 0,
      checkpoint: settings.syncCheckpoint,
      snapshot: {
        format: 1, progress: progress?.answers ?? {}, daily: progress?.daily ?? null,
        flags: settings.flags ?? {}, resetIds: settings.resetIds ?? [], hiddenToday: settings.hiddenToday ?? null,
        reviews: history.map(({ packageId: _package, ...entry }) => entry),
      },
    };
  } finally {
    db.close();
  }
}

export function saveSyncSnapshot(id, expectedRevision, checkpoint, snapshot) {
  const stores = snapshot ? ['progress', 'reviewHistory'] : ['progress'];
  return write(stores, (transaction, reject) => {
    const progress = transaction.objectStore('progress');
    const lookup = progress.get(id);
    lookup.onsuccess = () => {
      const current = lookup.result;
      if ((current?.revision ?? 0) !== expectedRevision) {
        reject(new Error('同期中にこの端末の学習データが変わりました。もう一度同期してください。'));
        transaction.abort();
        return;
      }

      const settings = { ...current?.settings, syncCheckpoint: checkpoint };
      const next = { ...current, settings, revision: expectedRevision + 1 };
      if (!snapshot) {
        if (settings.studyPosition?.revision === expectedRevision) {
          settings.studyPosition = { ...settings.studyPosition, revision: next.revision };
        }
        progress.put(next, id);
        return;
      }

      next.answers = snapshot.progress;
      next.daily = snapshot.daily ?? undefined;
      next.undo = undefined;
      settings.flags = snapshot.flags;
      settings.resetIds = snapshot.resetIds;
      settings.hiddenToday = snapshot.hiddenToday ?? undefined;
      settings.studyPosition = undefined;
      for (const entry of snapshot.reviews) next.revision = Math.max(next.revision, entry.reviewId + 1);
      progress.put(next, id);
      const reviews = transaction.objectStore('reviewHistory');
      const existing = reviews.index('packageId').openKeyCursor(IDBKeyRange.only(id));
      existing.onsuccess = () => {
        const cursor = existing.result;
        if (cursor) {
          reviews.delete(cursor.primaryKey);
          cursor.continue();
        } else {
          for (const entry of snapshot.reviews) reviews.add({ ...entry, packageId: id });
        }
      };
    };
  });
}
