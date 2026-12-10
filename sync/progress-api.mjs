import { validateSnapshot } from './snapshot.mjs';
import { authorizeSync, json, readJson, trustedWriteOrigin } from './http.mjs';

const path = /^\/api\/sync\/v1\/progress\/([a-f0-9]{64})$/;
const maxBytes = 1024 * 1024;

export async function syncProgress(request, database, permittedOrigin) {
  const url = new URL(request.url);
  const accountPath = url.pathname === '/api/sync/v1/account';
  const packageId = path.exec(url.pathname)?.[1];
  if (!packageId && !accountPath) return json({ code: 'not_found' }, 404);
  const { accountId, error } = await authorizeSync(request, { requireId: !accountPath });
  if (error) return error;
  if (accountPath) return request.method === 'GET' ? json({ accountId }) : json({ code: 'method_not_allowed' }, 405);

  const withOptions = url.searchParams.get('deckOptions') === '1';
  const load = () => database.prepare(
    'SELECT revision, snapshot FROM sync_progress WHERE account_id = ? AND package_id = ?',
  ).bind(accountId, packageId).first();

  if (request.method === 'GET') {
    const row = await load();
    if (!row) return json({ revision: 0, snapshot: null });
    const snapshot = JSON.parse(row.snapshot);
    if (!withOptions) delete snapshot.deckOptions;
    return json({ revision: row.revision, snapshot });
  }
  if (request.method !== 'PUT') return json({ code: 'method_not_allowed' }, 405);
  if (!trustedWriteOrigin(request, permittedOrigin)) return json({ code: 'origin_mismatch' }, 403);
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return json({ code: 'invalid_content_type' }, 415);
  }

  let input;
  try { input = await readJson(request, maxBytes); }
  catch { return json({ code: 'invalid_json' }, 400); }
  if (!input) return json({ code: 'invalid_size_or_body' }, 413);
  const { revision, snapshot } = input;
  if (!Number.isSafeInteger(revision) || revision < 0 || !validateSnapshot(snapshot)) {
    return json({ code: 'invalid_snapshot' }, 422);
  }

  // Older versions can still update review history without dropping newer deck options.
  if (!withOptions) {
    delete snapshot.deckOptions;
    if (revision > 0) {
      const previous = await load();
      if (previous?.revision !== revision) return json({ code: 'stale_revision' }, 409);
      const { deckOptions } = JSON.parse(previous.snapshot);
      if (deckOptions) snapshot.deckOptions = deckOptions;
    }
  }
  const stored = JSON.stringify(snapshot);
  if (new TextEncoder().encode(stored).byteLength > maxBytes) return json({ code: 'invalid_size_or_body' }, 413);

  const saved = revision === 0
    ? await database.prepare(
      'INSERT INTO sync_progress (account_id, package_id, revision, snapshot) VALUES (?, ?, 1, ?) ON CONFLICT DO NOTHING RETURNING revision',
    ).bind(accountId, packageId, stored).first()
    : await database.prepare(
      'UPDATE sync_progress SET revision = revision + 1, snapshot = ? WHERE account_id = ? AND package_id = ? AND revision = ? RETURNING revision',
    ).bind(stored, accountId, packageId, revision).first();
  return saved ? json({ revision: saved.revision }) : json({ code: 'stale_revision' }, 409);
}
