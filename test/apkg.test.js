import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import initSqlite from '@sqlite.org/sqlite-wasm';
import { readApkg, unpackEntry } from '../src/apkg.js';
import { writeApkg } from '../src/apkg-export.js';
import { apkgDeckSettings } from '../src/apkg-export-settings.js';
import { deckStudyOptions } from '../src/deck-study-options.js';
import { packageMedia } from '../src/zip-media.js';
import { packageId } from '../src/package-id.js';
import { compatibleDeckSettings } from '../src/anki-deck-settings.js';
import { applyStudyReset, fsrsReviewWorkload, gradePlan, grades, orderedCards, recordDailyAnswer, recordGrade, cardSchedule, studyDayStart, studyQueue } from '../src/practice.js';

const sql = await initSqlite();
const fixture = name => readFileSync(new URL(`fixtures/${name}.apkg`, import.meta.url));
const archive = name => new Blob([fixture(name)]);
const read = name => readApkg(sql, archive(name));

test('exports changed deck settings and preserves the original settings of unrelated decks', async () => {
  for (const format of ['modern', 'legacy']) {
    const file = archive(`options-${format}`);
    const before = await readApkg(sql, file);
    const parent = [...before.decks].find(([, name]) => name === '元設定の検証')[0];
    const child = [...before.decks].find(([, name]) => name.endsWith('::直前演習'))[0];
    const settings = {
      deckStudy: { [child]: { dailyLimitOverrides: { new: 0 }, studyPresetId: 'test-preset' } },
      studyPresets: { 'test-preset': {
        optionLabel: '試験用の設定', learningSteps: [{ amount: 3, unit: 'minute' }, { amount: 2, unit: 'hour' }],
        relearnInterval: { amount: 45, unit: 'minute' }, dailyLimits: { new: 84, review: 300 },
        intervals: { good: { amount: 5, unit: 'day' }, easy: { amount: 8, unit: 'day' } },
        newSort: 'random-card', reviewOrder: 'long-interval', burySiblings: { review: true },
        maximumAnswerSeconds: 25, fsrsRetention: 0.95,
      } },
    };
    const deckSettings = apkgDeckSettings(settings, deckStudyOptions(before.decks, settings), [parent, child]);
    assert.equal(deckSettings.length, 1);
    const output = await writeApkg(sql, file, { deckSettings });
    const after = await readApkg(sql, output);
    assert.deepEqual(after.originalDeckSettings.get(parent), before.originalDeckSettings.get(parent));
    const copy = after.originalDeckSettings.get(child);
    assert.notEqual(copy.ankiPresetId, before.originalDeckSettings.get(child).ankiPresetId);
    assert.equal(copy.name, '試験用の設定');
    assert.deepEqual(copy.learn, [3, 120]);
    assert.deepEqual(copy.relearn, [45]);
    assert.equal(copy.good, 5);
    assert.equal(copy.newLimit, 9999);
    assert.equal(copy.reviewLimit, 300);
    assert.equal(copy.newSort, 'random-card');
    assert.equal(copy.reviewOrder, 'long-interval');
    assert.equal(copy.burySiblings.review, true);
    assert.equal(copy.answerTimer.maximumAnswerSeconds, 25);
    assert.ok(Math.abs(copy.fsrs.desiredRetention - 0.95) < 1e-6);
  }
});

test('exports FSRS attempts without changing the memory or next due time', async () => {
  const now = studyDayStart(Date.now()) + 8 * 3600_000;
  for (const format of ['modern', 'legacy']) {
    const file = archive(`fsrs-reference-${format}`);
    const collection = await readApkg(sql, file);
    const card = collection.cards.find(card => card.fields.Front === '新規');
    const config = { fsrsEnabled: true };
    const plan = gradePlan(config, card, undefined, 'again', now, collection.originalDeckSettings.get(card.deckId));
    const latest = recordGrade({ progress: {}, id: card.id, grade: 'again', now, card, ...plan }).progress[card.id];
    const output = await writeApkg(sql, file, { schedules: [{ id: card.id, latest, events: [{ ...latest, answerMs: 200 }],
      config: { learningSteps: [3, 30] } }] });
    const restored = (await readApkg(sql, output)).cards.find(item => item.id === card.id).original;
    assert.equal(restored.due, Math.floor(latest.due / 1000));
    assert.equal(restored.queue, 1);
    assert.equal(restored.remainingSteps, 2);
    assert.equal(restored.easeFactor, 0);
    assert.equal(restored.reps, 1);
    assert.deepEqual(restored.memoryState, {
      ...latest.fsrsMemory, desiredRetention: latest.fsrsRecall.retention, decay: latest.fsrsRecall.decay,
      lastReviewSeconds: Math.floor(now / 1000),
    });
  }
});

test('reads Anki 25.09 preset values consistently from modern and legacy exports', async () => {
  for (const style of ['modern', 'legacy']) {
    const deck = await read(`options-${style}`);
    const presets = [...deck.originalDeckSettings.values()];
    const { ankiPresetId: singleId, easyDays: singleDays, ...single } = presets.find(preset => preset.name === '一段階');
    const { ankiPresetId: multipleId, easyDays: multipleDays, ...multiple } = presets.find(preset => preset.name === '複数ステップ');
    assert.notEqual(singleId, multipleId);
    for (const weekdays of [singleDays, multipleDays]) if (weekdays) assert.deepEqual(weekdays, Array(7).fill(1));
    const burySiblings = { new: false, review: false, interday: false };
    assert.deepEqual(single, { name: '一段階', learn: [60], relearn: [60], newLimit: 17, reviewLimit: 8000, good: 6, easy: 8, initialEase: 2500, answerTimer: { showTimer: false, stopTimerOnAnswer: false, maximumAnswerSeconds: 60, secondsToShowQuestion: 2, questionAction: 1 }, newGather: 'deck', newSort: 'template', reviewMix: 'mix', interdayMix: 'mix', reviewOrder: 'due', burySiblings });
    assert.deepEqual(multiple, { name: '複数ステップ', learn: [3, 30], relearn: [10], newLimit: 123, reviewLimit: 0, good: 4, easy: 9, initialEase: 2500, answerTimer: { showTimer: true, stopTimerOnAnswer: true, maximumAnswerSeconds: 2, secondsToShowQuestion: 2.5, questionAction: 0 }, newGather: 'deck', newSort: 'template', reviewMix: 'mix', interdayMix: 'mix', reviewOrder: 'due', burySiblings });
    assert.deepEqual(compatibleDeckSettings(single), {
      intervals: { again: { amount: 60, unit: 'minute' }, good: { amount: 6, unit: 'day' }, easy: { amount: 8, unit: 'day' } },
      dailyLimits: { new: 17, review: 8000 },
      relearnInterval: { amount: 60, unit: 'minute' }, burySiblings,
      answerTimer: { showTimer: false, stopTimerOnAnswer: false, maximumAnswerSeconds: 60, secondsToShowQuestion: 0 }, newGather: 'deck', newSort: 'template', reviewMix: 'mix', interdayMix: 'mix', reviewOrder: 'due',
    });
    assert.deepEqual(compatibleDeckSettings(multiple), {
      intervals: { again: { amount: 3, unit: 'minute' }, good: { amount: 4, unit: 'day' }, easy: { amount: 9, unit: 'day' } },
      learningSteps: [{ amount: 3, unit: 'minute' }, { amount: 30, unit: 'minute' }], dailyLimits: { new: 123 },
      relearnInterval: { amount: 10, unit: 'minute' }, burySiblings,
      answerTimer: { showTimer: true, stopTimerOnAnswer: true, maximumAnswerSeconds: 2, secondsToShowQuestion: 3 }, newGather: 'deck', newSort: 'template', reviewMix: 'mix', interdayMix: 'mix', reviewOrder: 'due' });
  }
});

test('preserves FSRS settings and card memory exported by Anki 25.09 in both APKG formats', async () => {
  const { fsrs: reference } = JSON.parse(readFileSync(new URL('fixtures/anki-fsrs-reference.json', import.meta.url)));
  for (const style of ['modern', 'legacy']) {
    const collection = await read(`fsrs-reference-${style}`);
    const preset = [...collection.originalDeckSettings.values()].find(preset => preset.name === 'FSRS検証用');
    assert.equal(preset.fsrs.version, 6);
    assert.equal(preset.fsrs.weights.length, 21);
    assert.ok(Math.abs(preset.fsrs.weights[20] - 0.1542) < 1e-6);
    assert.ok(Math.abs(preset.fsrs.desiredRetention - 0.87) < 1e-6);
    assert.ok(Math.abs(preset.fsrs.deckRetention - 0.92) < 1e-6);
    assert.ok(Math.abs(preset.fsrs.historicalRetention - 0.9) < 1e-6);
    assert.equal(preset.fsrs.maximumInterval, 36500);
    assert.equal(compatibleDeckSettings(preset).fsrs, undefined);
    const newCard = collection.cards.find(card => card.fields.Front === '新規');
    assert.equal(newCard.original.memoryState, undefined);
    for (const [title, phase] of [['習得中', 'learning'], ['復習', 'review'], ['再習得中', 'relearning']]) {
      const card = collection.cards.find(card => card.fields.Front === title);
      const phaseState = reference[title].states.current.normal[phase];
      const expected = phaseState.memoryState ?? phaseState.learning.memoryState;
      const { memoryState } = card.original;
      assert.deepEqual({ stability: memoryState.stability, difficulty: memoryState.difficulty }, expected, title);
      assert.equal(memoryState.desiredRetention, 0.92);
      // Anki rounds stored card decay to three decimal places.
      assert.equal(memoryState.decay, 0.154);
      assert.ok(Number.isSafeInteger(memoryState.lastReviewSeconds));
    }
  }
});

test('matches Anki 25.09 FSRS for all grades, including the stored interval spread', async () => {
  const collection = await read('fsrs-reference-modern');
  const { fsrs } = JSON.parse(readFileSync(new URL('fixtures/anki-fsrs-reference.json', import.meta.url)));
  const now = studyDayStart(Date.now()) + 8 * 3600_000;
  for (const source of collection.cards) {
    const preset = collection.originalDeckSettings.get(source.deckId);
    const current = Object.values(fsrs[source.fields.Front].states.current.normal)[0];
    const card = { ...source, original: { ...source.original } };
    if (card.original.memoryState) {
      const date = new Date(now);
      date.setDate(date.getDate() - (current.elapsedDays ?? 0));
      card.original.memoryState = { ...card.original.memoryState, lastReviewSeconds: date.getTime() / 1000 };
    }
    for (const grade of ['again', 'hard', 'good', 'easy']) {
      const label = `${card.fields.Front} ${grade}`;
      const state = fsrs[card.fields.Front].states[grade].normal;
      const value = state.relearning?.learning ?? state.learning ?? state.review;
      const expected = value.scheduledDays ? { amount: value.scheduledDays, unit: 'day' }
        : { amount: value.scheduledSecs / 60, unit: 'minute' };
      const plan = gradePlan({ fsrsEnabled: true }, card, undefined, grade, now, preset);
      assert.deepEqual(plan.interval, expected, label);
      assert.ok(Math.abs(plan.fsrsMemory.stability - value.memoryState.stability) < 1e-4, label);
      assert.ok(Math.abs(plan.fsrsMemory.difficulty - value.memoryState.difficulty) < 1e-4, label);
      const { progress } = recordGrade({ progress: {}, id: card.id, card, grade, now, ...plan });
      const attempt = progress[card.id];
      const native = fsrs[card.fields.Front].saved[grade];
      assert.equal(attempt.fsrsReps, native.reps, label);
      if (native.seconds !== undefined) assert.equal(attempt.due, now + native.seconds * 1000, label);
      else {
        const due = new Date(studyDayStart(now));
        due.setDate(due.getDate() + native.days);
        assert.equal(attempt.due, due.getTime(), label);
      }
      assert.equal(cardSchedule(card, collection, attempt, now, now, false).learning, !state.review, label);
      assert.deepEqual(attempt.fsrsMemory, plan.fsrsMemory, label);
    }
    if (card.fields.Front === '新規') {
      const settings = { fsrsEnabled: true };
      const first = gradePlan(settings, card, undefined, 'again', now, preset);
      const { progress } = recordGrade({ progress: {}, id: card.id, card, grade: 'again', now, ...first });
      const next = gradePlan(settings, card, progress[card.id], 'hard', now, preset);
      const saved = fsrs[card.fields.Front].nextHard;
      assert.equal(next.fsrsReps, saved.reps);
      assert.equal(next.dueOffsetSeconds, saved.seconds);
    }
  }
});

test('matches Anki 25.09 FSRS review orders for both package formats', async () => {
  const reference = JSON.parse(readFileSync(new URL('fixtures/anki-fsrs-order.json', import.meta.url)));
  const now = reference.now * 1000;
  for (const style of ['modern', 'legacy']) {
    const collection = await read(`fsrs-order-${style}`);
    const cards = orderedCards(collection, undefined);
    for (const [reviewOrder, expected] of Object.entries(reference.orders)) {
      const progress = {};
      const names = [];
      for (let index = 0; index < expected.length; index++) {
        const { card } = studyQueue(cards, collection, progress, now, now, { reviewOrder, fsrsEnabled: true });
        assert.ok(card, `${style} ${reviewOrder}`);
        names.push(card.fields.Front);
        progress[card.id] = { grade: 'good', answered: now, due: now + 86400_000 };
      }
      assert.deepEqual(names, expected, `${style} ${reviewOrder}`);
    }
  }
});

test('matches Anki 25.09 FSRS load balancing within the imported preset', async () => {
  const reference = JSON.parse(readFileSync(new URL('fixtures/anki-fsrs-balance.json', import.meta.url)));
  const now = reference.now * 1000;
  for (const style of ['modern', 'legacy']) {
    const collection = await read(`fsrs-balance-${style}`);
    const card = collection.cards.find(card => card.fields.Front === '分散を調べる問題');
    const preset = collection.originalDeckSettings.get(card.deckId);
    assert.deepEqual(preset.easyDays, [1, 0.5, 1, 0, 1, 0.5, 0]);
    const shared = collection.cards.find(other => other.fields.Front.startsWith('共有の予定 '));
    const separate = collection.cards.find(other => other.fields.Front.startsWith('独立した予定 '));
    assert.equal(collection.originalDeckSettings.get(shared.deckId).ankiPresetId, preset.ankiPresetId);
    assert.notEqual(collection.originalDeckSettings.get(separate.deckId).ankiPresetId, preset.ankiPresetId);
    for (const [fsrsLoadBalance, expected] of [[true, reference.balanced], [false, reference.unbalanced]]) {
      const settings = { fsrsEnabled: true, fsrsLoadBalance, burySiblings: { review: true } };
      const workload = fsrsReviewWorkload({
        collection, cards: collection.cards, current: card, now, progress: {}, settingsForDeck: () => settings,
      });
      if (workload) {
        const sharedCount = collection.cards.filter(other =>
          collection.originalDeckSettings.get(other.deckId).ankiPresetId === preset.ankiPresetId).length;
        assert.equal([...workload.scheduled.values()].reduce((sum, day) => sum + day.count, 0), sharedCount);
        assert.ok(workload.scheduled.get(20).notes.has(card.noteId));
      } else {
        assert.equal(fsrsLoadBalance, false);
      }
      for (const [rating, expectedDays] of Object.entries(expected)) {
        const plan = gradePlan(settings, card, undefined, rating, now, preset, workload);
        assert.deepEqual(plan.interval, { amount: expectedDays, unit: 'day' }, `${style} ${rating}`);
      }
    }
  }
});

test('reconstructs missing FSRS memory and matches Anki 25.09 grades from full or partial review logs', async () => {
  const reference = JSON.parse(readFileSync(new URL('fixtures/anki-fsrs-history.json', import.meta.url)));
  const now = reference.now * 1000;
  for (const style of ['modern', 'legacy']) {
    const collection = await read(`fsrs-history-${style}`);
    const cards = new Map(collection.cards.map(card => [card.fields.Front, card]));
    assert.equal(cards.get('完全な履歴').original.fsrsHistory.reviews.length, 6);
    assert.equal(cards.get('リセット後の履歴').original.fsrsHistory.reviews.length, 3);
    assert.equal(cards.get('開始日で区切った履歴').original.fsrsHistory.reviews.length, 2);
    assert.equal(cards.get('復元に使える履歴なし').original.fsrsHistory, undefined);
    assert.equal(cards.get('保存済み記憶状態').original.fsrsHistory, undefined);
    for (const [title, states] of Object.entries(reference.cases)) {
      const card = cards.get(title);
      assert.ok(card, title);
      assert.equal(Boolean(card.original.memoryState?.lastReviewSeconds ?? card.original.lastReviewSeconds), title !== '復元に使える履歴なし');
      const preset = collection.originalDeckSettings.get(card.deckId);
      for (const rating of Object.keys(grades)) {
        const expected = states[rating].normal;
        const anki = expected.review ?? expected.relearning.learning;
        const label = `${style} ${title} ${rating}`;
        const plan = gradePlan({ fsrsEnabled: true }, card, undefined, rating, now, preset);
        assert.deepEqual(plan.interval, expected.review ? { amount: anki.scheduledDays, unit: 'day' }
          : { amount: anki.scheduledSecs / 60, unit: 'minute' }, label);
        assert.ok(Math.abs(plan.fsrsMemory.stability - anki.memoryState.stability) < 0.001, label);
        assert.ok(Math.abs(plan.fsrsMemory.difficulty - anki.memoryState.difficulty) < 0.001, label);
      }
    }
    const card = cards.get('完全な履歴');
    const [reset] = applyStudyReset([card], [card.id]);
    const preset = collection.originalDeckSettings.get(card.deckId);
    assert.equal(reset.original.fsrsHistory, undefined);
    assert.equal(reset.original.lastReviewSeconds, undefined);
    assert.ok(Math.abs(gradePlan({ fsrsEnabled: true }, reset, undefined, 'again', now, preset).fsrsMemory.stability - 0.212) < 1e-6);
  }
});

test('collects then sorts new cards in the same order as Anki 25.09, including after grading', async () => {
  const collection = await read('new-order');
  const { day, cases } = JSON.parse(readFileSync(new URL('fixtures/anki-new-order.json', import.meta.url)));
  const gatherOrders = ['deck', 'lowest', 'highest', 'random-notes', 'random-cards', 'deck-random-notes'];
  const displayOrders = ['template', 'gather-order', 'template-random', 'random-note-template', 'random-card'];
  const studyDate = new Date(collection.createdAt * 1000);
  studyDate.setDate(studyDate.getDate() + day);
  const now = studyDayStart(studyDate.getTime()) + 1000;
  const cards = orderedCards(collection, undefined);
  for (const { gather, order, cards: expected } of cases) {
    const queueOptions = { new: 4, newGather: gatherOrders[gather], newSort: displayOrders[order] };
    let daily;
    const progress = {};
    const seen = [];
    for (;;) {
      const queue = studyQueue(cards, collection, progress, now, now, queueOptions, daily);
      const card = queue.card;
      if (!card) break;
      daily = recordDailyAnswer(daily, card, undefined, now);
      progress[card.id] = { grade: 'good', answered: now, due: now + 432_000_000 };
      seen.push(card.id);
    }
    assert.deepEqual(seen, expected, `gather ${gather}, display ${order}`);
  }
});

test('prefers the real modern Anki 25.09 database to the legacy notice', async () => {
  const deck = await read('modern');
  assert.equal(deck.format, 'collection.anki21b');
  assert.equal(deck.cards.length, 3);
  assert.deepEqual(deck.cards.map(card => card.fields.Front).sort(), [
    '<h2>検証問題 1</h2>', '<h2>検証問題 2</h2>', '<h2>検証問題 3</h2>',
  ]);
  assert.equal(new Set(deck.cards.map(card => card.deckId)).size, 2);
  assert.ok(deck.cards.every(card => card.template.answer.includes('{{FrontSide}}')));
});

test('locates imported CSS without expanding media during import', async () => {
  const file = archive('modern-media');
  const deck = await readApkg(sql, file);
  assert.equal(deck.cards[0].original.flag, 1);
  assert.match(deck.cards[0].template.question, /_exam-colors\.css/);
  assert.equal(deck.media, undefined);
  assert.equal(deck.mediaIndex.get('_exam-colors.css'), '0');
  const media = packageMedia(file, deck.mediaIndex);
  try {
    const bytes = await media.read('_exam-colors.css');
    assert.match(new TextDecoder().decode(unpackEntry(bytes)), /color/);
    assert.equal(await media.read('_exam-colors.css'), bytes);
    assert.equal(await media.read('unlisted.png'), undefined);
  } finally {
    await media.close();
  }
});

test('also reads legacy JSON templates and media', async () => {
  const file = archive('legacy');
  const deck = await readApkg(sql, file);
  assert.equal(deck.cards.length, 3);
  assert.equal(deck.cards.filter(card => card.cloze).length, 2);
  assert.equal(deck.mediaIndex.size, 2);
  const media = packageMedia(file, deck.mediaIndex);
  try {
    const bytes = await media.read('roundtrip.png');
    assert.deepEqual(Array.from(bytes.subarray(0, 4)), [137, 80, 78, 71]);
  } finally {
    await media.close();
  }
});

test('streamed hashing preserves earlier saved APKG identifiers', async () => {
  const bytes = fixture('legacy');
  assert.equal(await packageId(new Blob([bytes])), createHash('sha256').update(bytes).digest('hex'));
  const example = new Uint8Array([1, 2, 3]);
  const legacy = packageMedia(undefined, undefined, new Map([['image.png', example]]));
  assert.equal(await legacy.read('image.png'), example);
  await legacy.close();
  assert.equal(await legacy.read('image.png'), undefined);
});


test('Anki 25.09 modern and legacy preset formats preserve all sibling switches', async () => {
  for (const format of ['modern', 'legacy']) {
    const collection = await read(`bury-${format}`);
    const preset = [...collection.originalDeckSettings.values()].find(item => item.name === '兄弟カード検証');
    assert.deepEqual(preset?.burySiblings, { new: true, review: true, interday: true });
    assert.deepEqual(compatibleDeckSettings(preset).burySiblings, preset.burySiblings);
  }
});


test('Anki 25.09 modern and legacy presets preserve the new/review order', async () => {
  for (const format of ['modern', 'legacy']) {
    const collection = await read(`mix-${format}`);
    const preset = [...collection.originalDeckSettings.values()].find(item => item.name === '表示順の検証');
    assert.equal(preset?.reviewMix, 'review-first');
    assert.equal(compatibleDeckSettings(preset).reviewMix, 'review-first');
  }
});
