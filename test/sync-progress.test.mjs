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
    async function request(key, body, from = origin, withOptions = false, withCards = false, steps = 0, dayLimits = 0, suspensions = false, reviewOrder = 0, interday = false, presets = false, answerTimer = false, newCardOrder = false, tagEdits = false, lapseCount = false) {
      const headers = { origin: from };
      if (key) {
        headers.Authorization = `Bearer ${key}`;
        headers['X-APKG-Sync-Account'] = await syncKeyId(key);
      }
      if (body) headers['content-type'] = 'application/json';
      return syncProgress(new Request(url + '?' + new URLSearchParams({
        deckOptions: withOptions ? '1' : '0', cards: withCards ? '1' : '0', steps: String(steps),
        dayLimits: String(dayLimits), suspensions: suspensions ? '1' : '0', reviewOrder: String(reviewOrder),
        interday: interday ? '1' : '0',
        presets: presets ? '1' : '0', answerTimer: answerTimer ? '1' : '0', newCardOrder: newCardOrder ? '1' : '0', tagEdits: tagEdits ? '1' : '0', lapseCount: lapseCount ? '1' : '0',
      }), {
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
    const deckOptions = { intervals: { again: { amount: 120, unit: 'minute' } },
      deckStudy: { 1: { reviewMix: 'review-first', dailyLimits: { new: 7 } } } };
    const configured = { ...second, deckOptions };
    assert.equal((await request(firstKey, { revision: 2, snapshot: configured }, origin, true)).status, 200);
    assert.deepEqual(await (await request(firstKey)).json(), { revision: 3, snapshot: second });
    assert.deepEqual(await (await request(firstKey, undefined, origin, true)).json(), { revision: 3, snapshot: configured });

    assert.equal((await request(firstKey, { revision: 3, snapshot: first })).status, 200);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true)).json(), {
      revision: 4, snapshot: { ...first, deckOptions },
    });
    const invalid = { ...first, deckOptions: { order: 'unknown' } };
    assert.equal((await request(firstKey, { revision: 4, snapshot: invalid }, origin, true)).status, 422);
    assert.equal((await request(firstKey, { revision: 4, snapshot: { ...first, deckOptions: {} } }, origin, true)).status, 200);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true)).json(), {
      revision: 5, snapshot: { ...first, deckOptions: {} },
    });

    const card = { id: -1, deckId: 1, position: 4, fields: { Front: '追加した問題', Back: '解答' } };
    const withChanges = {
      ...first,
      deckOptions: {},
      progress: { ...first.progress, [-1]: first.progress[42] },
      cardChanges: { edits: { 42: { Front: '編集した問題', Back: '解答' } }, added: [card] },
    };
    assert.equal((await request(firstKey, { revision: 5, snapshot: withChanges }, origin, true)).status, 426);
    const duplicate = { ...withChanges, cardChanges: { ...withChanges.cardChanges, added: [card, card] } };
    assert.equal((await request(firstKey, { revision: 5, snapshot: duplicate }, origin, true, true)).status, 422);
    const missing = { ...withChanges, cardChanges: { ...withChanges.cardChanges, added: [] } };
    assert.equal((await request(firstKey, { revision: 5, snapshot: missing }, origin, true, true)).status, 422);
    assert.deepEqual(await (await request(firstKey, { revision: 5, snapshot: withChanges }, origin, true, true)).json(), {
      revision: 6,
    });
    assert.equal((await request(firstKey, undefined, origin, true)).status, 426);
    assert.equal((await request(firstKey, { revision: 6, snapshot: first }, origin, true)).status, 426);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true, true)).json(), {
      revision: 6, snapshot: withChanges,
    });

    const stepped = {
      ...first,
      deckOptions: { learningSteps: [{ amount: 3, unit: 'minute' }, { amount: 30, unit: 'minute' }] },
      progress: { 42: { grade: 'good', answered: 1, due: 1_800_001, learningStep: 1, earlyRetry: true } },
    };
    assert.equal((await request(firstKey, { revision: 6, snapshot: stepped }, origin, true, true)).status, 426);
    assert.equal((await request(firstKey, { revision: 6, snapshot: stepped }, origin, true, true, 1)).status, 200);
    assert.equal((await request(firstKey, undefined, origin, true, true)).status, 426);
    assert.equal((await request(firstKey, { revision: 7, snapshot: first }, origin, true, true)).status, 426);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true, true, 1)).json(), {
      revision: 7, snapshot: stepped,
    });

    const relearned = {
      ...stepped,
      deckOptions: { relearningSteps: [{ amount: 2, unit: 'minute' }, { amount: 15, unit: 'minute' }] },
      progress: { 42: { ...stepped.progress[42], due: 900_001, relearning: true } },
    };
    assert.equal((await request(firstKey, { revision: 7, snapshot: relearned }, origin, true, true, 1)).status, 426);
    assert.equal((await request(firstKey, { revision: 7, snapshot: relearned }, origin, true, true, 2)).status, 200);
    assert.equal((await request(firstKey, undefined, origin, true, true, 1)).status, 426);
    assert.equal((await request(firstKey, { revision: 8, snapshot: first }, origin, true, true, 1)).status, 426);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true, true, 2)).json(), {
      revision: 8, snapshot: relearned,
    });

    const temporary = { ...first, deckOptions: { deckStudy: { 1: {
      dailyLimits: { new: 20, review: 9999 },
      dailyLimitsToday: { day: 86_400_000, limits: { new: 2, review: 0 } },
    } } } };
    assert.equal((await request(firstKey, { revision: 8, snapshot: temporary }, origin, true, true, 2)).status, 426);
    assert.equal((await request(firstKey, { revision: 8, snapshot: temporary }, origin, true, true, 2, 1)).status, 200);
    assert.equal((await request(firstKey, undefined, origin, true, true, 2)).status, 426);
    assert.equal((await request(firstKey, { revision: 9, snapshot: first }, origin, true, true, 2)).status, 426);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true, true, 2, 1)).json(), {
      revision: 9, snapshot: temporary,
    });

    const paused = { ...first, suspensions: { 42: true, 53: false } };
    assert.equal((await request(firstKey, { revision: 9, snapshot: paused }, origin, true, true, 2, 1)).status, 426);
    assert.equal((await request(firstKey, { revision: 9, snapshot: paused }, origin, true, true, 2, 1, true)).status, 200);
    assert.equal((await request(firstKey, undefined, origin, true, true, 2, 1)).status, 426);
    assert.equal((await request(firstKey, { revision: 10, snapshot: first }, origin, true, true, 2, 1)).status, 426);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true, true, 2, 1, true)).json(), {
      revision: 10, snapshot: paused,
    });

    const parentCaps = { ...first, deckOptions: { applyParentLimits: true } };
    assert.equal((await request(firstKey, { revision: 10, snapshot: parentCaps }, origin, true, true, 2, 1, true)).status, 426);
    assert.equal((await request(firstKey, { revision: 10, snapshot: parentCaps }, origin, true, true, 2, 2, true)).status, 200);
    assert.equal((await request(firstKey, undefined, origin, true, true, 2, 1, true)).status, 426);
    assert.equal((await request(firstKey, { revision: 11, snapshot: first }, origin, true, true, 2, 1, true)).status, 426);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true, true, 2, 2, true)).json(), {
      revision: 11, snapshot: parentCaps,
    });

    const sharedReview = { ...first, deckOptions: { newCardsIgnoreReviewLimit: false } };
    assert.equal((await request(firstKey, { revision: 11, snapshot: sharedReview }, origin, true, true, 2, 2, true)).status, 426);
    assert.equal((await request(firstKey, { revision: 11, snapshot: sharedReview }, origin, true, true, 2, 3, true)).status, 200);
    assert.equal((await request(firstKey, undefined, origin, true, true, 2, 2, true)).status, 426);
    assert.equal((await request(firstKey, { revision: 12, snapshot: first }, origin, true, true, 2, 2, true)).status, 426);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true, true, 2, 3, true)).json(), {
      revision: 12, snapshot: sharedReview,
    });

    const ordered = { ...first, deckOptions: { deckStudy: { 1: { reviewOrder: 'short-interval' } } } };
    assert.equal((await request(firstKey, { revision: 12, snapshot: ordered }, origin, true, true, 2, 3, true)).status, 426);
    assert.equal((await request(firstKey, { revision: 12, snapshot: ordered }, origin, true, true, 2, 3, true, 1)).status, 200);
    assert.equal((await request(firstKey, undefined, origin, true, true, 2, 3, true)).status, 426);
    assert.equal((await request(firstKey, { revision: 13, snapshot: first }, origin, true, true, 2, 3, true)).status, 426);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true, true, 2, 3, true, 1)).json(), {
      revision: 13, snapshot: ordered,
    });
    const randomized = { ...first, deckOptions: { deckStudy: { 1: { reviewOrder: 'random' } } } };
    assert.equal((await request(firstKey, { revision: 13, snapshot: randomized }, origin, true, true, 2, 3, true, 1)).status, 426);
    assert.equal((await request(firstKey, { revision: 13, snapshot: randomized }, origin, true, true, 2, 3, true, 2)).status, 200);
    assert.equal((await request(firstKey, undefined, origin, true, true, 2, 3, true, 1)).status, 426);
    assert.equal((await request(firstKey, { revision: 14, snapshot: ordered }, origin, true, true, 2, 3, true, 1)).status, 426);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true, true, 2, 3, true, 2)).json(), {
      revision: 14, snapshot: randomized,
    });
    const deckThenDue = { ...first, deckOptions: { reviewOrder: 'deck-then-due' } };
    assert.equal((await request(firstKey, { revision: 14, snapshot: deckThenDue }, origin, true, true, 2, 3, true, 2)).status, 426);
    assert.equal((await request(firstKey, { revision: 14, snapshot: deckThenDue }, origin, true, true, 2, 3, true, 3)).status, 200);
    assert.equal((await request(firstKey, undefined, origin, true, true, 2, 3, true, 2)).status, 426);
    assert.equal((await request(firstKey, { revision: 15, snapshot: randomized }, origin, true, true, 2, 3, true, 2)).status, 426);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true, true, 2, 3, true, 3)).json(), {
      revision: 15, snapshot: deckThenDue,
    });
    const interday = { ...first, deckOptions: { interdayMix: 'after' }, daily: { day: 0, new: [], review: [42], interday: [42] } };
    assert.equal((await request(firstKey, { revision: 15, snapshot: interday }, origin, true, true, 2, 3, true, 3)).status, 426);
    assert.equal((await request(firstKey, { revision: 15, snapshot: interday }, origin, true, true, 2, 3, true, 3, true)).status, 200);
    assert.equal((await request(firstKey, undefined, origin, true, true, 2, 3, true, 3)).status, 426);
    assert.equal((await request(firstKey, { revision: 16, snapshot: first }, origin, true, true, 2, 3, true, 3)).status, 426);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true, true, 2, 3, true, 3, true)).json(), {
      revision: 16, snapshot: interday,
    });
    const presetId = '11111111-1111-4111-8111-111111111111';
    const named = { ...first, deckOptions: {
      studyPresets: { [presetId]: { optionLabel: '直前' } }, deckStudy: { 1: { studyPresetId: presetId } },
    } };
    assert.equal((await request(firstKey, { revision: 16, snapshot: named }, origin, true, true, 2, 3, true, 3, true)).status, 426);
    assert.equal((await request(firstKey, { revision: 16, snapshot: named }, origin, true, true, 2, 3, true, 3, true, true)).status, 200);
    assert.equal((await request(firstKey, undefined, origin, true, true, 2, 3, true, 3, true)).status, 426);
    assert.equal((await request(firstKey, { revision: 17, snapshot: first }, origin, true, true, 2, 3, true, 3, true)).status, 426);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true, true, 2, 3, true, 3, true, true)).json(), {
      revision: 17, snapshot: named,
    });
    const overridden = { ...named, deckOptions: { ...named.deckOptions, deckStudy: {
      1: { studyPresetId: presetId, dailyLimitOverrides: { review: 20 } },
    } } };
    assert.equal((await request(firstKey, { revision: 17, snapshot: overridden }, origin, true, true, 2, 3, true, 3, true, true)).status, 426);
    assert.equal((await request(firstKey, { revision: 17, snapshot: overridden }, origin, true, true, 2, 4, true, 3, true, true)).status, 200);
    assert.equal((await request(firstKey, undefined, origin, true, true, 2, 3, true, 3, true, true)).status, 426);
    assert.equal((await request(firstKey, { revision: 18, snapshot: named }, origin, true, true, 2, 3, true, 3, true, true)).status, 426);
    assert.deepEqual(await (await request(firstKey, undefined, origin, true, true, 2, 4, true, 3, true, true)).json(), {
      revision: 18, snapshot: overridden,
    });
    const timed = {
      ...overridden,
      deckOptions: { ...overridden.deckOptions, showTimer: true, maximumAnswerSeconds: 10 },
      reviews: [{ reviewId: 1, cardId: 42, ...first.progress[42], answerMs: 7200 }],
    };
    const current = (body, timer) => request(firstKey, body, origin, true, true, 2, 4, true, 3, true, true, timer);
    assert.equal((await current({ revision: 18, snapshot: timed }, false)).status, 426);
    assert.equal((await current({ revision: 18, snapshot: timed }, true)).status, 200);
    assert.equal((await current(undefined, false)).status, 426);
    assert.equal((await current({ revision: 19, snapshot: overridden }, false)).status, 426);
    assert.deepEqual(await (await current(undefined, true)).json(), { revision: 19, snapshot: timed });
    const newOrdering = { ...timed, deckOptions: {
      ...timed.deckOptions,
      studyPresets: { [presetId]: { optionLabel: '直前', newGather: 'lowest', newSort: 'template' } },
    } };
    const orderingClient = (body, enabled) => request(firstKey, body, origin, true, true, 2, 4, true, 3, true, true, true, enabled);
    assert.equal((await orderingClient({ revision: 19, snapshot: newOrdering }, false)).status, 426);
    assert.equal((await orderingClient({ revision: 19, snapshot: newOrdering }, true)).status, 200);
    assert.equal((await orderingClient(undefined, false)).status, 426);
    assert.equal((await orderingClient({ revision: 20, snapshot: timed }, false)).status, 426);
    assert.deepEqual(await (await orderingClient(undefined, true)).json(), { revision: 20, snapshot: newOrdering });
    const advancedReview = {
      ...newOrdering,
      deckOptions: { ...newOrdering.deckOptions, reviewOrder: 'recall-low' },
      progress: { ...newOrdering.progress, 42: { ...newOrdering.progress[42], easeFactor: 2300 } },
    };
    const reviewClient = (body, version) => request(firstKey, body, origin, true, true, 2, 4, true, version, true, true, true, true);
    assert.equal((await reviewClient({ revision: 20, snapshot: advancedReview }, 3)).status, 426);
    assert.equal((await reviewClient({ revision: 20, snapshot: advancedReview }, 4)).status, 200);
    assert.equal((await reviewClient(undefined, 3)).status, 426);
    assert.equal((await reviewClient({ revision: 21, snapshot: newOrdering }, 3)).status, 426);
    assert.deepEqual(await (await reviewClient(undefined, 4)).json(), { revision: 21, snapshot: advancedReview });
    const tagged = { ...advancedReview, cardChanges: { edits: {}, added: [], tagEdits: { 42: ['国試::眼科'], 53: [] } } };
    const taggingClient = (body, enabled) => request(firstKey, body, origin, true, true, 2, 4, true, 4, true, true, true, true, enabled);
    assert.equal((await taggingClient({ revision: 21, snapshot: tagged }, false)).status, 426);
    assert.equal((await taggingClient({ revision: 21, snapshot: tagged }, true)).status, 200);
    assert.equal((await taggingClient(undefined, false)).status, 426);
    assert.equal((await taggingClient({ revision: 22, snapshot: advancedReview }, false)).status, 426);
    assert.deepEqual(await (await taggingClient(undefined, true)).json(), { revision: 22, snapshot: tagged });
    const lapsed = { ...tagged, progress: { ...tagged.progress, 42: { ...tagged.progress[42], lapses: 5 } } };
    const lapseClient = (body, enabled) => request(firstKey, body, origin, true, true, 2, 4, true, 4, true, true, true, true, true, enabled);
    assert.equal((await lapseClient({ revision: 22, snapshot: lapsed }, false)).status, 426);
    assert.equal((await lapseClient({ revision: 22, snapshot: lapsed }, true)).status, 200);
    assert.equal((await lapseClient(undefined, false)).status, 426);
    assert.equal((await lapseClient({ revision: 23, snapshot: tagged }, false)).status, 426);
    assert.deepEqual(await (await lapseClient(undefined, true)).json(), { revision: 23, snapshot: lapsed });
  } finally {
    sqlite.close();
  }
});

test('older clients cannot download or overwrite FSRS settings and saved memory', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(readFileSync(new URL('../sync/migrations/0001_progress.sql', import.meta.url), 'utf8'));
    const database = {
      prepare(sql) {
        return { bind: (...values) => ({ first: async () => sqlite.prepare(sql).get(...values) }) };
      },
    };
    const origin = 'https://example.test';
    const key = createSyncKey();
    const headers = {
      origin, Authorization: `Bearer ${key}`, 'X-APKG-Sync-Account': await syncKeyId(key),
      'content-type': 'application/json',
    };
    const path = `${origin}/api/sync/v1/progress/${'b'.repeat(64)}?deckOptions=1&cards=1&tagEdits=1&steps=2&dayLimits=4&suspensions=1&reviewOrder=4&interday=1&presets=1&answerTimer=1&newCardOrder=1&lapseCount=1`;
    const base = { format: 1, flags: {}, resetIds: [], reviews: [], daily: null, hiddenToday: null, progress: {} };
    const snapshot = {
      ...base, deckOptions: { fsrsEnabled: true, fsrsRetention: 0.92 },
      progress: { 42: { grade: 'good', answered: 1, due: 86400000, fsrsMemory: { stability: 3.5, difficulty: 5 } } },
    };
    const request = (version, input, loadBalance = false) => syncProgress(new Request(
      path + (version ? '&fsrs=' + version : '') + (loadBalance ? '&loadBalance=1' : ''), {
      method: input ? 'PUT' : 'GET', headers, body: input ? JSON.stringify(input) : undefined,
    }), database);
    assert.equal((await request(0, { revision: 0, snapshot })).status, 426);
    assert.equal((await request(1, { revision: 0, snapshot })).status, 200);
    assert.equal((await request(0)).status, 426);
    assert.equal((await request(0, { revision: 1, snapshot: base })).status, 426);
    assert.deepEqual(await (await request(1)).json(), { revision: 1, snapshot });
    const withReps = structuredClone(snapshot);
    withReps.progress[42].fsrsReps = 2;
    assert.equal((await request(1, { revision: 1, snapshot: withReps })).status, 426);
    assert.equal((await request(2, { revision: 1, snapshot: withReps })).status, 200);
    assert.equal((await request(1)).status, 426);
    assert.equal((await request(1, { revision: 2, snapshot })).status, 426);
    assert.deepEqual(await (await request(2)).json(), { revision: 2, snapshot: withReps });
    const balanced = { ...withReps, deckOptions: { ...withReps.deckOptions, fsrsLoadBalance: true } };
    assert.equal((await request(2, { revision: 2, snapshot: balanced })).status, 426);
    assert.equal((await request(2, { revision: 2, snapshot: balanced }, true)).status, 200);
    assert.equal((await request(2)).status, 426);
    assert.deepEqual(await (await request(2, undefined, true)).json(), { revision: 3, snapshot: balanced });
    const invalid = structuredClone(withReps);
    invalid.progress[42].fsrsReps = -1;
    assert.equal((await request(2, { revision: 2, snapshot: invalid })).status, 422);
  } finally {
    sqlite.close();
  }
});
