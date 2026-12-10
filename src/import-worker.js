import initSqlite from '@sqlite.org/sqlite-wasm';
import wasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url';
import { readApkg } from './apkg.js';
import { packageId } from './package-id.js';

self.addEventListener('message', async ({ data: { file, expectedId } }) => {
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
