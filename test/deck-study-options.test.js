import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deckStudyOptions, saveDeckStudyOptions } from '../src/deck-study-options.js';
import { gradeInterval, grades, studyQueue, recordDailyAnswer, recordGrade, orderedCards } from '../src/practice.js';

const parent = 1;
const child = 2;
const other = 3;
const grandchild = 4;
const decks = new Map([[parent, '親'], [child, '親::子'], [grandchild, '親::子::孫'], [other, 'その他']]);
const defaultIntervals = Object.fromEntries(Object.entries(grades).map(([key, value]) => [key, value.interval]));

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
