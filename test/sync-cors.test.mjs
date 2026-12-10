import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSyncSite } from '../sync/site-worker.mjs';
import { appUrl, syncOrigin } from '../sync/locations.mjs';

const frontend = new URL(appUrl).origin;
const backend = createSyncSite(new Map());
const request = (method, origin, headers = {}) => new Request(syncOrigin + '/api/sync/v1/files', {
  method, headers: { Origin: origin, ...headers },
});

test('only the app origin can preflight cross-origin authenticated sync', async () => {
  const preflight = { 'Access-Control-Request-Method': 'PUT',
    'Access-Control-Request-Headers': 'authorization, content-type, x-apkg-sync-account' };
  const ok = await backend.fetch(request('OPTIONS', frontend, preflight), {});
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), frontend);
  const bad = await backend.fetch(request('OPTIONS', 'https://another.example', preflight), {});
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
  const arbitraryHeader = await backend.fetch(request('OPTIONS', frontend, { ...preflight,
    'Access-Control-Request-Headers': 'authorization, x-unrecognized',
  }), {});
  assert.equal(arbitraryHeader.status, 403);
});

test('cross-origin access still requires credentials and rejects unrelated origins', async () => {
  const env = { APKG_FILES: {} };
  const unauthorized = await backend.fetch(request('GET', frontend), env);
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.headers.get('access-control-allow-origin'), frontend);
  assert.equal(unauthorized.headers.get('cache-control'), 'private, no-store');
  const denied = await backend.fetch(request('GET', 'https://another.example'), env);
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
});
