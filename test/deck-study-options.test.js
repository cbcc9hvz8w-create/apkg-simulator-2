import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deckStudyOptions, duplicateDeckStudyPreset, saveDeckLimitEdits, saveDeckStudyOptions, saveSingleDailyLimit, selectDeckStudyPreset } from '../src/deck-study-options.js';
import { gradeInterval, grades, studyQueue, studyDayStart, recordDailyAnswer, recordGrade, orderedCards } from '../src/practice.js';

const parent = 1;
const child = 2;
const other = 3;
const grandchild = 4;
const decks = new Map([[parent, '親'], [child, '親::子'], [grandchild, '親::子::孫'], [other, 'その他']]);
const defaultIntervals = Object.fromEntries(Object.entries(grades).map(([key, value]) => [key, value.interval]));

test('a single visible root supplies review order unless the whole collection has its own order', () => {
  const settings = { deckStudy: { [parent]: { reviewOrder: 'recall-low', fsrsEnabled: true },
    [child]: { reviewOrder: 'ease-low' } } };
  const cards = [{ deckId: child }, { deckId: grandchild }];
  const options = deckStudyOptions(decks, settings);
  assert.equal(options.forReviewScope(undefined, cards).reviewOrder, 'recall-low');
  assert.equal(options.forReviewScope(undefined, cards).fsrsEnabled, true);
  assert.equal(options.forReviewScope(child, cards).reviewOrder, 'ease-low');
  assert.equal(options.forReviewScope(undefined, [...cards, { deckId: other }]).reviewOrder, undefined);
  const explicit = deckStudyOptions(decks, { ...settings, reviewOrder: 'due' });
  assert.equal(explicit.forReviewScope(undefined, cards).reviewOrder, 'due');
});

test('saving one temporary limit preserves the other limit and replaces expired values', () => {
  const day = studyDayStart(new Date(2026, 11, 10, 13).getTime());
  const initial = { deckStudy: { [child]: { dailyLimits: { new: 8 },
    dailyLimitsToday: { day, limits: { new: 2, review: 5 } } } } };
  const cleared = saveSingleDailyLimit(initial, child, { kind: 'today', bucket: 'new', amount: null, day });
  assert.deepEqual(cleared.deckStudy[child], {
    dailyLimits: { new: 8 }, dailyLimitsToday: { day, limits: { review: 5 } },
  });
  const later = saveSingleDailyLimit(initial, child, {
    kind: 'today', bucket: 'review', amount: 0, day: day + 86_400_000,
  });
  assert.deepEqual(later.deckStudy[child].dailyLimitsToday.limits, { review: 0 });
});

test('daily limit tabs layer a shared preset, a local override, and a temporary cap', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const day = studyDayStart(new Date(2026, 11, 10, 13).getTime());
  const initial = { deckStudy: { [child]: {
    dailyLimits: { new: 8 }, dailyLimitsToday: { day, limits: { new: 1 } },
  } } };
  const current = deckStudyOptions(decks, initial).forDeck(child);
  const copy = duplicateDeckStudyPreset(initial, child, id, current, '共通');
  const shared = selectDeckStudyPreset(copy, other, id);
  const updated = saveDeckLimitEdits(shared, child, id, { preset: { new: 7 }, deck: { new: 3 } });
  const options = deckStudyOptions(decks, updated);
  assert.equal(options.limitSources(child).preset.new, 7);
  assert.equal(options.limitSources(child).deck.new, 3);
  assert.equal(options.limitsForDeck(child, day).new, 1);
  assert.equal(options.limitsForDeck(child, day + 86_400_000).new, 3);
  assert.equal(options.limitsForDeck(other, day).new, 7);
  assert.equal(options.limitsInScope(parent).get(child)[0].daily.new, 3);
  const cleared = saveDeckLimitEdits(updated, child, id, { preset: {}, deck: { new: null } });
  assert.equal(deckStudyOptions(decks, cleared).forDeck(child).dailyLimits.new, 7);
  const detached = selectDeckStudyPreset(cleared, child, undefined);
  assert.equal(deckStudyOptions(decks, detached).forDeck(child).dailyLimits.new, 8);
});

test('a named copy shares ordinary settings without sharing temporary caps or replacing individual settings', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const temporary = { day: 86_400_000, limits: { new: 4 } };
  const initial = { deckStudy: { [child]: { dailyLimits: { new: 8 }, dailyLimitsToday: temporary } } };
  const initialOptions = deckStudyOptions(decks, initial);
  const copy = duplicateDeckStudyPreset(initial, child, id, initialOptions.forDeck(child), '共通');
  const shared = selectDeckStudyPreset(copy, other, id);
  const interval = { amount: 8, unit: 'day' };
  const edited = saveDeckStudyOptions(shared, other, {
    ...deckStudyOptions(decks, shared).forDeck(other),
    intervals: { ...defaultIntervals, good: interval }, dailyLimits: { new: 6, review: 9999 }, optionLabel: '直前',
  }, initialOptions.inherited(other));
  let options = deckStudyOptions(decks, edited);
  assert.equal(options.forDeck(child).optionLabel, '直前');
  assert.deepEqual(gradeInterval(options.forDeck(child), 'good'), interval);
  assert.deepEqual(gradeInterval(options.forDeck(grandchild), 'good'), interval);
  assert.deepEqual(options.limitsInScope(parent).get(child), [
    { deck: child, daily: { new: 6, review: 9999 }, temporary },
  ]);
  assert.deepEqual(options.todayForDeck(child), temporary);
  assert.equal(options.todayForDeck(other), undefined);
  options = deckStudyOptions(decks, selectDeckStudyPreset(edited, child, undefined));
  assert.deepEqual(options.forDeck(child).dailyLimits, { new: 8 });
  assert.deepEqual(gradeInterval(options.forDeck(other), 'good'), interval);
});

test('deck options inherit by field, and saving a child leaves the parent and other decks alone', () => {
  const root = { intervals: defaultIntervals, dailyLimits: { new: 9999, review: 9999 } };
  const again = { amount: 60, unit: 'minute' };
  const inherited = deckStudyOptions(decks, root).inherited(child);
  const saved = saveDeckStudyOptions(root, child, {
    intervals: { ...defaultIntervals, again }, dailyLimits: { new: 1, review: 9999 }, order: 'original',
  }, inherited);
  assert.deepEqual(saved.deckStudy, { [child]: { intervals: { again }, dailyLimits: { new: 1 } } });
  const parentGood = { amount: 15, unit: 'day' };
  const parentOptions = { intervals: { good: parentGood }, dailyLimits: { review: 500 } };
  const options = deckStudyOptions(decks, { ...saved, deckStudy: { ...saved.deckStudy, [parent]: parentOptions } });
  assert.deepEqual(gradeInterval(options.forDeck(parent), 'again'), defaultIntervals.again);
  assert.deepEqual(gradeInterval(options.forDeck(grandchild), 'again'), again);
  assert.deepEqual(gradeInterval(options.forDeck(grandchild), 'good'), parentGood);
  assert.deepEqual(options.forDeck(grandchild).dailyLimits, { new: 1, review: 500 });
  assert.deepEqual(options.forDeck(other).dailyLimits, root.dailyLimits);
});

test('a child limit counts descendants and stops only that branch when studying the parent', () => {
  const options = deckStudyOptions(decks, { deckStudy: { [child]: { dailyLimits: { new: 1 } } } });
  const now = new Date(2026, 11, 10, 12).getTime();
  const initial = [[11, grandchild], [12, child], [13, parent], [14, other]].map(([id, deckId]) =>
    ({ id, deckId, original: { type: 0, queue: 0, due: id } }));
  const collection = { decks, cards: initial };
  const sameBranch = orderedCards(collection, parent);
  const done = recordGrade({ progress: {}, id: 11, grade: 'again', now, interval: defaultIntervals.again }).progress;
  const daily = recordDailyAnswer(undefined, initial[0], undefined, now);
  const full = studyQueue(sameBranch, collection, done, now, now, {}, daily, options.limitsInScope(parent));
  assert.equal(full.card.id, 13);
  assert.ok(full.capReached);
  const outside = orderedCards(collection, other);
  const independent = studyQueue(outside, collection, done, now, now, { new: 1 }, daily, options.limitsInScope(other));
  assert.equal(independent.card.id, 14);
  assert.equal(independent.capReached, false);
});


test('a child may use its own Again delay instead of its inherited relearning interval', () => {
  const relearnInterval = { amount: 12, unit: 'minute' };
  const root = { relearnInterval };
  const next = { intervals: defaultIntervals, dailyLimits: { new: 9999, review: 9999 }, order: 'original', relearnInterval: null };
  const saved = saveDeckStudyOptions(root, child, next, root);
  const options = deckStudyOptions(decks, saved);
  assert.deepEqual(gradeInterval(options.forDeck(parent), 'again', true), relearnInterval);
  assert.deepEqual(gradeInterval(options.forDeck(grandchild), 'again', true), defaultIntervals.again);
});

test('study order respects a subdeck override inside the parent and its descendants', () => {
  const collection = {
    decks,
    cards: [parent, child, other, grandchild, child, parent, grandchild, child].map((deckId, index) => ({
      id: index + 1, deckId, original: { due: index + 1 },
    })),
  };
  const selectedIds = (scope, settings) => {
    const options = deckStudyOptions(decks, settings);
    return orderedCards(collection, scope, options.forDeck(scope), options.ordersInScope(scope)).map(card => card.id);
  };

  assert.deepEqual(selectedIds(parent, {}), [1, 2, 4, 5, 6, 7, 8]);
  const shuffleChild = { deckStudy: { [child]: { order: 'shuffle', orderSeed: 13 } } };
  const childOrder = selectedIds(child, shuffleChild);
  assert.notDeepEqual(childOrder, [2, 4, 5, 7, 8]);
  assert.deepEqual(selectedIds(parent, shuffleChild), [1, ...childOrder.slice(0, 3), 6, ...childOrder.slice(3)]);
  const shuffleParent = { order: 'shuffle', orderSeed: 13, deckStudy: { [child]: { order: 'original' } } };
  const shuffled = selectedIds(parent, shuffleParent);
  assert.deepEqual(shuffled.filter(id => id !== 1 && id !== 6), [2, 4, 5, 7, 8]);
});

test('temporary subdeck limits replace their normal value only for the current study day', () => {
  const now = new Date(2026, 11, 10, 23).getTime();
  const rollover = new Date(2026, 11, 11, 4).getTime();
  const settings = {
    dailyLimits: { new: 9999, review: 9999 },
    deckStudy: { [child]: {
      dailyLimits: { new: 3, review: 2 },
      dailyLimitsToday: { day: studyDayStart(now), limits: { new: 1, review: 0 } },
    } },
  };
  const options = deckStudyOptions(decks, settings);
  assert.deepEqual(options.limitsForDeck(child, studyDayStart(now)), { new: 1, review: 0 });
  assert.deepEqual(options.limitsForDeck(child, studyDayStart(rollover)), { new: 3, review: 2 });
  assert.deepEqual(options.limitsForDeck(grandchild, studyDayStart(now)), { new: 3, review: 2 });
  const cards = [grandchild, child, parent].map((deckId, index) => ({
    id: index + 1, deckId, original: { type: 0, queue: 0, due: index + 1 },
  }));
  const collection = { decks, cards };
  const daily = recordDailyAnswer(undefined, cards[0], undefined, now);
  const { progress } = recordGrade({ progress: {}, id: 1, grade: 'good', now, interval: defaultIntervals.good });
  const perDeck = options.limitsInScope(parent);
  assert.equal(studyQueue(cards, collection, progress, now, now, {}, daily, perDeck).card.id, 3);
  assert.equal(studyQueue(cards, collection, progress, rollover, now, {}, daily, perDeck).card.id, 2);
});

test('a child can count sibling answers against the parent without using the child’s own slots', () => {
  const sibling = 5;
  const family = new Map([...decks, [sibling, '親::別の子']]);
  const now = new Date(2026, 11, 10, 12).getTime();
  const collection = {
    decks: family,
    cards: [sibling, child, grandchild, other].map((deckId, index) =>
      ({ id: index + 1, deckId, original: { type: 0, queue: 0, due: index + 1 } })),
  };
  const scope = orderedCards(collection, child);
  const relatedDecks = new Map(collection.cards.map(card => [card.id, card.deckId]));
  const daily = { day: studyDayStart(now), new: [1, 4], review: [] };
  const evaluate = (parentLimit, applyParentLimits) => {
    const options = deckStudyOptions(family, {
      applyParentLimits,
      deckStudy: { [parent]: { dailyLimits: { new: parentLimit } }, [child]: { dailyLimits: { new: 1 } } },
    });
    const limits = { ...options.limitsForDeck(child, daily.day), relatedDecks };
    return studyQueue(scope, collection, {}, now, now, limits, daily, options.limitsInScope(child), undefined, true);
  };
  assert.equal(evaluate(1, false).card.id, 2);
  assert.equal(evaluate(1, true).card, undefined);
  assert.equal(evaluate(1, true).capReached, true);
  assert.equal(evaluate(2, true).available.new, 1);
  assert.equal(evaluate(2, true).card.id, 2);
});
