import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSyncKey, syncKeyId } from '../sync/access-key.mjs';
import { localBucket } from '../sync/local-bucket.mjs';
import { syncPackages } from '../sync/package-api.mjs';
import { SYNC_PART_BYTES, MAX_PACKAGE_BYTES } from '../sync/package-format.mjs';

test('APKG transfer resumes missing parts and keeps incomplete or unrelated files private', async () => {
  const bucket = localBucket();
  const origin = 'https://example.test';
  const one = createSyncKey();
  const two = createSyncKey();
  const id = 'b'.repeat(64);
  const file = { name: '画像つき.apkg', size: SYNC_PART_BYTES + 3 };
  const prefix = '/api/sync/v1/files';
  const base = '/' + id;

  async function call(key, route, init = {}) {
    const headers = { Origin: origin };
    if (key) {
      headers.Authorization = `Bearer ${key}`;
      headers['X-APKG-Sync-Account'] = await syncKeyId(key);
    }
    return syncPackages(new Request(origin + prefix + route, { ...init, headers }), bucket);
  }

  const start = (key, metadata) => call(key, base, { method: 'PUT', body: JSON.stringify(metadata) });
  assert.equal((await call(null, '')).status, 401);
  assert.equal((await start(one, { ...file, size: MAX_PACKAGE_BYTES + 1 })).status, 422);
  assert.deepEqual((await (await start(one, file)).json()).missing, [0, 1]);
  assert.equal((await call(one, base + '/parts/1', { method: 'PUT', body: Uint8Array.of(1) })).status, 422);
  assert.equal((await call(one, base + '/parts/0', { method: 'PUT', body: new Uint8Array(SYNC_PART_BYTES) })).status, 200);
  assert.deepEqual((await (await start(one, file)).json()).missing, [1]);
  assert.equal((await call(one, base + '/parts/0')).status, 409);
  assert.equal((await call(one, base + '/complete', { method: 'POST' })).status, 409);
  assert.deepEqual((await (await call(one, '')).json()).files, []);
  assert.equal((await call(one, base + '/parts/1', { method: 'PUT', body: Uint8Array.of(6, 8, 9) })).status, 200);
  assert.equal((await call(one, base + '/complete', { method: 'POST' })).status, 200);
  assert.deepEqual((await (await call(one, '')).json()).files, [{ id, ...file }]);
  assert.deepEqual((await (await call(two, '')).json()).files, []);
  assert.equal((await call(two, base + '/parts/1')).status, 404);
  const received = await call(one, base + '/parts/1');
  assert.deepEqual(new Uint8Array(await received.arrayBuffer()), Uint8Array.of(6, 8, 9));
  assert.equal(received.headers.get('cache-control'), 'private, no-store');
  assert.equal((await call(one, base + '/parts/1', { method: 'PUT', body: Uint8Array.of(1, 2, 3) })).status, 409);
});
