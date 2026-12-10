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

test('syncs preset definitions and rejects dangling assignments and deck-only fields in presets', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const settings = {
    scope: 17, studyPresetId: id,
    deckStudy: { 17: { studyPresetId: id } },
    studyPresets: { [id]: { optionLabel: '直前', reviewOrder: 'random' } },
  };
  const options = readStudyOptions(settings);
  assert.equal(validateStudyOptions(options, new Set([17])), true);
  assert.equal(validateStudyOptions({ ...options, studyPresets: {} }), false);
  const bad = { optionLabel: '直前', dailyLimitsToday: { day: 0, limits: { new: 12 } } };
  assert.equal(validateStudyOptions({ ...options, studyPresets: { [id]: bad } }), false);
  assert.deepEqual(options, { studyPresetId: id, deckStudy: settings.deckStudy, studyPresets: settings.studyPresets });
});
