import { FSRSAlgorithm, Rating } from 'ts-fsrs';
import { balanceReviewDays } from './fsrs-load-balance.js';
import { ankiIntervalRandom, spreadLearningSeconds, spreadReviewDays } from './anki-interval-spread.js';

const ratings = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy };
const secondsPerDay = 86400;
const secondsPerUnit = { minute: 60, hour: 3600, day: secondsPerDay };
const ankiDefaultWeights = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
  1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
];
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const factor = (retention, decay) => Math.expm1(Math.log(retention) / -decay);

function modelParameters(weights = []) {
  if (weights.length === 21) return weights;
  if (weights.length === 19) return [...weights, 0, 0.5];
  if (weights.length === 17) {
    const converted = [...weights, 0, 0, 0, 0.5];
    converted[4] += 2 * weights[5];
    converted[5] = Math.log1p(3 * weights[5]) / 3;
    converted[6] += 0.5;
    if (converted.every(Number.isFinite)) return converted;
  }
  return ankiDefaultWeights;
}

function desiredRetention(preset) {
  return preset.deckRetention ?? preset.desiredRetention ?? 0.9;
}

function modelFor(preset) {
  return new FSRSAlgorithm({ w: [...modelParameters(preset.weights)], request_retention: desiredRetention(preset) });
}

function storedRecall(retention, decay) {
  return { retention: Math.round(retention * 100) / 100, decay: Math.round(decay * 1000) / 1000 };
}

export function fsrsRelativeRecall({ memory, attempt, originalPreset, retentionOverride, elapsedSeconds, fallback }) {
  if (!memory) return fallback;
  const preset = originalPreset?.fsrs ?? {};
  const recall = attempt?.fsrsMemory
    ? attempt.fsrsRecall ?? storedRecall(retentionOverride ?? desiredRetention(preset), modelParameters(preset.weights)[20])
    : { retention: memory.desiredRetention, decay: memory.decay ?? 0.5 };
  const { retention, decay } = recall;
  if (!(Number.isFinite(retention) && retention >= 0 && retention <= 1 && decay > 0)) return fallback;
  const age = Math.max(0, elapsedSeconds) / secondsPerDay;
  if (retention === 1) return -Infinity;
  const stability = Math.max(0.0001, Math.round(memory.stability * 10000) / 10000);
  const probability = Math.max(0.0001, (1 + factor(0.9, decay) * age / stability) ** -decay);
  const relative = -factor(probability, decay) / factor(Math.max(0.0001, retention), decay);
  return Number.isNaN(relative) ? -Infinity : relative;
}

function memoryFromInterval(interval, easeFactor, model, historicalRetention) {
  const w = model.parameters.w;
  const retention = clamp(historicalRetention ?? 0.9, 0.01, 0.99);
  const stability = clamp(interval * factor(0.9, w[20]) / factor(retention, w[20]), 0.001, 36500);
  const difficulty = clamp(11 - (easeFactor / 1000 - 1) /
    (Math.exp(w[8]) * stability ** -w[9] * Math.expm1((1 - retention) * w[10])), 1, 10);
  return { stability, difficulty: Number.isFinite(difficulty) ? difficulty : 10 };
}

function memoryFromHistory({ reviews, initial }, model, historicalRetention, nextDay) {
  let memory = initial ? memoryFromInterval(initial.interval, initial.easeFactor, model, historicalRetention) : null;
  if (initial && initial.easeFactor <= 1100) {
    memory.difficulty = clamp((initial.easeFactor / 1000 - 0.1) * 9 + 1, 1, 10);
  }
  const elapsed = time => Math.max(0, Math.floor((nextDay - time) / secondsPerDay));
  let previous = elapsed(reviews[0][0]);
  for (let index = initial ? 1 : 0; index < reviews.length; index++) {
    const [time, rating] = reviews[index];
    const day = elapsed(time);
    memory = nextMemory(model, memory, previous - day, rating);
    previous = day;
  }
  return memory;
}

function initialMemory(card, attempt, phase, model, historicalRetention, nextDay) {
  if (attempt?.fsrsMemory) return attempt.fsrsMemory;
  if (!attempt && card.original.memoryState) {
    const { stability, difficulty } = card.original.memoryState;
    return { stability: clamp(stability, 0.001, 36500), difficulty };
  }
  if (phase === 'new') return null;
  if (!attempt && card.original.fsrsHistory) return memoryFromHistory(card.original.fsrsHistory, model, historicalRetention, nextDay);
  const previouslyScheduled = attempt && attempt.learningStep === undefined && !attempt.earlyRetry
    ? Math.max(0, Math.round((attempt.due - attempt.answered) / (secondsPerDay * 1000))) : 0;
  const interval = previouslyScheduled || card.original.interval;
  if (!(interval > 0)) return null;
  return memoryFromInterval(interval, attempt?.easeFactor || card.original.easeFactor || 2500, model, historicalRetention);
}

function nextMemory(model, prior, elapsed, rating) {
  const memory = model.next_state(prior, elapsed, rating);
  if (!prior || elapsed !== 0 || rating !== Rating.Hard) return memory;
  // Anki 25.09 allows stability to decrease after rating Hard on the same day.
  const w = model.parameters.w;
  const stability = prior.stability * Math.exp(w[17] * (-1 + w[18])) * prior.stability ** -w[19];
  return { ...memory, stability: clamp(stability, 0.001, 36500) };
}

function stepSeconds(steps, index, grade) {
  const value = steps[index];
  if (value === undefined || grade !== 'hard' || index !== 0) return value;
  const next = steps[1];
  const hard = next === undefined ? Math.min(value * 1.5, value + secondsPerDay) : (value + next) / 2;
  return hard > secondsPerDay ? Math.round(hard / secondsPerDay) * secondsPerDay : Math.floor(hard);
}

function configuredSteps(settings, preset, relearning) {
  const multiple = relearning ? settings.relearningSteps : settings.learningSteps;
  if (multiple) return multiple.map(step => step.amount * secondsPerUnit[step.unit]);
  const single = relearning ? settings.relearnInterval : settings.intervals?.again;
  if (single) return [single.amount * secondsPerUnit[single.unit]];
  const source = relearning ? preset.relearn : preset.learn;
  return (source ?? (relearning ? [10] : [1, 10])).map(minutes => Math.floor(minutes * 60));
}

export function planFsrsGrade({ settings, originalPreset, card, attempt, grade, phase, elapsed, rollover, nextDay, previousDays, loadBalance }) {
  const modelConfig = { ...originalPreset?.fsrs };
  if (typeof settings.fsrsRetention === 'number') modelConfig.deckRetention = settings.fsrsRetention;
  const model = modelFor(modelConfig);
  const prior = initialMemory(card, attempt, phase, model, modelConfig.historicalRetention, nextDay);
  const maximum = clamp(modelConfig.maximumInterval ?? 36500, 1, 36500);
  const outcome = rating => {
    const memory = nextMemory(model, prior, elapsed, rating);
    return { memory, rawDays: memory.stability * model.interval_modifier };
  };
  const { memory: fsrsMemory, rawDays } = outcome(ratings[grade]);
  // Counts saved by earlier versions start from the imported repetitions and the known local answer.
  const fsrsReps = attempt?.fsrsReps ?? Math.min((card.original.reps ?? 0) + Number(Boolean(attempt)), 0xffffffff);
  const random = ankiIntervalRandom(card.id, fsrsReps);
  const schedule = {
    fsrsMemory, fsrsReps: Math.min(fsrsReps + 1, 0xffffffff),
    fsrsRecall: storedRecall(desiredRetention(modelConfig), model.parameters.w[20]),
  };
  const within = (days, minimum = 1) => {
    const min = Math.min(minimum, maximum);
    return balanceReviewDays(days, min, maximum, random.fraction, loadBalance)
      ?? spreadReviewDays(days, min, maximum, random.fraction);
  };

  function reviewInterval() {
    if (phase !== 'review') {
      return grade === 'easy' ? within(Math.round(rawDays), within(outcome(Rating.Good).rawDays) + 1) : within(Math.round(rawDays));
    }
    // Anki fuzzes an interval from a review failure when leaving relearning.
    if (grade === 'again') return Math.max(1, Math.round(rawDays));
    const minimum = raw => Math.round(raw) > previousDays ? previousDays + 1 : 1;
    const hardRaw = grade === 'hard' ? rawDays : outcome(Rating.Hard).rawDays;
    const hard = within(hardRaw, minimum(hardRaw));
    if (grade === 'hard') return hard;
    const goodRaw = grade === 'good' ? rawDays : outcome(Rating.Good).rawDays;
    const good = within(goodRaw, Math.max(minimum(goodRaw), hard + 1));
    return grade === 'good' ? good : within(rawDays, Math.max(minimum(rawDays), good + 1));
  }

  const relearning = phase === 'review' || phase === 'relearning';
  if (grade !== 'easy' && (phase !== 'review' || grade === 'again')) {
    const steps = configuredSteps(settings, originalPreset ?? {}, relearning);
    const importedIndex = steps.length - (card.original.remainingSteps ?? 0) % 1000;
    const index = phase === 'new' || phase === 'review' ? 0
      : clamp(attempt?.learningStep ?? importedIndex, 0, Math.max(steps.length - 1, 0));
    const step = grade === 'again' ? 0 : grade === 'good' ? index + 1 : index;
    let seconds = stepSeconds(steps, step, grade);
    const w = model.parameters.w;
    if (seconds === undefined && !steps.length && w[17] > 0 && w[18] > 0 && rawDays < 0.5) {
      seconds = Math.max(1, Math.floor(rawDays * secondsPerDay));
    }
    if (seconds !== undefined) {
      const interval = seconds >= rollover
        ? { amount: 1 + Math.floor((seconds - rollover) / secondsPerDay), unit: 'day' }
        : { amount: seconds / 60, unit: 'minute' };
      return {
        ...schedule, interval, learningStep: step, relearning,
        ...(interval.unit === 'minute' && { dueOffsetSeconds: spreadLearningSeconds(seconds, random) }),
      };
    }
  }
  return { ...schedule, interval: { amount: reviewInterval(), unit: 'day' }, relearning: false };
}
