import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createSyncKey, syncKeyId } from '../sync/access-key.mjs';
import { syncProgress } from '../sync/progress-api.mjs';

test('shared hosts keep accounts separate and reject a stale sync write', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(readFileSync(new URL('../sync/migrations/0001_progress.sql', import.meta.url), 'utf8'));
    const database = {
      prepare(sql) {
        return { bind: (...values) => ({ first: async () => sqlite.prepare(sql).get(...values) }) };
      },
    };
    const origin = 'https://example.test';
    const url = origin + '/api/sync/v1/progress/' + 'a'.repeat(64);
    async function request(key, body, from = origin) {
      const headers = { origin: from };
      if (key) {
        headers.Authorization = `Bearer ${key}`;
        headers['X-APKG-Sync-Account'] = await syncKeyId(key);
      }
      if (body) headers['content-type'] = 'application/json';
      return syncProgress(new Request(url, {
        method: body ? 'PUT' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
      }), database);
    }

    const base = { format: 1, flags: {}, resetIds: [], reviews: [], daily: null, hiddenToday: null };
    const first = { ...base, progress: { 42: { grade: 'again', answered: 1, due: 60_001 } } };
    const second = { ...base, progress: { 42: { grade: 'good', answered: 1, due: 86_400_001 } } };
    const firstKey = createSyncKey();
    const secondKey = createSyncKey();
    assert.equal((await request()).status, 401);
    assert.equal((await request('example')).status, 401);
    const switched = new Request(url, { headers: {
      Authorization: `Bearer ${secondKey}`, 'X-APKG-Sync-Account': await syncKeyId(firstKey),
    } });
    assert.equal((await syncProgress(switched, database)).status, 409);
    assert.equal((await request(firstKey, { revision: 0, snapshot: first }, 'https://elsewhere.test')).status, 403);
    assert.deepEqual(await (await request(firstKey, { revision: 0, snapshot: first })).json(), { revision: 1 });
    assert.deepEqual(await (await request(secondKey)).json(), { revision: 0, snapshot: null });
    assert.deepEqual(await (await request(firstKey)).json(), { revision: 1, snapshot: first });
    assert.deepEqual(await (await request(firstKey, { revision: 1, snapshot: second })).json(), { revision: 2 });
    assert.equal((await request(firstKey, { revision: 1, snapshot: first })).status, 409);
    assert.equal((await request(firstKey, { revision: 0, snapshot: first })).status, 409);
    assert.deepEqual(await (await request(firstKey)).json(), { revision: 2, snapshot: second });
  } finally {
    sqlite.close();
  }
});
