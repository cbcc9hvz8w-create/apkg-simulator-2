export const maxLearningSteps = 32;
const presetId = value => typeof value === 'string' &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);

const advancedReviewOrders = ['ease-low', 'ease-high', 'recall-low', 'recall-high', 'added', 'reverse-added'];

const optionChecks = {
  fsrsLoadBalance: value => typeof value === 'boolean',
  fsrsEnabled: value => typeof value === 'boolean',
  fsrsRetention: value => value === null || Number.isFinite(value) && value > 0 && value < 1,
  intervals: value => fields(value, ['again', 'hard', 'good', 'easy'], interval),
  learningSteps: steps,
  relearningSteps: steps,
  relearnInterval: value => value === null || interval(value),
  dailyLimits,
  dailyLimitOverrides: dailyLimits,
  dailyLimitsToday,
  applyParentLimits: value => typeof value === 'boolean',
  newCardsIgnoreReviewLimit: value => typeof value === 'boolean',
  order: value => ['original', 'shuffle'].includes(value),
  orderSeed: value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff,
  reviewMix: value => ['deck', 'mix', 'new-first', 'review-first'].includes(value),
  interdayMix: value => ['deck', 'mix', 'before', 'after'].includes(value),
  newGather: value => ['simulator', 'deck', 'deck-random-notes', 'lowest', 'highest', 'random-notes', 'random-cards'].includes(value),
  newSort: value => ['gather-order', 'template', 'template-random', 'random-note-template', 'random-card'].includes(value),
  reviewOrder: value => ['deck', 'due', 'due-then-deck', 'deck-then-due', 'short-interval', 'long-interval', 'random',
    ...advancedReviewOrders].includes(value),
  burySiblings: value => fields(value, ['new', 'review', 'interday'], checked => typeof checked === 'boolean'),
  optionLabel: value => typeof value === 'string' && value.length <= 80,
  studyPresetId: presetId,
  showTimer: value => typeof value === 'boolean',
  stopTimerOnAnswer: value => typeof value === 'boolean',
  maximumAnswerSeconds: value => Number.isInteger(value) && value >= 0 && value <= 86400,
  secondsToShowQuestion: value => Number.isInteger(value) && value >= 0 && value <= 3600,
};
export const answerTimerKeys = ['showTimer', 'stopTimerOnAnswer', 'maximumAnswerSeconds', 'secondsToShowQuestion'];

export function hasFsrsLoadBalance(options) {
  return options && [options, ...Object.values(options.deckStudy ?? {}), ...Object.values(options.studyPresets ?? {})]
    .some(setting => setting.fsrsLoadBalance !== undefined);
}

export function hasFsrsOptions(options) {
  return options && [options, ...Object.values(options.deckStudy ?? {}), ...Object.values(options.studyPresets ?? {})]
    .some(setting => setting.fsrsEnabled !== undefined || setting.fsrsRetention !== undefined);
}

export function hasNewCardOrdering(options) {
  return options && [options, ...Object.values(options.deckStudy ?? {}), ...Object.values(options.studyPresets ?? {})]
    .some(setting => setting.newGather !== undefined || setting.newSort !== undefined);
}

export function hasAnswerTimerOptions(options) {
  return options && [options, ...Object.values(options.deckStudy ?? {}), ...Object.values(options.studyPresets ?? {})]
    .some(setting => answerTimerKeys.some(key => setting[key] !== undefined));
}

const units = { minute: 1, hour: 60, day: 1440 };
const optionKeys = Object.keys(optionChecks);
const presetOptionKeys = optionKeys.filter(key =>
  !['applyParentLimits', 'newCardsIgnoreReviewLimit', 'dailyLimitsToday', 'dailyLimitOverrides', 'studyPresetId'].includes(key));
export const studyOptionKeys = [...optionKeys, 'deckStudy', 'studyPresets'];

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fields(value, keys, predicate) {
  return record(value) && Object.entries(value).every(([key, part]) => keys.includes(key) && predicate(part));
}

function dailyLimits(value) {
  return fields(value, ['new', 'review'], limit => Number.isInteger(limit) && limit >= 0 && limit <= 9999);
}

function dailyLimitsToday(value) {
  return record(value) && Object.keys(value).length === 2 && Number.isSafeInteger(value.day) &&
    value.day >= 0 && value.day <= 8_640_000_000_000_000 && dailyLimits(value.limits) && Object.keys(value.limits).length > 0;
}

export function hasTemporaryLimits(options) {
  return options?.dailyLimitsToday !== undefined ||
    Object.values(options?.deckStudy ?? {}).some(deck => deck.dailyLimitsToday !== undefined);
}

export function hasDailyLimitOverrides(options) {
  return options?.dailyLimitOverrides !== undefined ||
    Object.values(options?.deckStudy ?? {}).some(deck => deck.dailyLimitOverrides !== undefined);
}

export function reviewOrderVersion(options) {
  const orders = [options?.reviewOrder, ...Object.values(options?.deckStudy ?? {}).map(deck => deck.reviewOrder),
    ...Object.values(options?.studyPresets ?? {}).map(preset => preset.reviewOrder)];
  if (orders.some(order => advancedReviewOrders.includes(order))) return 4;
  if (orders.some(order => order === 'due-then-deck' || order === 'deck-then-due')) return 3;
  if (orders.includes('random')) return 2;
  return orders.some(order => order !== undefined) ? 1 : 0;
}

export function hasInterdayMix(options) {
  return options?.interdayMix !== undefined ||
    Object.values(options?.deckStudy ?? {}).some(deck => deck.interdayMix !== undefined);
}

function interval(value) {
  return record(value) && Object.keys(value).length === 2 && Number.isSafeInteger(value.amount) &&
    value.amount > 0 && typeof value.unit === 'string' && Object.hasOwn(units, value.unit) && value.amount * units[value.unit] <= 36500 * units.day;
}

function steps(value) {
  return value === null || Array.isArray(value) && value.length >= 2 &&
    value.length <= maxLearningSteps && value.every(interval);
}

function options(value) {
  return record(value) && Object.entries(value).every(([key, option]) =>
    Object.hasOwn(optionChecks, key) && optionChecks[key](option));
}

export function validateStudyOptions(value, allowedDecks) {
  if (!record(value)) return false;
  const { deckStudy, studyPresets, ...common } = value;
  if (studyPresets !== undefined && (!record(studyPresets) ||
    !Object.entries(studyPresets).every(([id, preset]) => presetId(id) && fields(preset, presetOptionKeys,
      part => part !== undefined) && options(preset) && preset.optionLabel?.trim()))) return false;
  const knownPreset = option => option.studyPresetId === undefined ||
    Object.hasOwn(studyPresets ?? {}, option.studyPresetId);
  return options(common) && knownPreset(common) && (deckStudy === undefined || record(deckStudy) &&
    Object.entries(deckStudy).every(([key, option]) => {
      const id = Number(key);
      return Number.isSafeInteger(id) && id > 0 && String(id) === key && (!allowedDecks || allowedDecks.has(id)) &&
        options(option) && knownPreset(option) && option.applyParentLimits === undefined &&
        option.newCardsIgnoreReviewLimit === undefined;
    }));
}

function definedOptions(source, keys) {
  if (!record(source)) return {};
  return Object.fromEntries(keys.filter(key => source[key] !== undefined).map(key => [key, source[key]]));
}

export function readStudyOptions(settings) {
  const current = definedOptions(settings, optionKeys);
  if (record(settings.deckStudy)) {
    current.deckStudy = Object.fromEntries(Object.entries(settings.deckStudy).map(([id, options]) =>
      [id, definedOptions(options, optionKeys)]));
  }
  if (record(settings.studyPresets)) {
    current.studyPresets = Object.fromEntries(Object.entries(settings.studyPresets).map(([id, options]) =>
      [id, definedOptions(options, presetOptionKeys)]));
  }
  return Object.keys(current).length ? current : undefined;
}

export function replaceStudyOptions(settings, next) {
  for (const key of studyOptionKeys) {
    if (Object.hasOwn(next, key)) settings[key] = next[key];
    else delete settings[key];
  }
}
