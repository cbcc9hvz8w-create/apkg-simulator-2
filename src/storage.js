import { makeBasicCard, readCardChanges } from '../sync/card-changes.mjs';
import { displayDeckNames } from './deck-names.js';
import { readStudyOptions, replaceStudyOptions } from '../sync/study-options.mjs';
import { canonical } from '../sync/merge-progress.mjs';
import { hasProgress } from '../sync/snapshot.mjs';

const sharedPresetsKey = 'sharedStudyPresets';

function withSharedPresets(settings, shared) {
  if (!settings.studyPresets) return settings;
  const studyPresets = Object.fromEntries(Object.entries(settings.studyPresets).map(([id, preset]) =>
    [id, shared?.[id] ?? preset]));
  return { ...settings, studyPresets };
}

function samePreset(left, right) {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

const DB_NAME = 'apkg-simulator-next-v1';
export const ARCHIVE_CHUNK_SIZE = 4 * 1024 * 1024;

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 5);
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
      if (event.oldVersion < 4) {
        const reviews = request.result.createObjectStore('reviewHistory', { keyPath: ['packageId', 'reviewId'] });
        reviews.createIndex('packageId', 'packageId');
      }
      if (event.oldVersion >= 1) {
        const presets = {};
        const records = request.transaction.objectStore('progress').openCursor();
        records.onsuccess = () => {
          const cursor = records.result;
          if (!cursor) {
            request.transaction.objectStore('settings').put(presets, sharedPresetsKey);
            return;
          }
          Object.assign(presets, cursor.value?.settings?.studyPresets);
          cursor.continue();
        };
      }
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
    const lookup = db.transaction(['packages', 'progress', 'settings']);
    const [imported, progress, mediaEdits, sharedPresets = {}] = await Promise.all([
      result(lookup.objectStore('packages').get(activeId)),
      result(lookup.objectStore('progress').get(activeId)),
      result(lookup.objectStore('settings').get(['media-summary', activeId])),
      result(lookup.objectStore('settings').get(sharedPresetsKey)),
    ]);
    if (imported) {
      const settings = withSharedPresets(progress?.settings ?? {}, sharedPresets);
      const originalDecks = imported.collection.decks;
      const collection = { ...imported.collection, decks: displayDeckNames(originalDecks, settings.deckNames) };
      return {
        id: activeId, ...imported, collection, originalDecks, progress: progress?.answers ?? {},
        settings, sharedPresets, undo: progress?.undo, daily: progress?.daily,
        edits: progress?.edits ?? {}, addedCards: progress?.addedCards ?? [],
        revision: progress?.revision ?? 0,
        mediaEdits: mediaEdits ?? { version: 0, entries: new Map() },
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

async function loadArchiveEntry(key) {
  const db = await database();
  try {
    return await result(db.transaction('archiveChunks').objectStore('archiveChunks').get(key));
  } finally {
    db.close();
  }
}

export async function loadArchiveChunk({ id, account }, index) {
  const chunk = await loadArchiveEntry(account ? downloadPartKey(account, id, index) : [id, index]);
  return chunk instanceof Blob ? chunk.arrayBuffer() : chunk;
}

function downloadPartKey(account, id, index) {
  return ['syncDownload', account, id, index];
}

export function loadDownloadPart(account, id, index) {
  return loadArchiveEntry(downloadPartKey(account, id, index));
}

export function saveDownloadPart(account, id, index, bytes) {
  return write(['archiveChunks'], transaction => {
    transaction.objectStore('archiveChunks').put(bytes, downloadPartKey(account, id, index));
  });
}

export function clearDownloadParts(account, id, count) {
  return write(['archiveChunks'], transaction => {
    const store = transaction.objectStore('archiveChunks');
    for (let index = 0; index < count; index++) store.delete(downloadPartKey(account, id, index));
  });
}

function packageSummary(name, cards, progress, settings, addedCards = []) {
  const resets = new Set(settings?.resetIds);
  let fresh = 0;
  for (const group of [cards, addedCards]) {
    for (const card of group) {
      const reset = resets.has(card.id);
      const suspended = settings?.suspensions?.[card.id] ?? (!reset && card.original.queue === -1);
      if (!suspended && !progress?.[card.id] && (reset || card.original.type === 0)) fresh++;
    }
  }
  return { name, total: cards.length + addedCards.length, fresh };
}

export async function savePackage(id, filename, collection, archive, byteSize) {
  await write(['packages', 'settings', 'catalog', 'progress'], transaction => {
    const packages = transaction.objectStore('packages');
    const existing = packages.get(id);
    existing.onsuccess = () => packages.put({
      filename, collection, archive, byteSize, importedAt: existing.result?.importedAt ?? Date.now(),
    }, id);
    transaction.objectStore('settings').put(id, 'active');
    const current = transaction.objectStore('progress').get(id);
    current.onsuccess = () => {
      const { answers, settings, addedCards } = current.result ?? {};
      transaction.objectStore('catalog').put(packageSummary(filename, collection.cards, answers, settings, addedCards), id);
    };
  });
}

export async function listPackages(active) {
  const db = await database();
  try {
    const catalog = db.transaction('catalog').objectStore('catalog');
    const [ids, records] = await Promise.all([result(catalog.getAllKeys()), result(catalog.getAll())]);
    const packages = [];
    for (const [index, id] of ids.entries()) {
      let info = records[index];
      if (typeof info === 'string') {
        if (active?.id === id) {
          info = packageSummary(active.filename, active.collection.cards, active.progress, active.settings, active.addedCards);
        } else {
          const lookup = db.transaction(['packages', 'progress']);
          const [entry, stored] = await Promise.all([
            result(lookup.objectStore('packages').get(id)),
            result(lookup.objectStore('progress').get(id)),
          ]);
          if (!entry) continue;
          info = packageSummary(entry.filename, entry.collection.cards, stored?.answers, stored?.settings, stored?.addedCards);
        }
        // Fill the old name-only catalog without replacing a concurrent write.
        await write(['catalog'], transaction => {
          const store = transaction.objectStore('catalog');
          const last = store.get(id);
          last.onsuccess = () => { if (typeof last.result === 'string') store.put(info, id); };
        });
      }
      packages.push({ id, ...info });
    }
    return packages;
  } finally {
    db.close();
  }
}

export function selectPackage(id) {
  return write(['packages', 'settings'], (transaction, reject) => {
    const request = transaction.objectStore('packages').getKey(id);
    request.onsuccess = () => {
      if (request.result === undefined) {
        reject(new Error('このAPKGは別の画面で削除されました。ページを開き直してください。'));
        transaction.abort();
        return;
      }
      transaction.objectStore('settings').put(id, 'active');
    };
  });
}

export function removePackage(id, expectedRevision) {
  return write(['packages', 'progress', 'settings', 'catalog', 'reviewHistory', 'archiveChunks'], (transaction, reject) => {
    const packages = transaction.objectStore('packages');
    const progress = transaction.objectStore('progress');
    const settings = transaction.objectStore('settings');
    const catalog = transaction.objectStore('catalog');
    const chunks = transaction.objectStore('archiveChunks');
    const request = progress.get(id);
    const keys = prefix => IDBKeyRange.bound(prefix, [...prefix, []]);

    request.onsuccess = () => {
      const revision = request.result?.revision ?? 0;
      if (revision !== expectedRevision) {
        reject(new Error('別の画面で学習記録が変わりました。ページを開き直してください。'));
        transaction.abort();
        return;
      }
      const loaded = packages.getKey(id);
      loaded.onsuccess = () => {
        if (!loaded.result) return;
        // Keep only the version boundary so old tabs cannot restore deleted records.
        progress.put({ revision: revision + 1, removedAtRevision: revision + 1 }, id);
        packages.delete(id);
        catalog.delete(id);
        settings.delete(['syncCheckpoint', id]);
        settings.delete(['media-summary', id]);
        settings.delete(keys(['media-file', id]));
        transaction.objectStore('reviewHistory').delete(keys([id]));
        chunks.delete(keys([id]));
        const copied = chunks.openKeyCursor(keys(['syncDownload']));
        copied.onsuccess = () => {
          const entry = copied.result;
          if (!entry) return;
          if (entry.key[2] === id) chunks.delete(entry.primaryKey);
          entry.continue();
        };

        const active = settings.get('active');
        active.onsuccess = () => {
          if (active.result !== id) return;
          const remaining = catalog.openKeyCursor();
          remaining.onsuccess = () => {
            if (remaining.result) settings.put(remaining.result.key, 'active');
            else settings.delete('active');
          };
        };
      };
    };
  });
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

export async function loadReplacementMedia(id, name) {
  const db = await database();
  try {
    return await result(db.transaction('settings').objectStore('settings').get(['media-file', id, name]));
  } finally {
    db.close();
  }
}

export async function saveMediaEdits(id, revision, version, changes) {
  let updated;
  await write(['settings', 'progress'], (transaction, reject) => {
    const settings = transaction.objectStore('settings');
    const current = transaction.objectStore('progress').get(id);
    current.onsuccess = () => {
      if ((current.result?.revision ?? 0) !== revision) {
        reject(new Error('別の画面でカードが更新されました。このページを開き直してください。'));
        transaction.abort();
        return;
      }
      const key = ['media-summary', id];
      const summary = settings.get(key);
      summary.onsuccess = () => {
        if ((summary.result?.version ?? 0) !== version) {
          reject(new Error('別の画面でメディアが更新されました。このページを開き直してください。'));
          transaction.abort();
          return;
        }
        const entries = new Map(summary.result?.entries);
        for (const [name, change] of changes) {
          const mediaKey = ['media-file', id, name];
          if (change.bytes) {
            settings.put(change.bytes, mediaKey);
            entries.set(name, { replaced: true });
          } else if (change.hidden) {
            entries.set(name, { ...entries.get(name), hidden: true });
          } else if (entries.get(name)?.hidden && entries.get(name)?.replaced) {
            entries.set(name, { replaced: true });
          } else {
            settings.delete(mediaKey);
            entries.delete(name);
          }
        }
        updated = { version: version + 1, entries };
        settings.put(updated, key);
      };
    };
  });
  return updated;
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

export function saveProgress({ id, filename, collection, revision, progress, settings, undo, daily, edits, addedCards }, historyChange, sharedChanges = []) {
  const stores = ['progress', 'catalog'];
  if (sharedChanges.length) stores.push('settings');
  if (historyChange) stores.push('reviewHistory');
  return write(stores, (transaction, reject) => {
    const store = transaction.objectStore('progress');
    const read = store.get(id);
    read.onsuccess = () => {
      if ((read.result?.revision ?? 0) !== revision) {
        reject(new Error('別の画面で演習が進みました。このページを開き直して続けてください。'));
        transaction.abort();
        return;
      }
      if (!sharedChanges.length) {
        save();
        return;
      }
      const metadata = transaction.objectStore('settings');
      const known = metadata.get(sharedPresetsKey);
      known.onsuccess = () => {
        const shared = known.result ?? {};
        for (const { presetId, before, after } of sharedChanges) {
          const current = shared[presetId];
          if (!samePreset(current, before) && !samePreset(current, after)) {
            reject(new Error('このプリセットは別の画面で変更されました。ページを開き直してください。'));
            transaction.abort();
            return;
          }
          shared[presetId] = after;
        }
        metadata.put(shared, sharedPresetsKey);
        save();
      };

      function save() {
        store.put({
          removedAtRevision: read.result?.removedAtRevision,
          revision: revision + 1, answers: progress, settings, undo, daily, edits, addedCards,
        }, id);
        transaction.objectStore('catalog').put(packageSummary(filename, collection.cards, progress, settings, addedCards), id);
        if (historyChange) changeHistory(transaction.objectStore('reviewHistory'), id, historyChange);
      }
    };
  });
}

function learningSnapshot(progress, history) {
  const settings = progress?.settings ?? {};
  return {
    format: 1, progress: progress?.answers ?? {}, daily: progress?.daily ?? null,
    flags: settings.flags ?? {}, ...(settings.suspensions && { suspensions: settings.suspensions }), resetIds: settings.resetIds ?? [], hiddenToday: settings.hiddenToday ?? null,
    reviews: history.map(({ packageId: _package, ...entry }) => entry),
  };
}

export async function readSyncSnapshot(id, { withOptions = false, withCards = false, sinceRevision } = {}) {
  const db = await database();
  try {
    const lookup = db.transaction(['progress', 'reviewHistory', 'settings']);
    const [progress, history, checkpoint, sharedPresets] = await Promise.all([
      result(lookup.objectStore('progress').get(id)),
      result(lookup.objectStore('reviewHistory').index('packageId').getAll(id)),
      result(lookup.objectStore('settings').get(['syncCheckpoint', id])),
      result(lookup.objectStore('settings').get(sharedPresetsKey)),
    ]);
    if (sinceRevision !== undefined && progress?.removedAtRevision > sinceRevision) {
      throw new Error('このAPKGは別の画面で削除されました。');
    }
    const cardChanges = readCardChanges(progress);
    if (!withCards && cardChanges) {
      throw new Error('カードやタグを編集したデッキを移すには、同期IDを使ってください。');
    }
    const settings = progress?.settings ?? {};
    const snapshot = learningSnapshot(progress, history);
    const deckOptions = withOptions ? readStudyOptions(withSharedPresets(settings, sharedPresets)) : undefined;
    if (deckOptions) snapshot.deckOptions = deckOptions;
    if (cardChanges) snapshot.cardChanges = cardChanges;
    return {
      revision: progress?.revision ?? 0,
      checkpoint: checkpoint ?? settings.syncCheckpoint,
      snapshot,
    };
  } finally {
    db.close();
  }
}

export function saveSyncCheckpoint(id, checkpoint, sinceRevision) {
  return write(['settings', 'progress'], (transaction, reject) => {
    const settings = transaction.objectStore('settings');
    const key = ['syncCheckpoint', id];
    const progress = transaction.objectStore('progress').get(id);
    progress.onsuccess = () => {
      if (progress.result?.removedAtRevision > sinceRevision) {
        reject(new Error('このAPKGは別の画面で削除されました。'));
        transaction.abort();
      }
    };
    const lookup = settings.get(key);
    lookup.onsuccess = () => {
      const previous = lookup.result;
      if (previous && previous.account !== checkpoint.account) {
        reject(new Error('このデッキを同期したときと異なる同期IDです。'));
        transaction.abort();
        return;
      }
      if (!previous || previous.revision < checkpoint.revision ||
          (previous.revision === checkpoint.revision && previous.hash === checkpoint.hash && !previous.base && checkpoint.base)) {
        settings.put(checkpoint, key);
      }
    };
  });
}

export function saveSyncSnapshot(id, expectedRevision, checkpoint, snapshot) {
  return write(['progress', 'reviewHistory', 'catalog', 'settings'], (transaction, reject) => {
    const progress = transaction.objectStore('progress');
    const lookup = progress.get(id);
    lookup.onsuccess = () => {
      const current = lookup.result;
      if ((current?.revision ?? 0) !== expectedRevision) {
        reject(new Error('同期中にこの端末の学習データが変わりました。もう一度同期してください。'));
        transaction.abort();
        return;
      }

      const metadata = transaction.objectStore('settings');
      const key = ['syncCheckpoint', id];
      const known = metadata.get(key);
      const reviews = transaction.objectStore('reviewHistory');
      const history = reviews.index('packageId');
      known.onsuccess = () => {
        const prior = known.result ?? current?.settings?.syncCheckpoint;
        if (checkpoint) {
          if (prior && (prior.account !== checkpoint.account || prior.revision > checkpoint.revision)) {
            reject(new Error('同期中に同期状態が変わりました。もう一度同期してください。'));
            transaction.abort();
            return;
          }
          metadata.put(checkpoint, key);
          const shared = metadata.get(sharedPresetsKey);
          shared.onsuccess = () => {
            const presets = shared.result ?? {};
            const incoming = snapshot.deckOptions?.studyPresets ?? {};
            for (const [id, preset] of Object.entries(incoming)) {
              // Apply edits only when this package's last synchronized definition is still current.
              // Another package may already have a newer definition in this browser.
              const lastSynced = prior?.base?.deckOptions?.studyPresets?.[id] ?? current?.settings?.studyPresets?.[id];
              if (presets[id] && !samePreset(presets[id], preset) && !samePreset(presets[id], lastSynced)) {
                reject(new Error('共有プリセットに別の変更があります。先に、このプリセットをすでに同期したAPKGで同期してください。'));
                transaction.abort();
                return;
              }
              presets[id] = preset;
            }
            if (Object.keys(incoming).length) metadata.put(presets, sharedPresetsKey);
            apply();
          };
          return;
        }

        const count = history.count(id);
        count.onsuccess = () => {
          if (prior || count.result || hasProgress(learningSnapshot(current, [])) ||
              current?.addedCards?.length || Object.keys(current?.edits ?? {}).length ||
              Object.keys(current?.settings?.tagEdits ?? {}).length) {
            reject(new Error('このAPKGには学習記録や編集があります。上書きはできません。'));
            transaction.abort();
            return;
          }
          apply();
        };
      };

      function apply() {
        const settings = { ...current?.settings };
        delete settings.syncCheckpoint;
        const next = { ...current, settings, revision: expectedRevision + 1 };
        next.answers = snapshot.progress;
        next.daily = snapshot.daily ?? undefined;
        next.undo = undefined;
        if (checkpoint && snapshot.cardChanges) {
          next.addedCards = snapshot.cardChanges.added.map(makeBasicCard);
          next.edits = snapshot.cardChanges.edits;
        }
        if (checkpoint) settings.tagEdits = snapshot.cardChanges?.tagEdits;
        settings.flags = snapshot.flags;
        settings.suspensions = snapshot.suspensions;
        settings.resetIds = snapshot.resetIds;
        settings.hiddenToday = snapshot.hiddenToday ?? undefined;
        settings.studyPosition = undefined;
        if (checkpoint && snapshot.deckOptions) replaceStudyOptions(settings, snapshot.deckOptions);
        for (const entry of snapshot.reviews) next.revision = Math.max(next.revision, entry.reviewId + 1);
        progress.put(next, id);
        const catalog = transaction.objectStore('catalog');
        const metadata = catalog.get(id);
        metadata.onsuccess = () => {
          const name = typeof metadata.result === 'string' ? metadata.result : metadata.result?.name;
          if (name) catalog.put(name, id);
        };
        const existing = history.openKeyCursor(IDBKeyRange.only(id));
        existing.onsuccess = () => {
          const cursor = existing.result;
          if (cursor) {
            reviews.delete(cursor.primaryKey);
            cursor.continue();
          } else {
            for (const entry of snapshot.reviews) reviews.add({ ...entry, packageId: id });
          }
        };
      }
    };
  });
}
