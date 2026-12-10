import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeIndependentReviews } from '../sync/merge-progress.mjs';
import { validateSnapshot } from '../sync/snapshot.mjs';

const attempt = (grade, answered) => ({ grade, answered, due: answered + 1800000 });
const original = attempt('good', 100);
const localAnswer = attempt('again', 200);
const remoteAnswer = attempt('good', 210);
const base = {
  format: 1, progress: { 1: original }, reviews: [{ cardId: 1, reviewId: 1, ...original }],
  flags: {}, resetIds: [], hiddenToday: null, daily: { day: 0, new: [1], review: [] },
};
function withAnswer(cardId, reviewId, answer) {
  return {
    ...base, progress: { ...base.progress, [cardId]: answer },
    reviews: [...base.reviews, { cardId, reviewId, ...answer }],
    daily: { day: 0, new: [1, cardId], review: [] },
  };
}

test('merges different cards, preserves the remote IDs, and keeps both daily answers', () => {
  const local = withAnswer(2, 2, localAnswer);
  const remote = withAnswer(3, 2, remoteAnswer);
  const combined = mergeIndependentReviews(base, local, remote);
  assert.equal(validateSnapshot(combined, new Set([1, 2, 3])), true);
  assert.deepEqual(combined.progress, { 1: original, 2: localAnswer, 3: remoteAnswer });
  assert.deepEqual(combined.reviews.map(review => [review.cardId, review.reviewId]), [[1, 1], [3, 2], [2, 3]]);
  assert.deepEqual(combined.daily.new.toSorted(), [1, 2, 3]);
});

test('rejects same-card changes, earlier history deletion, or differing options or card edits', () => {
  const local = withAnswer(2, 2, localAnswer);
  const remote = withAnswer(3, 2, remoteAnswer);
  assert.equal(mergeIndependentReviews(base, local, withAnswer(2, 2, remoteAnswer)), undefined);
  assert.equal(mergeIndependentReviews(base, { ...local, reviews: local.reviews.slice(1) }, remote), undefined);
  assert.equal(mergeIndependentReviews(base, local, { ...remote, deckOptions: { reviewMix: 'mix' } }), undefined);
});

test('merges daily interday answers without forgetting which queue they came from', () => {
  const local = { ...withAnswer(2, 2, localAnswer), daily: { day: 0, new: [1], review: [2], interday: [2] } };
  const remote = { ...withAnswer(3, 2, remoteAnswer), daily: { day: 0, new: [1], review: [3], interday: [3] } };
  const combined = mergeIndependentReviews(base, local, remote);
  assert.deepEqual(combined.daily, { day: 0, new: [1], review: [2, 3], interday: [2, 3] });
  assert.equal(validateSnapshot(combined), true);
  assert.equal(validateSnapshot({ ...combined, daily: { ...combined.daily, interday: [1] } }), false);
});

test('preserves card changes when concurrent grades are merged', () => {
  const cardChanges = { edits: { 1: { Front: 'edited' } }, added: [] };
  const local = withAnswer(2, 2, localAnswer);
  const remote = withAnswer(3, 2, remoteAnswer);
  assert.equal(mergeIndependentReviews(base, local, { ...remote, cardChanges }), undefined);
  const combined = mergeIndependentReviews({ ...base, cardChanges }, { ...local, cardChanges }, { ...remote, cardChanges });
  assert.deepEqual(combined.cardChanges, cardChanges);
});
