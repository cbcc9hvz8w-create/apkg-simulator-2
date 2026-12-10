import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readStudyOptions, replaceStudyOptions, validateStudyOptions } from '../sync/study-options.mjs';

test('collects only portable study options and leaves device settings when applying them', () => {
  const initial = { order: 'shuffle', orderSeed: 12, scope: 17, gamepad: {}, studyPosition: {},
    deckStudy: { 17: { order: 'original', orderSeed: undefined, intervals: { again: { amount: 45, unit: 'minute' } } } } };
  const options = readStudyOptions(initial);
  assert.deepEqual(options, { order: 'shuffle', orderSeed: 12,
    deckStudy: { 17: { order: 'original', intervals: { again: { amount: 45, unit: 'minute' } } } } });
  assert.equal(validateStudyOptions(options, new Set([17])), true);
  assert.equal(validateStudyOptions(options, new Set([19])), false);
  replaceStudyOptions(initial, { reviewMix: 'mix' });
  assert.deepEqual(initial, { reviewMix: 'mix', scope: 17, gamepad: {}, studyPosition: {} });
});
