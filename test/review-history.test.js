import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewSummary } from '../src/review-history.js';

test('review percentage counts repeated attempts, with hard excluded from correct', () => {
  const now = Date.UTC(2026, 11, 10);
  const day = 86_400_000;
  const attempts = [
    { cardId: 1, grade: 'again', answered: now - day },
    { cardId: 1, grade: 'good', answered: now },
    { cardId: 2, grade: 'hard', answered: now },
    { cardId: 3, grade: 'easy', answered: now - 30 * day },
  ];
  assert.deepEqual(reviewSummary(attempts, now), { total: 4, correct: 2, recent: 3 });
  assert.deepEqual(reviewSummary([], now), { total: 0, correct: 0, recent: 0 });
});
