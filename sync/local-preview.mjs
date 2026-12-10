import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { createSyncSite } from './site-worker.mjs';
import { localBucket } from './local-bucket.mjs';
import { loadSiteAssets } from './site-assets.mjs';

const sqlite = new DatabaseSync(':memory:');
const migration = new URL('./migrations/0001_progress.sql', import.meta.url);
sqlite.exec(await readFile(migration, 'utf8'));
const database = {
  prepare(sql) {
    return { bind: (...values) => ({ first: async () => sqlite.prepare(sql).get(...values) }) };
  },
};
const site = process.argv[2]
  ? (await import(pathToFileURL(process.argv[2]).href)).default
  : createSyncSite(await loadSiteAssets(), process.env.APKG_TEST_TRUSTED_ORIGIN);

const bucket = localBucket();
const fileTest = process.env.APKG_SYNC_FILE_TEST === '1';
const parts = { PUT: [], GET: [] };
const interrupted = new Set();
const testGate = process.env.APKG_SYNC_TEST_GATE === '1';
let gateWrites = false;
const waitingWrites = [];
let completedWrites = 0;

const server = createServer(async (incoming, outgoing) => {
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const url = new URL(incoming.url, origin);
    if (testGate && url.pathname === '/test/sync-writes') {
      if (incoming.method === 'POST' && url.searchParams.has('start')) gateWrites = true;
      if (incoming.method === 'POST' && url.searchParams.has('release')) waitingWrites.shift()?.();
      outgoing.writeHead(200, { 'Content-Type': 'application/json' });
      return outgoing.end(JSON.stringify({ pending: waitingWrites.length, completed: completedWrites }));
    }
    if (fileTest && url.pathname === '/test/file-parts') {
      outgoing.writeHead(200, { 'Content-Type': 'application/json' });
      return outgoing.end(JSON.stringify(parts));
    }
    const part = fileTest && ['PUT', 'GET'].includes(incoming.method) && /\/parts\/(\d+)$/.exec(url.pathname);
    if (part) {
      const index = Number(part[1]);
      if (index === 1 && !interrupted.has(incoming.method)) {
        interrupted.add(incoming.method);
        incoming.resume();
        outgoing.writeHead(502);
        return outgoing.end();
      }
      parts[incoming.method].push(index);
    }
    const gated = testGate && gateWrites && incoming.method === 'PUT' && url.pathname.startsWith('/api/sync/v1/progress/');
    if (gated) await new Promise(resolve => waitingWrites.push(resolve));
    const headers = new Headers(incoming.headers);
    const put = incoming.method === 'PUT';
    const request = new Request(url, {
      method: incoming.method, headers,
      ...(put ? { body: Readable.toWeb(incoming), duplex: 'half' } : {}),
    });
    const response = await site.fetch(request, { DB: database, APKG_FILES: bucket });
    if (gated && response.ok) completedWrites++;
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    return outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    outgoing.writeHead(500);
    outgoing.end();
  }
});

server.listen(0, '127.0.0.1', () => process.stdout.write(`http://127.0.0.1:${server.address().port}/\n`));
