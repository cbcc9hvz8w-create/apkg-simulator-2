import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewPeriod } from '../src/review-history.js';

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
