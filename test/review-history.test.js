import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deckCardCounts, reviewPeriod } from '../src/review-history.js';

test('counts repeated ratings by date and hour in Japan, excluding future and earlier dates', () => {
  const opening = Date.parse('2026-12-02T00:00+09:00');
  const now = Date.parse('2026-12-08T15:00+09:00');
  const attempts = [
    { cardId: 1, grade: 'again', answered: opening },
    { cardId: 1, grade: 'good', answered: now },
    { cardId: 2, grade: 'hard', answered: now - 60_000 },
    { cardId: 3, grade: 'easy', answered: opening - 1 },
    { cardId: 3, grade: 'easy', answered: now + 1 },
  ];
  const week = reviewPeriod(attempts, now, 7);
  assert.equal(week.firstDayAt, opening);
  assert.equal(week.total, 3);
  assert.deepEqual(week.ratings, { again: 1, hard: 1, good: 1, easy: 0 });
  assert.deepEqual(week.daily, [1, 0, 0, 0, 0, 0, 2]);
  assert.equal(week.hourly[0], 1);
  assert.equal(week.hourly[14], 1);
  assert.equal(week.hourly[15], 1);
  assert.equal(reviewPeriod(attempts, now, 30).total, 4);
  assert.equal(reviewPeriod([], now, 90).total, 0);
});


test('counts review maturity at the 21-day scheduling boundary, including imported intervals', () => {
  const date = new Date(2026, 11, 10, 14).getTime();
  const due = new Date(2026, 11, 31, 4).getTime();
  const cards = [
    { id: 1, original: { type: 0, queue: 0 } },
    { id: 2, original: { type: 2, queue: 2, interval: 20, due: 0 } },
    { id: 3, original: { type: 2, queue: 2, interval: 21, due: 0 } },
    { id: 4, original: { type: 0, queue: 0 } },
    { id: 5, original: { type: 2, queue: -1, interval: 45, due: 0 } },
    { id: 6, original: { type: 1, queue: 1, due: date / 1000 - 30 } },
  ];
  const collection = { createdAt: date / 1000 };
  const progress = { 4: { grade: 'good', answered: date, due } };
  assert.deepEqual(deckCardCounts(cards, collection, progress, date, date, { day: new Date(2026, 11, 10, 4).getTime(), ids: [2] }),
    { total: 6, new: 1, learning: 1, suspended: 1, due: 1, young: 1, mature: 2 });
});
