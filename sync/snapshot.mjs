import { validateCardChanges } from './card-changes.mjs';
import { hasFsrsOptions, maxLearningSteps, validateStudyOptions } from './study-options.mjs';

const grades = new Set(['again', 'hard', 'good', 'easy']);
const cardId = value => Number.isSafeInteger(value) && value !== 0;
const time = value => Number.isSafeInteger(value) && value >= 0 && value <= 8_640_000_000_000_000;
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const ids = value => Array.isArray(value) && value.every(cardId);
const validMemory = value => record(value) && Object.keys(value).length === 2 &&
  Number.isFinite(value.stability) && value.stability >= 0.001 && value.stability <= 36500 &&
  Number.isFinite(value.difficulty) && value.difficulty >= 1 && value.difficulty <= 10;
const validRecall = value => record(value) && Object.keys(value).length === 2 &&
  Number.isFinite(value.retention) && value.retention >= 0 && value.retention <= 1 &&
  Number.isFinite(value.decay) && value.decay > 0;
const answer = value => record(value) && grades.has(value.grade) && time(value.answered) && time(value.due) &&
  (value.earlyRetry === undefined || typeof value.earlyRetry === 'boolean') &&
  (value.lapses === undefined || Number.isInteger(value.lapses) && value.lapses >= 0 && value.lapses <= 0xffffffff) &&
  (value.fsrsMemory === undefined || validMemory(value.fsrsMemory)) &&
  (value.fsrsRecall === undefined || value.fsrsMemory !== undefined && validRecall(value.fsrsRecall)) &&
  (value.fsrsReps === undefined || Number.isInteger(value.fsrsReps) && value.fsrsReps >= 0 && value.fsrsReps <= 0xffffffff) &&
  (value.easeFactor === undefined || Number.isInteger(value.easeFactor) && value.easeFactor >= 1300 && value.easeFactor <= 65535) &&
  (value.relearning === undefined || typeof value.relearning === 'boolean') &&
  (value.learningStep === undefined || Number.isInteger(value.learningStep) && value.learningStep >= 0 &&
    value.learningStep < maxLearningSteps && value.grade !== 'easy');

export function usesFsrs(snapshot) {
  return hasFsrsOptions(snapshot.deckOptions) ||
    Object.values(snapshot.progress).some(attempt => attempt.fsrsMemory !== undefined) ||
    snapshot.reviews.some(entry => entry.fsrsMemory !== undefined);
}

export function usesFsrsReps(snapshot) {
  return Object.values(snapshot.progress).some(attempt => attempt.fsrsReps !== undefined) ||
    snapshot.reviews.some(entry => entry.fsrsReps !== undefined);
}

export function usesStepFormat(snapshot, relearning = false) {
  const key = relearning ? 'relearningSteps' : 'learningSteps';
  const options = snapshot.deckOptions;
  const isStep = attempt => attempt.learningStep !== undefined && Boolean(attempt.relearning) === relearning;
  return options?.[key] !== undefined ||
    Object.values(options?.deckStudy ?? {}).some(deck => deck[key] !== undefined) ||
    Object.values(snapshot.progress).some(isStep) || snapshot.reviews.some(isStep);
}

export function validateSnapshot(value, allowedCards, allowedDecks) {
  if (!record(value) || value.format !== 1 || !record(value.progress) ||
      !record(value.flags) || !ids(value.resetIds) || !Array.isArray(value.reviews) ||
      (value.deckOptions !== undefined && !validateStudyOptions(value.deckOptions, allowedDecks))) return false;
  const changes = value.cardChanges;
  if (changes !== undefined && !validateCardChanges(changes, allowedCards, allowedDecks)) return false;
  const added = new Set(changes?.added.map(card => card.id) ?? []);
  const known = id => cardId(id) && (id < 0 ? added.has(id) : !allowedCards || allowedCards.has(id));
  const knownList = list => ids(list) && list.every(known);
  const validSuspensions = value.suspensions === undefined || (record(value.suspensions) &&
    Object.entries(value.suspensions).every(([id, suspended]) => String(Number(id)) === id && known(Number(id)) &&
      typeof suspended === 'boolean'));
  function validDaily(daily) {
    if (daily === null) return true;
    if (!record(daily) || !time(daily.day) || !knownList(daily.new) || !knownList(daily.review)) return false;
    if (daily.interday === undefined) return true;
    const reviewed = new Set(daily.review);
    return knownList(daily.interday) && daily.interday.every(id => reviewed.has(id));
  }
  const validHidden = value.hiddenToday === null || (record(value.hiddenToday) && time(value.hiddenToday.day) &&
    knownList(value.hiddenToday.ids));
  if (!validSuspensions || !validDaily(value.daily) || !validHidden || !knownList(value.resetIds)) return false;

  const reviewIds = new Set();
  for (const entry of value.reviews) {
    if (!answer(entry) || (entry.answerMs !== undefined &&
        (!Number.isSafeInteger(entry.answerMs) || entry.answerMs < 0)) || !known(entry.cardId) || !Number.isSafeInteger(entry.reviewId) ||
        entry.reviewId < 1 || entry.reviewId >= Number.MAX_SAFE_INTEGER - 1 || reviewIds.has(entry.reviewId)) return false;
    reviewIds.add(entry.reviewId);
  }
  return Object.entries(value.progress).every(([id, attempt]) => String(Number(id)) === id && known(Number(id)) && answer(attempt)) &&
    Object.entries(value.flags).every(([id, flag]) => String(Number(id)) === id && known(Number(id)) &&
      Number.isInteger(flag) && flag >= 0 && flag <= 7);
}

export function hasProgress(snapshot) {
  return Boolean(Object.keys(snapshot.progress).length || Object.keys(snapshot.flags).length || Object.keys(snapshot.suspensions ?? {}).length ||
    snapshot.reviews.length || snapshot.resetIds.length || snapshot.daily?.new.length ||
    snapshot.daily?.review.length || snapshot.hiddenToday?.ids.length);
}
