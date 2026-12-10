import { readFields } from './anki-protobuf.js';
import { maxLearningSteps } from '../sync/study-options.mjs';
import { parseDailyLimit, parseInterval } from './practice.js';

const newGatherOrders = ['deck', 'lowest', 'highest', 'random-notes', 'random-cards', 'deck-random-notes'];
const newDisplayOrders = ['template', 'gather-order', 'template-random', 'random-note-template', 'random-card'];
const reviewMixes = ['mix', 'review-first', 'new-first'];
const interdayMixes = ['mix', 'after', 'before'];
const reviewOrders = {
  0: 'due', 1: 'due-then-deck', 2: 'deck-then-due', 3: 'short-interval', 4: 'long-interval',
  5: 'ease-low', 6: 'ease-high', 7: 'recall-low', 8: 'random', 9: 'added', 10: 'reverse-added', 11: 'recall-high',
};

function valuesById(rows, parse) {
  const result = new Map();
  for (const row of rows) {
    try { result.set(row.id, parse(row)); }
    catch { /* An unreadable preset has no effect on the cards in the deck. */ }
  }
  return result;
}

function numeric(fields, field) {
  const value = fields.get(field)?.at(-1);
  return typeof value === 'bigint' ? Number(value) : undefined;
}

function float32(fields, field) {
  const value = fields.get(field)?.at(-1);
  if (!(value instanceof Uint8Array) || value.byteLength !== 4) return undefined;
  return new DataView(value.buffer, value.byteOffset, value.byteLength).getFloat32(0, true);
}

function initialEaseFactor(value) {
  return Number.isFinite(value) && value >= 1300 && value <= 65535 ? Math.round(value) : 2500;
}

function validSteps(values) {
  return Array.isArray(values) ? values.filter(step => Number.isFinite(step) && step > 0) : [];
}

function steps(fields, field) {
  const values = [];
  // Learn/relearn steps are repeated float32 values in the Anki 25.09 schema.
  for (const bytes of fields.get(field) ?? []) {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength % 4 !== 0) throw new Error('Invalid deck steps');
    const buffer = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let offset = 0; offset < bytes.byteLength; offset += 4) values.push(buffer.getFloat32(offset, true));
  }
  return validSteps(values);
}

function settingsForDecks(decks, presets) {
  const result = new Map();
  for (const [deckId, { preset, newLimit, reviewLimit }] of decks) {
    const settings = presets.get(preset);
    if (settings) result.set(deckId, {
      ...settings, newLimit: newLimit ?? settings.newLimit, reviewLimit: reviewLimit ?? settings.reviewLimit,
    });
  }
  return result;
}

export function modernDeckSettings(decks, presets) {
  return settingsForDecks(valuesById(decks, row => {
    const normal = readFields(readFields(row.kind).get(1)?.[0] ?? new Uint8Array());
    return { preset: numeric(normal, 1), newLimit: numeric(normal, 7), reviewLimit: numeric(normal, 6) };
  }), valuesById(presets, row => {
    const fields = readFields(row.config);
    return {
      name: row.name, learn: steps(fields, 1), relearn: steps(fields, 2),
      newLimit: numeric(fields, 9) ?? 0, reviewLimit: numeric(fields, 10) ?? 0,
      good: numeric(fields, 18), easy: numeric(fields, 19),
      initialEase: initialEaseFactor(Math.round(float32(fields, 11) * 1000)),
      answerTimer: {
        showTimer: Boolean(numeric(fields, 25)),
        stopTimerOnAnswer: Boolean(numeric(fields, 38)),
        maximumAnswerSeconds: numeric(fields, 24) ?? 0,
        secondsToShowQuestion: float32(fields, 41) ?? 0,
        questionAction: numeric(fields, 36) ?? 0,
      },
      newGather: newGatherOrders[numeric(fields, 34) ?? 0],
      newSort: newDisplayOrders[numeric(fields, 32) ?? 0],
      reviewMix: reviewMixes[numeric(fields, 30) ?? 0],
      interdayMix: interdayMixes[numeric(fields, 31) ?? 0],
      reviewOrder: reviewOrders[numeric(fields, 33) ?? 0],
      burySiblings: { new: Boolean(numeric(fields, 27)), review: Boolean(numeric(fields, 28)), interday: Boolean(numeric(fields, 29)) },
    };
  }));
}

export function legacyDeckSettings(decks, presets) {
  return settingsForDecks(valuesById(decks, row => ({
    preset: Number(row.conf), newLimit: row.newLimit, reviewLimit: row.reviewLimit,
  })), valuesById(presets, row => ({
    name: row.name, learn: validSteps(row.new?.delays), relearn: validSteps(row.lapse?.delays),
    newLimit: row.new?.perDay, reviewLimit: row.rev?.perDay, good: row.new?.ints?.[0], easy: row.new?.ints?.[1],
    initialEase: initialEaseFactor(row.new?.initialFactor),
    answerTimer: {
      showTimer: Number.isInteger(row.timer) ? row.timer !== 0 : undefined,
      stopTimerOnAnswer: row.stopTimerOnAnswer,
      maximumAnswerSeconds: row.maxTaken,
      secondsToShowQuestion: row.secondsToShowQuestion,
      questionAction: row.questionAction ?? 0,
    },
    newGather: newGatherOrders[row.newGatherPriority ?? 0],
    newSort: newDisplayOrders[row.newSortOrder ?? 0],
    reviewMix: reviewMixes[row.newMix ?? 0],
    interdayMix: interdayMixes[row.interdayLearningMix ?? 0],
    reviewOrder: reviewOrders[row.reviewOrder ?? 0],
    burySiblings: { new: Boolean(row.new?.bury), review: Boolean(row.rev?.bury), interday: Boolean(row.buryInterdayLearning) },
  })));
}

function compatibleAnswerTimer(source = {}) {
  const result = {};
  for (const key of ['showTimer', 'stopTimerOnAnswer']) {
    if (typeof source[key] === 'boolean') result[key] = source[key];
  }
  // Anki caps every recorded answer at zero when the maximum is zero.
  // In Simulator zero on this control means an unlimited recording time.
  if (Number.isInteger(source.maximumAnswerSeconds) && source.maximumAnswerSeconds > 0 && source.maximumAnswerSeconds <= 86400) {
    result.maximumAnswerSeconds = source.maximumAnswerSeconds;
  }
  const delay = source.secondsToShowQuestion;
  if (Number.isFinite(delay) && delay >= 0 && delay <= 3600) {
    // Keep unsupported actions from revealing an answer. Round up to the
    // whole seconds accepted by the form, so answers are never shown early.
    result.secondsToShowQuestion = source.questionAction === 0 ? Math.ceil(delay) : 0;
  }
  return result;
}

function compatibleSteps(values) {
  if (values.length > maxLearningSteps) return [];
  const steps = values.map(value => value >= 1440 && value % 1440 === 0
    ? parseInterval(String(value / 1440), 'day') : parseInterval(String(value), 'minute'));
  return steps.every(Boolean) ? steps : [];
}

export function compatibleDeckSettings(preset) {
  const intervals = {};
  const steps = compatibleSteps(preset.learn);
  if (steps.length) {
    const good = parseInterval(String(preset.good), 'day');
    const easy = parseInterval(String(preset.easy), 'day');
    if (good) intervals.good = good;
    if (easy) intervals.easy = easy;
    intervals.again = steps[0];
  }

  const dailyLimits = {};
  for (const [bucket, raw] of [['new', preset.newLimit], ['review', preset.reviewLimit]]) {
    const limit = parseDailyLimit(String(raw));
    // Zero suspends new/review cards in Anki. In Simulator zero means unlimited.
    if (limit) dailyLimits[bucket] = limit;
  }
  const relearn = compatibleSteps(preset.relearn);
  return {
    intervals, dailyLimits, relearnInterval: relearn[0], burySiblings: preset.burySiblings,
    answerTimer: compatibleAnswerTimer(preset.answerTimer),
    newGather: preset.newGather, newSort: preset.newSort,
    reviewMix: preset.reviewMix, interdayMix: preset.interdayMix, reviewOrder: preset.reviewOrder,
    ...(steps.length > 1 && { learningSteps: steps }),
    ...(relearn.length > 1 && { relearningSteps: relearn }),
  };
}
