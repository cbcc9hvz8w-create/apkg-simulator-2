import { usesFsrs, usesFsrsReps, usesStepFormat, validateSnapshot } from './snapshot.mjs';
import { hasAnswerTimerOptions, hasFsrsLoadBalance, hasDailyLimitOverrides, hasInterdayMix, hasNewCardOrdering, hasTemporaryLimits, reviewOrderVersion } from './study-options.mjs';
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

  const withCards = url.searchParams.get('cards') === '1';
  const withTagEdits = withCards && url.searchParams.get('tagEdits') === '1';
  const withFsrsLoadBalance = url.searchParams.get('loadBalance') === '1';
  const withFsrsReps = url.searchParams.get('fsrs') === '2';
  const withFsrs = withFsrsReps || url.searchParams.get('fsrs') === '1';
  const withLapseCount = url.searchParams.get('lapseCount') === '1';
  const withOptions = url.searchParams.get('deckOptions') === '1';
  const steps = withOptions ? url.searchParams.get('steps') : null;
  const withRelearning = steps === '2';
  const withSuspensions = url.searchParams.get('suspensions') === '1';
  const withInterday = withOptions && url.searchParams.get('interday') === '1';
  const withPresets = withOptions && url.searchParams.get('presets') === '1';
  const withNewCardOrder = withOptions && url.searchParams.get('newCardOrder') === '1';
  const withAnswerTimer = withOptions && url.searchParams.get('answerTimer') === '1';
  const orderVersion = withOptions ? url.searchParams.get('reviewOrder') : null;
  const supportedReviewOrder = ['1', '2', '3', '4'].includes(orderVersion) ? Number(orderVersion) : 0;
  const limitVersion = withOptions ? url.searchParams.get('dayLimits') : null;
  const withDeckLimitOverrides = limitVersion === '4';
  const withSharedReviewLimit = withDeckLimitOverrides || limitVersion === '3';
  const withParentLimits = withSharedReviewLimit || limitVersion === '2';
  const withTemporaryLimits = withParentLimits || limitVersion === '1';
  const withLearning = withRelearning || steps === '1';
  const requiresUpdate = snapshot => (!withFsrsLoadBalance && hasFsrsLoadBalance(snapshot.deckOptions)) ||
    (!withFsrsReps && usesFsrsReps(snapshot)) || (!withFsrs && usesFsrs(snapshot)) || (!withCards && snapshot.cardChanges) ||
    (!withTagEdits && snapshot.cardChanges?.tagEdits !== undefined) ||
    (!withLapseCount && (Object.values(snapshot.progress).some(attempt => attempt.lapses !== undefined) ||
      snapshot.reviews.some(entry => entry.lapses !== undefined))) ||
    (!withLearning && usesStepFormat(snapshot)) || (!withRelearning && usesStepFormat(snapshot, true)) ||
    (reviewOrderVersion(snapshot.deckOptions) > supportedReviewOrder) ||
    (supportedReviewOrder < 4 && (Object.values(snapshot.progress).some(attempt => attempt.easeFactor !== undefined) ||
      snapshot.reviews.some(entry => entry.easeFactor !== undefined))) ||
    (!withInterday && (hasInterdayMix(snapshot.deckOptions) || snapshot.daily?.interday?.length)) ||
    (!withPresets && snapshot.deckOptions?.studyPresets !== undefined) ||
    (!withNewCardOrder && hasNewCardOrdering(snapshot.deckOptions)) ||
    (!withAnswerTimer && (hasAnswerTimerOptions(snapshot.deckOptions) || snapshot.reviews.some(entry => entry.answerMs !== undefined))) ||
    (!withTemporaryLimits && hasTemporaryLimits(snapshot.deckOptions)) ||
    (!withDeckLimitOverrides && hasDailyLimitOverrides(snapshot.deckOptions)) ||
    (!withSharedReviewLimit && snapshot.deckOptions?.newCardsIgnoreReviewLimit !== undefined) ||
    (!withParentLimits && snapshot.deckOptions?.applyParentLimits !== undefined) || (!withSuspensions && snapshot.suspensions !== undefined);
  const load = () => database.prepare(
    'SELECT revision, snapshot FROM sync_progress WHERE account_id = ? AND package_id = ?',
  ).bind(accountId, packageId).first();

  if (request.method === 'GET') {
    const row = await load();
    if (!row) return json({ revision: 0, snapshot: null });
    const snapshot = JSON.parse(row.snapshot);
    if (requiresUpdate(snapshot)) return json({ code: 'client_update_required' }, 426);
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

  // Older clients must not overwrite features they cannot restore.
  if (requiresUpdate(snapshot)) return json({ code: 'client_update_required' }, 426);
  if (!withOptions) delete snapshot.deckOptions;
  if (revision > 0 && (!withCards || !withTagEdits || !withLapseCount || !withFsrsLoadBalance || !withFsrsReps || !withOptions || !withRelearning || !withDeckLimitOverrides ||
      !withSuspensions || !withInterday || !withPresets || !withAnswerTimer || !withNewCardOrder || supportedReviewOrder < 4)) {
    const previous = await load();
    if (previous?.revision !== revision) return json({ code: 'stale_revision' }, 409);
    const stored = JSON.parse(previous.snapshot);
    if (requiresUpdate(stored)) return json({ code: 'client_update_required' }, 426);
    if (!withOptions && stored.deckOptions) snapshot.deckOptions = stored.deckOptions;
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
