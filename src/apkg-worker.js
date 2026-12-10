import initSqlite from '@sqlite.org/sqlite-wasm';
import wasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url';
import { readApkg } from './apkg.js';
import { packageId } from './package-id.js';

import { writeApkg } from './apkg-export.js';
import { ArchiveReader } from './archive-reader.js';
import { loadReplacementMedia } from './storage.js';

self.addEventListener('message', async ({ data }) => {
  if (data.archive) return exportFromArchive(data);
  const { file, expectedId } = data;
  try {
    const verified = expectedId ? await packageId(file) : undefined;
    if (expectedId && verified !== expectedId) {
      self.postMessage({ error: '受け取ったAPKGが元のファイルと一致しません。', code: 'package_mismatch' });
      return;
    }
    const sqlite = await initSqlite({ locateFile: () => wasmUrl });
    const collection = await readApkg(sqlite, file);
    const id = verified ?? await packageId(file);
    self.postMessage({ id, collection });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'APKGを読み込めませんでした。' });
  }
});

async function exportFromArchive(data) {
  const { id, archive, mediaIndex, replacedMedia, edits, tagEdits, deckNames, addedCards } = data;
  try {
    const replacements = new Map();
    for (const name of replacedMedia) {
      const entry = mediaIndex.get(name);
      const bytes = await loadReplacementMedia(id, name);
      if (entry === undefined || !bytes) throw new Error(`置換したファイル「${name}」を読み込めませんでした。`);
      replacements.set(entry, bytes);
    }
    const sqlite = await initSqlite({ locateFile: () => wasmUrl });
    const source = archive.id ? new ArchiveReader(archive) : archive;
    const blob = await writeApkg(sqlite, source, { packageId: id, edits, tagEdits, deckNames, addedCards, replacements },
      (done, total) => self.postMessage({ progress: Math.floor(done / total * 100) }));
    self.postMessage({ blob });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'APKGを書き出せませんでした。' });
  }
}
