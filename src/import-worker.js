import initSqlite from '@sqlite.org/sqlite-wasm';
import wasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url';
import { readApkg } from './apkg.js';
import { packageId } from './package-id.js';

self.addEventListener('message', async ({ data: file }) => {
  try {
    const sqlite = await initSqlite({ locateFile: () => wasmUrl });
    const collection = await readApkg(sqlite, file);
    const id = await packageId(file);
    self.postMessage({ id, collection });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'APKGを読み込めませんでした。' });
  }
});
