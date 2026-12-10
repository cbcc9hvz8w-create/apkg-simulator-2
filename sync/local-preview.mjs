import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { createSyncSite } from './site-worker.mjs';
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
  : createSyncSite(await loadSiteAssets());

const server = createServer(async (incoming, outgoing) => {
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const url = new URL(incoming.url, origin);
    const headers = new Headers(incoming.headers);
    // Simulate what Sites dispatch does. Never copy this test-only cookie rule into hosting.
    headers.delete('oai-authenticated-user-id');
    const account = /(?:^|;\s*)test-account=(one|two)(?:;|$)/.exec(headers.get('cookie') ?? '')?.[1];
    if (account) headers.set('oai-authenticated-user-id', account);
    const put = incoming.method === 'PUT';
    const request = new Request(url, {
      method: incoming.method, headers,
      ...(put ? { body: Readable.toWeb(incoming), duplex: 'half' } : {}),
    });
    const response = await site.fetch(request, { DB: database });
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    return outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    outgoing.writeHead(500);
    outgoing.end();
  }
});

server.listen(0, '127.0.0.1', () => process.stdout.write(`http://127.0.0.1:${server.address().port}/\n`));
