import { loadBalanceDays } from './fsrs-load-balance.js';
import { fsrsRelativeRecall, planFsrsGrade } from './fsrs.js';
import { maxLearningSteps } from '../sync/study-options.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const IMPORTED_LEARN_AHEAD = 20 * MINUTE;
const durations = { minute: MINUTE, hour: HOUR, day: DAY };
const defaultEaseFactor = 2500;
const reviewEaseChanges = { again: -200, hard: -150, good: 0, easy: 150 };
const intervalUnits = { m: 'minute', h: 'hour', d: 'day' };
export const dailyBuckets = ['new', 'review'];
export const siblingQueues = ['new', 'review', 'interday'];
export const defaultDailyLimit = 9999;

export const grades = {
  again: { label: '不正解', interval: { amount: 30, unit: 'minute' } },
  hard: { label: '難しい', interval: { amount: 45, unit: 'minute' } },
  good: { label: '正解', interval: { amount: 5, unit: 'day' } },
  easy: { label: '簡単', interval: { amount: 7, unit: 'day' } },
};

export function gradeInterval(settings, grade, relearning = false) {
  if (grade === 'again' && relearning && settings.relearnInterval) return settings.relearnInterval;
  return settings.intervals?.[grade] ?? grades[grade].interval;
}

export function parseInterval(text, selectedUnit) {
  const match = /^(\d+(?:\.\d+)?)(?:\s*([mhd]))?$/i.exec(text.normalize('NFKC').trim());
  if (!match) return undefined;
  let unit = match[2] ? intervalUnits[match[2].toLowerCase()] : selectedUnit;
  let amount = Number(match[1]);
  if (unit === 'hour' && !Number.isInteger(amount)) {
    const minutes = Math.round(amount * 60);
    if (minutes / 60 !== amount) return undefined;
    amount = minutes;
    unit = 'minute';
  }
  if (!Object.hasOwn(durations, unit) || !Number.isSafeInteger(amount)) return undefined;
  const delay = amount * durations[unit];
  if (delay < MINUTE || delay > 36_500 * DAY) return undefined;
  return { amount, unit };
}

export function parseLearningSteps(text, unit) {
  const entries = text.normalize('NFKC').trim().split(/\s+(?=\d)/u);
  if (entries.length === 1) {
    const interval = parseInterval(entries[0], unit);
    return interval && { interval };
  }
  if (entries.length > maxLearningSteps) return undefined;
  const steps = entries.map(entry => parseInterval(entry, unit));
  return steps.every(Boolean) ? { interval: steps[0], steps } : undefined;
}

export function formatLearningSteps(steps) {
  const suffix = { minute: 'm', hour: 'h', day: 'd' };
  return steps.map(({ amount, unit }) => amount + suffix[unit]).join(' ');
}

export function formatInterval({ amount, unit }) {
  if (unit === 'day') return `${amount}日後`;
  if (unit === 'hour') return `${amount}時間後`;
  if (amount >= 60) return `${Number((amount / 60).toFixed(2))}時間後`;
  return `${Math.round(amount)}分後`;
}

function advanceCalendarDay(timestamp, dayCount) {
  const date = new Date(timestamp);
  date.setDate(date.getDate() + dayCount);
  return date.getTime();
}

export function studyDayStart(now) {
  const date = new Date(now);
  date.setHours(4, 0, 0, 0);
  if (date.getTime() > now) date.setDate(date.getDate() - 1);
  return date.getTime();
}

export function gradePlan(settings, card, attempt, grade, now, originalPreset, loadBalance) {
  if (settings.fsrsEnabled) {
    const phase = !attempt && card.original.type === 0 ? 'new'
      : isRetry(card, attempt) ? usesRelearnInterval(card, attempt) ? 'relearning' : 'learning' : 'review';
    const lastReview = attempt?.answered ??
      (card.original.memoryState?.lastReviewSeconds ?? card.original.lastReviewSeconds ?? 0) * 1000;
    const nextDay = advanceCalendarDay(studyDayStart(now), 1);
    const elapsed = lastReview ? Math.max(0, Math.floor((nextDay - lastReview) / DAY)) : 0;
    return planFsrsGrade({ settings, originalPreset, card, attempt, grade, phase, elapsed,
      rollover: (nextDay - now) / 1000, nextDay: nextDay / 1000,
      previousDays: Math.round(scheduledReviewInterval(card, attempt) / DAY), loadBalance,
    });
  }
  const relearning = usesRelearnInterval(card, attempt);
  const fallback = { interval: gradeInterval(settings, grade, relearning), relearning };
  const steps = relearning ? settings.relearningSteps : settings.learningSteps;
  const continuing = isRetry(card, attempt);
  if (!steps || grade === 'easy' || (relearning && !continuing && grade !== 'again')) return fallback;

  const remaining = card.original.remainingSteps;
  const importedIndex = !attempt && continuing && remaining > 0 ? steps.length - (remaining % 1000) : 0;
  const index = Math.min(steps.length - 1, Math.max(0, attempt ? attempt.learningStep ?? 0 : importedIndex));
  const learningStep = grade === 'again' ? 0 : grade === 'good' ? index + 1 : index;
  const step = steps[learningStep];
  if (!step) return fallback;
  let delay = step.amount * durations[step.unit];
  if (grade === 'hard' && index === 0) {
    delay = (delay + steps[1].amount * durations[steps[1].unit]) / 2;
    if (delay > DAY) delay = Math.round(delay / DAY) * DAY;
  }
  const rollover = advanceCalendarDay(studyDayStart(now), 1) - now;
  const interval = delay >= rollover
    ? { amount: 1 + Math.floor((delay - rollover) / DAY), unit: 'day' }
    : { amount: delay / MINUTE, unit: 'minute' };
  return { interval, learningStep, relearning };
}

export function fsrsReviewWorkload({ collection, cards, current, now, progress, settingsForDeck }) {
  const options = settingsForDeck(current.deckId);
  if (!options.fsrsEnabled || !options.fsrsLoadBalance) return undefined;
  const day = studyDayStart(now);
  const created = studyDayStart(collection.createdAt * 1000);
  const todayIndex = Math.round((day - created) / DAY);
  const group = deckId => {
    const presetId = settingsForDeck(deckId).studyPresetId;
    const ankiId = collection.originalDeckSettings?.get(deckId)?.ankiPresetId;
    return presetId ? `simulator:${presetId}` : ankiId !== undefined ? `anki:${ankiId}` : `deck:${deckId}`;
  };
  const target = group(current.deckId);
  const groups = new Map();
  const scheduled = new Map();
  for (const card of cards) {
    const attempt = progress[card.id];
    if (attempt && earlyRetry(attempt)) continue;
    const offset = attempt ? Math.round((studyDayStart(attempt.due) - day) / DAY) : card.original.due - todayIndex;
    if (!Number.isInteger(offset) || offset < 0 || offset >= loadBalanceDays) continue;
    if (!groups.has(card.deckId)) groups.set(card.deckId, group(card.deckId));
    if (groups.get(card.deckId) !== target) continue;
    if (!scheduled.has(offset)) scheduled.set(offset, { count: 0, notes: new Set() });
    const entry = scheduled.get(offset);
    entry.count++;
    entry.notes.add(card.noteId);
  }
  if (!scheduled.size) return undefined;
  const preset = collection.originalDeckSettings?.get(current.deckId);
  return {
    scheduled,
    weekdays: Array.from({ length: loadBalanceDays }, (_, offset) =>
      (new Date(advanceCalendarDay(day, offset)).getDay() + 6) % 7),
    sibling: options.burySiblings?.review ? current.noteId : undefined,
    easyDays: preset?.easyDays,
  };
}

export function hiddenForToday(record, now) {
  return record?.day === studyDayStart(now) ? record.ids : [];
}

export function hideForToday(record, id, now) {
  const ids = hiddenForToday(record, now);
  return { day: studyDayStart(now), ids: ids.includes(id) ? ids : [...ids, id] };
}

export function restoreHidden(record, selected) {
  if (!record) return undefined;
  const ids = record.ids.filter(id => !selected.has(id));
  return ids.length ? { day: record.day, ids } : undefined;
}

function cardEase(card, attempt, initialEase = defaultEaseFactor) {
  if (attempt?.easeFactor !== undefined) return attempt.easeFactor;
  if (card.original.type === 0) return attempt && !isRetry(card, attempt) ? initialEase : 0;
  return card.original.easeFactor ?? initialEase;
}

export function recordGrade({ progress, id, grade, now, interval, learning = false, relearning = false, learningStep, card, initialEase, fsrsMemory, fsrsReps, fsrsRecall, dueOffsetSeconds }) {
  const delay = Math.round(interval.amount * durations[interval.unit]);
  const due = interval.unit === 'day'
    ? advanceCalendarDay(studyDayStart(now), interval.amount)
    : dueOffsetSeconds === undefined ? now + delay : Math.floor(now / 1000) * 1000 + dueOffsetSeconds * 1000;
  const retry = fsrsMemory ? learningStep !== undefined : learningStep !== undefined || grade === 'again' || (grade === 'hard' && learning);
  const earlyRetry = delay < DAY && retry;
  const previousReps = progress[id]?.fsrsReps;
  const retainedReps = fsrsReps ?? (previousReps === undefined ? undefined : Math.min(previousReps + 1, 0xffffffff));
  const attempt = { grade, answered: now, due, earlyRetry,
    ...(fsrsMemory && { fsrsMemory }), ...(fsrsRecall && { fsrsRecall }), ...(retainedReps !== undefined && { fsrsReps: retainedReps }),
  };
  if (learningStep !== undefined) attempt.learningStep = learningStep;
  if (relearning && (learningStep !== undefined || grade === 'again' || earlyRetry)) attempt.relearning = true;
  if (card) {
    const prior = progress[id];
    const previousEase = cardEase(card, prior, initialEase) || initialEase || defaultEaseFactor;
    const inReview = prior ? !isRetry(card, prior) : card.original.type === 2;
    if (inReview && grade === 'again') {
      attempt.lapses = Math.min(0xffffffff, (prior?.lapses ?? card.original.lapses ?? 0) + 1);
    } else if (prior?.lapses !== undefined) attempt.lapses = prior.lapses;
    if (inReview) attempt.easeFactor = Math.min(65535, Math.max(1300, previousEase + reviewEaseChanges[grade]));
    else if (relearning || !isRetry(card, attempt)) attempt.easeFactor = previousEase;
  }
  return {
    progress: { ...progress, [id]: attempt },
    undo: { id, previous: progress[id] },
  };
}

export function undoGrade(progress, undo) {
  const restored = { ...progress };
  if (undo.previous) restored[undo.id] = undo.previous;
  else delete restored[undo.id];
  return restored;
}

function isNew(card, progress) {
  return !progress[card.id] && card.original.type === 0;
}

function importedSchedule(card) {
  const { due, originalDue, originalDeckId } = card.original;
  return originalDeckId && originalDue > 0 ? originalDue : due;
}

function isIntradayLearning(card, scheduled) {
  // Anki stores Unix seconds for intraday learning even when the card is buried.
  return card.original.queue === 1 || (isRetry(card) && scheduled > 1_000_000_000);
}

function importedDue(card, collection, scheduled, intraday) {
  if (card.original.type === 0) return 0;
  return intraday ? scheduled * 1000 : advanceCalendarDay(collection.createdAt * 1000, scheduled);
}

export function dailyState(daily, now) {
  const day = studyDayStart(now);
  return daily?.day === day ? daily : { day, new: [], review: [] };
}

function studyBucket(card, attempt, countInterday = false) {
  if (!isRetry(card, attempt)) return !attempt && card.original.type === 0 ? 'new' : 'review';
  const intraday = attempt ? earlyRetry(attempt) : isIntradayLearning(card, importedSchedule(card));
  return countInterday && !intraday ? 'review' : undefined;
}

export function recordDailyAnswer(daily, card, attempt, now, { sharedReviewLimit = false, trackInterday = false } = {}) {
  const current = dailyState(daily, now);
  const bucket = studyBucket(card, attempt, sharedReviewLimit || trackInterday);
  if (!bucket || current.new.includes(card.id) || current.review.includes(card.id)) return current;
  const next = { ...current, [bucket]: [...current[bucket], card.id] };
  if (trackInterday && isRetry(card, attempt)) next.interday = [...(current.interday ?? []), card.id];
  return next;
}

export function parseDailyLimit(value) {
  const text = value.normalize('NFKC').trim();
  const count = Number(text);
  return /^\d+$/.test(text) && Number.isInteger(count) && count <= defaultDailyLimit ? count : undefined;
}

function canShow(card, importedAt, now) {
  const { queue } = card.original;
  if (queue === -1) return false;
  if (queue === -2 || queue === -3) return !importedAt || studyDayStart(now) > studyDayStart(importedAt);
  return true;
}

export function cardsInScope(collection, scope) {
  const name = collection.decks.get(scope);
  return collection.cards.filter(card =>
    !name || card.deckId === scope || collection.decks.get(card.deckId)?.startsWith(name + '::'));
}

function shuffleCards(cards, orderSeed) {
  let seed = orderSeed >>> 0;
  for (let index = cards.length - 1; index > 0; index--) {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    const other = Math.floor(seed / 4_294_967_296 * (index + 1));
    [cards[index], cards[other]] = [cards[other], cards[index]];
  }
}

export function orderedCards(collection, scope, settings = {}, subdeckOrders = new Map()) {
  const cards = cardsInScope(collection, scope)
    .sort((left, right) => left.original.due - right.original.due || left.id - right.id);
  const groups = new Map();
  for (const card of cards) {
    const options = subdeckOrders.get(card.deckId);
    if (!options) continue;
    if (!groups.has(options)) groups.set(options, { cards: [], used: 0 });
    groups.get(options).cards.push(card);
  }

  if (settings.order === 'shuffle') shuffleCards(cards, settings.orderSeed);
  if (groups.size === 0) return cards;

  // Keep each subdeck's positions in the parent queue, but fill those
  // positions in the order chosen for that subdeck.
  for (const [options, group] of groups) {
    if (options.order === 'shuffle') shuffleCards(group.cards, options.orderSeed);
  }
  return cards.map(card => {
    const group = groups.get(subdeckOrders.get(card.deckId));
    return group ? group.cards[group.used++] : card;
  });
}

function earlyRetry(progress) {
  if (progress?.learningStep !== undefined || progress?.grade === 'hard') return progress.earlyRetry === true;
  return progress?.grade === 'again' &&
    (progress.earlyRetry ?? progress.due - progress.answered < DAY);
}

function isRetry(card, attempt) {
  if (attempt?.fsrsMemory) return attempt.learningStep !== undefined;
  if (attempt) return attempt.learningStep !== undefined || attempt.grade === 'again' || earlyRetry(attempt);
  return card.original.type === 1 || card.original.type === 3;
}

function buryQueue(card, attempt) {
  if (isRetry(card, attempt)) {
    const intraday = attempt ? earlyRetry(attempt) : isIntradayLearning(card, importedSchedule(card));
    return intraday ? 'intraday' : 'interday';
  }
  return !attempt && card.original.type === 0 ? 'new' : 'review';
}

export function burySiblings({ cards, current, progress, hiddenToday, now, importedAt, options }) {
  if (current.noteId === undefined || !siblingQueues.some(queue => options?.[queue])) return [];
  const priority = ['intraday', 'interday', 'review', 'new'];
  const currentQueue = priority.indexOf(buryQueue(current, progress[current.id]));
  const hidden = new Set(hiddenForToday(hiddenToday, now));
  const ids = [];
  for (const card of cards) {
    if (card.id === current.id || card.noteId !== current.noteId || hidden.has(card.id) || !canShow(card, importedAt, now)) continue;
    const queue = buryQueue(card, progress[card.id]);
    if (options[queue] && priority.indexOf(queue) >= currentQueue) ids.push(card.id);
  }
  return ids;
}

export function usesRelearnInterval(card, attempt) {
  if (attempt && !isRetry(card, attempt)) return true;
  return attempt?.relearning ?? (card.original.type === 2 || card.original.type === 3);
}

function scheduling(card, collection, attempt) {
  const scheduled = importedSchedule(card);
  const intraday = attempt ? earlyRetry(attempt) : isIntradayLearning(card, scheduled);
  const due = attempt?.due ?? importedDue(card, collection, scheduled, intraday);
  return { due, intraday };
}

function fnvPair(first, second) {
  // Use the little-endian i64 encoding consumed by Anki's FNV-1a hash.
  let hash = 0xcbf29ce484222325n;
  for (const number of [first, second]) {
    let value = BigInt(number);
    for (let index = 0; index < 8; index++) {
      hash = BigInt.asUintN(64, (hash ^ (value & 0xffn)) * 0x100000001b3n);
      value >>= 8n;
    }
  }
  return hash;
}

function tieKey(review) {
  return review.tieKey ??= BigInt.asIntN(64, fnvPair(review.card.id, review.modifiedAt));
}

export function scheduledReviewInterval(card, attempt) {
  if (!attempt) return Math.max(0, card.original.interval ?? 0) * DAY;
  const { due, answered } = attempt;
  // Calendar-day steps start at the study-day boundary, including across DST.
  return Math.max(0, due === studyDayStart(due)
    ? Math.round((due - studyDayStart(answered)) / DAY) * DAY : due - answered);
}

function orderDueReviews(cards, collection, progress, importedAt, now, hidden, { reviewOrder: order, fsrsEnabled, fsrsRetention }) {
  if (!order || order === 'deck') return cards;
  const sortByRecall = order === 'recall-low' || order === 'recall-high';
  const sortByDifficulty = fsrsEnabled && (order === 'ease-low' || order === 'ease-high');
  const sortByInterval = sortByRecall || order === 'short-interval' || order === 'long-interval';
  const day = sortByRecall ? studyDayStart(now) : 0;
  const reviews = [];
  const learning = [];
  for (const [index, card] of cards.entries()) {
    if (hidden.has(card.id) || !canShow(card, importedAt, now)) continue;
    const attempt = progress[card.id];
    if (!attempt && card.original.type === 0) continue;
    const { due, intraday } = scheduling(card, collection, attempt);
    if (intraday || due > now) continue;
    const interval = scheduledReviewInterval(card, sortByInterval ? attempt : undefined);
    const modifiedAt = attempt ? Math.floor(attempt.answered / 1000) : card.original.modifiedAt;
    const overdueDays = sortByRecall ? Math.round((day - studyDayStart(due)) / DAY) : 0;
    // Anki's SM-2 order compares relative overdue time. SQLite sorts NULL
    // first when the interval is zero, which can occur on a learning card.
    let recall = interval > 0 ? -(1 + (overdueDays + 0.001) / (interval / DAY)) : -Infinity;
    const memory = attempt ? attempt.fsrsMemory : card.original.memoryState;
    if (sortByRecall && fsrsEnabled) {
      const elapsedDays = Math.max(0, overdueDays + interval / DAY);
      const lastReview = attempt?.answered ?? (memory?.lastReviewSeconds ?? card.original.lastReviewSeconds ?? 0) * 1000;
      recall = fsrsRelativeRecall({
        memory, attempt, originalPreset: collection.originalDeckSettings?.get(card.deckId), retentionOverride: fsrsRetention,
        elapsedSeconds: lastReview ? Math.floor(now / 1000) - Math.floor(lastReview / 1000) : elapsedDays * DAY / 1000,
        fallback: -(elapsedDays + 0.001) / Math.max(interval / DAY, 1),
      });
    }
    (isRetry(card, attempt) ? learning : reviews).push({
      index, card, due, interval, ease: cardEase(card, attempt), recall,
      difficulty: memory ? Math.round(memory.difficulty * 1000) / 1000 : -Infinity, modifiedAt: modifiedAt ?? 0,
    });
  }
  const ordered = cards.slice();
  const byDue = (a, b) => a.due - b.due;
  const byDeck = deckReviewComparator(collection.decks);
  const byNote = (a, b) => (a.card.noteId ?? a.card.id) - (b.card.noteId ?? b.card.id);
  const byTemplate = (a, b) => (a.card.ordinal ?? 0) - (b.card.ordinal ?? 0);
  const byOrder = {
    due: byDue,
    'due-then-deck': (a, b) => byDue(a, b) || byDeck(a, b),
    'deck-then-due': (a, b) => byDeck(a, b) || byDue(a, b),
    'short-interval': (a, b) => a.interval - b.interval,
    'long-interval': (a, b) => b.interval - a.interval,
    'ease-low': sortByDifficulty ? (a, b) => b.difficulty - a.difficulty : (a, b) => a.ease - b.ease,
    'ease-high': sortByDifficulty ? (a, b) => a.difficulty - b.difficulty : (a, b) => b.ease - a.ease,
    'recall-low': (a, b) => a.recall - b.recall,
    'recall-high': (a, b) => b.recall - a.recall,
    added: (a, b) => byNote(a, b) || byTemplate(a, b),
    'reverse-added': (a, b) => byNote(b, a) || byTemplate(a, b),
  }[order];
  const compare = (a, b) => {
    const primary = byOrder?.(a, b);
    if (primary) return primary;
    const left = tieKey(a);
    const right = tieKey(b);
    if (left === right) return a.card.id - b.card.id;
    return left < right ? -1 : 1;
  };
  for (const group of [learning, reviews]) {
    const sorted = group.slice().sort(compare);
    group.forEach(({ index }, position) => { ordered[index] = sorted[position].card; });
  }
  return ordered;
}

function deckReviewComparator(decks) {
  const names = new Map();
  function name(id) {
    if (!names.has(id)) {
      // Anki stores the hierarchy separator as U+001F and orders deck names lexically.
      names.set(id, (decks.get(id) ?? '').replaceAll('::', '\x1f').toLowerCase());
    }
    return names.get(id);
  }
  return (left, right) => {
    const a = name(left.card.deckId);
    const b = name(right.card.deckId);
    return a < b ? -1 : a > b ? 1 : 0;
  };
}

export function cardSchedule(card, collection, attempt, importedAt, now, hidden) {
  const newCard = !attempt && card.original.type === 0;
  const learning = isRetry(card, attempt);
  const suspended = card.original.queue === -1;
  const buried = !suspended && (hidden || !canShow(card, importedAt, now));
  const { due } = scheduling(card, collection, attempt);
  const interval = attempt ? Math.max(0, attempt.due - attempt.answered) : Math.max(0, card.original.interval ?? 0) * DAY;
  const easeFactor = cardEase(card, attempt) || undefined;
  const lapses = attempt?.lapses ?? card.original.lapses ?? 0;
  return { newCard, learning, suspended, buried, due, interval, easeFactor, lapses };
}

export function dailyLimitsOnDay(limits, temporary, day) {
  return temporary && temporary.day === day ? { ...limits, ...temporary.limits } : limits;
}

function dailyLimitCheck(cards, today, limits, perDeck, reserve = false) {
  if (!reserve && !today.new.length && !today.review.length) return () => false;
  const deckByCard = new Map(cards.map(card => [card.id, card.deckId]));
  const sharedReviewLimit = limits.newCardsIgnoreReviewLimit === false;
  const limitsReached = {};
  const introduced = new Set();
  for (const bucket of dailyBuckets) {
    let total = 0;
    const counts = new Map();
    for (const id of today[bucket]) {
      const inScope = deckByCard.has(id);
      const deckId = inScope ? deckByCard.get(id) : limits.relatedDecks?.get(id);
      if (deckId === undefined) continue;
      if (inScope) {
        total++;
        introduced.add(id);
      }
      for (const { deck } of perDeck?.get(deckId) ?? []) counts.set(deck, (counts.get(deck) ?? 0) + 1);
    }
    limitsReached[bucket] = { counts, total, rootLimit: limits[bucket] ?? defaultDailyLimit };
  }
  function limitReached(kind, constraints) {
    const budget = limitsReached[kind];
    const extra = sharedReviewLimit && kind === 'review' ? limitsReached.new : undefined;
    if (budget.rootLimit > 0 && budget.total + (extra?.total ?? 0) >= budget.rootLimit) return true;
    return constraints.some(({ deck, daily, temporary }) => {
      const limit = (temporary?.day === today.day ? temporary.limits[kind] : undefined) ?? daily?.[kind];
      const used = (budget.counts.get(deck) ?? 0) + (extra?.counts.get(deck) ?? 0);
      return limit > 0 && used >= limit;
    });
  }

  return (card, bucket) => {
    if (!bucket || introduced.has(card.id)) return false;
    const usage = limitsReached[bucket];
    const constraints = perDeck?.get(card.deckId) ?? [];
    const blocked = limitReached(bucket, constraints) ||
      (sharedReviewLimit && bucket === 'new' && limitReached('review', constraints));
    if (!blocked && reserve) {
      usage.total++;
      for (const { deck } of constraints) usage.counts.set(deck, (usage.counts.get(deck) ?? 0) + 1);
    }
    return blocked;
  };
}

function orderedNewCards(candidates, collection, day, gather, order, reserve) {
  const firstDay = studyDayStart(collection.createdAt * 1000);
  const daysElapsed = Math.max(0, Math.round((day - firstDay) / DAY)) || 0;
  const gatherSalt = Math.imul(daysElapsed, 2_654_435_761) >>> 0;
  const byDeck = deckReviewComparator(collection.decks);
  const byPosition = (a, b) => importedSchedule(a.card) - importedSchedule(b.card);
  const byTemplate = (a, b) => a.card.ordinal - b.card.ordinal;
  const byId = (a, b) => a.card.id - b.card.id;
  const byHash = (a, b) => a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0;
  const noteId = card => card.noteId ?? card.id;
  const entries = candidates.map(card => ({ card }));
  const gatherByNote = gather === 'random-notes' || gather === 'deck-random-notes';
  if (gatherByNote || gather === 'random-cards') {
    for (const entry of entries) {
      const key = gatherByNote ? noteId(entry.card) : entry.card.id;
      entry.hash = BigInt.asIntN(64, fnvPair(key, gatherSalt));
    }
  }
  const gatherCompare = {
    deck: (a, b) => byDeck(a, b) || byPosition(a, b) || byTemplate(a, b),
    'deck-random-notes': (a, b) => byDeck(a, b) || byHash(a, b) || byTemplate(a, b),
    lowest: (a, b) => byPosition(a, b) || byTemplate(a, b),
    highest: (a, b) => byPosition(b, a) || byTemplate(a, b),
    'random-notes': (a, b) => byHash(a, b) || byTemplate(a, b),
    'random-cards': byHash,
  }[gather];
  if (gatherCompare) entries.sort((a, b) => gatherCompare(a, b) || byId(a, b));
  const collected = entries.filter(({ card }) => !reserve(card, 'new'));

  if (order === 'template') collected.sort(byTemplate);
  else if (order === 'template-random' || order === 'random-note-template' || order === 'random-card') {
    const groupNotes = order === 'random-note-template';
    for (const entry of collected) {
      const key = groupNotes ? noteId(entry.card) : entry.card.id;
      entry.hash = fnvPair(key, daysElapsed);
    }
    const compare = order === 'template-random' ? (a, b) => byTemplate(a, b) || byHash(a, b)
      : groupNotes ? (a, b) => byHash(a, b) || byTemplate(a, b) : byHash;
    collected.sort(compare);
  }
  return collected.map(({ card }) => card);
}

export function studyQueue(cards, collection, progress, now, importedAt, queueOptions = {}, daily, perDeck, hiddenToday, countToday = false, limitCards = cards) {
  const today = dailyState(daily, now);
  const nextDay = advanceCalendarDay(today.day, 1);
  const reviewMix = queueOptions.reviewMix ?? 'deck';
  const interdayMix = queueOptions.interdayMix ?? 'deck';
  const sharedReviewLimit = queueOptions.newCardsIgnoreReviewLimit === false;
  const { newGather, newSort } = queueOptions;
  const customNewOrder = Boolean(newGather && newGather !== 'simulator' || newSort && newSort !== 'gather-order');
  const gatherDayLearning = sharedReviewLimit || interdayMix !== 'deck';
  const isBlocked = dailyLimitCheck(limitCards, today, queueOptions, perDeck);
  const isProjectedBlocked = customNewOrder || gatherDayLearning || countToday || reviewMix === 'mix'
    ? dailyLimitCheck(limitCards, today, queueOptions, perDeck, true) : undefined;
  const available = { new: 0, review: 0 };
  const hidden = new Set(hiddenForToday(hiddenToday, now));
  cards = orderDueReviews(cards, collection, progress, importedAt, now, hidden, queueOptions);
  let hiddenCount = 0;
  let newCount = 0;
  let retryCount = 0;
  let correctCount = 0;
  let capReached = false;
  let dueCard;
  let dueNew;
  let dueReview;
  let dueRegularReview;
  let dueInterday;
  let dueInterdayCount = 0;
  let dueRetryCard;
  let dueRetryAt = Infinity;
  let earlyCard;
  let retryAt = Infinity;
  let laterRetryCard;
  let laterRetryAt = Infinity;
  let nextDue = Infinity;

  const gatheredReviews = new Set();
  if (gatherDayLearning) {
    const dayLearning = [];
    const reviews = [];
    for (const card of cards) {
      if (!canShow(card, importedAt, now) || hidden.has(card.id)) continue;
      const attempt = progress[card.id];
      if (studyBucket(card, attempt, true) !== 'review' || scheduling(card, collection, attempt).due > now) continue;
      (isRetry(card, attempt) ? dayLearning : reviews).push(card);
    }
    // Anki gathers day learning and reviews before new cards, even when
    // the display order later places the available new cards first.
    for (const group of [dayLearning, reviews]) {
      for (const card of group) if (!isProjectedBlocked(card, 'review')) gatheredReviews.add(card.id);
    }
  }

  const gatheredNew = new Set();
  if (customNewOrder) {
    const eligible = cards.filter(card => isNew(card, progress) && canShow(card, importedAt, now) && !hidden.has(card.id));
    const ordered = orderedNewCards(eligible, collection, today.day, newGather, newSort, isProjectedBlocked);
    for (const card of ordered) gatheredNew.add(card.id);
    let index = 0;
    cards = cards.map(card => gatheredNew.has(card.id) ? ordered[index++] : card);
  }

  for (const card of cards) {
    if (!canShow(card, importedAt, now)) {
      if (card.original.queue !== -1) nextDue = Math.min(nextDue, nextDay);
      continue;
    }
    const attempt = progress[card.id];
    const retrying = isRetry(card, attempt);
    if ((attempt?.grade === 'good' || attempt?.grade === 'easy') && !retrying) correctCount++;
    if (hidden.has(card.id)) {
      hiddenCount++;
      nextDue = Math.min(nextDue, nextDay);
      continue;
    }
    const { due, intraday } = scheduling(card, collection, attempt);
    if (isNew(card, progress)) newCount++;
    if (retrying) retryCount++;
    const bucket = studyBucket(card, attempt, gatherDayLearning);
    const usesProjectedLimit = bucket === 'review' && gatherDayLearning || bucket === 'new' && (sharedReviewLimit || customNewOrder);
    let blocked;
    if (due <= now && usesProjectedLimit) {
      if (bucket === 'review') blocked = !gatheredReviews.has(card.id);
      else blocked = customNewOrder ? !gatheredNew.has(card.id) : isProjectedBlocked(card, bucket);
    } else blocked = isBlocked(card, bucket);
    if (blocked) {
      if (due <= now) capReached = true;
      nextDue = Math.min(nextDue, Math.max(nextDay, due));
    } else if (due <= now) {
      if (isProjectedBlocked && bucket && !retrying && (usesProjectedLimit || !isProjectedBlocked(card, bucket))) {
        available[bucket]++;
      }
      if (intraday && due < dueRetryAt) {
        dueRetryAt = due;
        dueRetryCard = card;
      }
      dueCard ??= card;
      if (bucket === 'new') dueNew ??= card;
      else if (!intraday) {
        dueReview ??= card;
        if (retrying) {
          dueInterday ??= card;
          dueInterdayCount++;
        } else dueRegularReview ??= card;
      }
    } else {
      // Imported cards use Anki's default learn-ahead window. Local short retries
      // remain available after other cards run out, for last-minute practice.
      const availableAt = !intraday ? due : attempt ? now : due - IMPORTED_LEARN_AHEAD;
      nextDue = Math.min(nextDue, availableAt > now ? availableAt : due);
      if (availableAt <= now && due < retryAt) {
        retryAt = due;
        earlyCard = card;
      } else if (intraday && availableAt > now && due < laterRetryAt) {
        laterRetryAt = due;
        laterRetryCard = card;
      }
    }
  }
  const ids = interdayMix === 'mix' || reviewMix === 'mix' ? new Set(cards.map(card => card.id)) : undefined;
  const seenReview = ids ? today.review.filter(id => ids.has(id)).length : 0;
  let reviewNext = dueReview;
  if (interdayMix === 'before') reviewNext = dueInterday ?? dueRegularReview;
  else if (interdayMix === 'after') reviewNext = dueRegularReview ?? dueInterday;
  else if (interdayMix === 'mix' && dueRegularReview && dueInterday) {
    const seenInterday = today.interday?.filter(id => ids.has(id)).length ?? 0;
    const seenRegular = seenReview - seenInterday;
    const interdayPosition = (seenInterday + 1) / (seenInterday + dueInterdayCount + 1);
    const regularPosition = (seenRegular + 1) / (seenRegular + available.review + 1);
    reviewNext = interdayPosition < regularPosition ? dueInterday : dueRegularReview;
  }
  let next = dueCard === dueReview ? reviewNext : dueCard;
  if (reviewMix === 'new-first') next = dueNew ?? reviewNext;
  else if (reviewMix === 'review-first') next = reviewNext ?? dueNew;
  else if (reviewMix === 'mix' && dueNew && reviewNext) {
    const seenNew = today.new.filter(id => ids.has(id)).length;
    // Compare how far each group has progressed so the mix survives reopening the deck.
    const newPosition = (seenNew + 1) / (seenNew + available.new + 1);
    const reviewPosition = (seenReview + 1) / (seenReview + available.review + dueInterdayCount + 1);
    next = newPosition < reviewPosition ? dueNew : reviewNext;
  }
  // When the deck is otherwise exhausted, allow even an imported short
  // learning card whose Anki learn-ahead window has not opened yet.
  return {
    card: dueRetryCard ?? next ?? earlyCard ?? laterRetryCard,
    newCount, retryCount, correctCount, nextDue, capReached, hiddenCount, available,
  };
}

export function cardKind(card, progress) {
  if (!card) return undefined;
  if (isNew(card, progress)) return 'new';
  if (isRetry(card, progress[card.id])) return 'retry';
  return undefined;
}

export function isRemainingNew(card, progress) {
  return card.original.queue !== -1 && isNew(card, progress);
}

export function remainingNewCount(cards, progress) {
  return cards.filter(card => isRemainingNew(card, progress)).length;
}

function resumedQueue(card) {
  if (card.original.type === 0) return 0;
  if (isRetry(card)) return isIntradayLearning(card, importedSchedule(card)) ? 1 : 3;
  return 2;
}

export function applyCardSuspensions(cards, suspensions) {
  if (!suspensions) return cards;
  return cards.map(card => {
    const suspended = suspensions[card.id];
    if (suspended === undefined || suspended === (card.original.queue === -1)) return card;
    return { ...card, original: { ...card.original, queue: suspended ? -1 : resumedQueue(card) } };
  });
}

export function setCardSuspensions(current, cards, selected, suspended) {
  const result = { ...current };
  for (const card of cards) {
    if (!selected.has(card.id)) continue;
    if (suspended === (card.original.queue === -1)) delete result[card.id];
    else result[card.id] = suspended;
  }
  return Object.keys(result).length ? result : undefined;
}

export function applyStudyReset(cards, resetIds) {
  if (!resetIds?.length) return cards;
  const reset = new Set(resetIds);
  return cards.map(card => reset.has(card.id)
    ? {
      ...card,
      original: {
        ...card.original, type: 0, queue: 0, reps: 0, lapses: 0,
        due: card.original.type === 0 ? card.original.due : card.id,
        memoryState: undefined, fsrsHistory: undefined, lastReviewSeconds: undefined,
      },
    }
    : card);
}

export function resetStudy(state, cards) {
  const selected = new Set(cards.map(card => card.id));
  const progress = { ...state.progress };
  for (const id of selected) delete progress[id];
  const daily = state.daily && {
    ...state.daily,
    new: state.daily.new.filter(id => !selected.has(id)),
    review: state.daily.review.filter(id => !selected.has(id)),
    ...(state.daily.interday && { interday: state.daily.interday.filter(id => !selected.has(id)) }),
  };
  const resetIds = [...new Set([...(state.settings.resetIds ?? []), ...selected])];
  return {
    settings: { ...state.settings, resetIds, hiddenToday: restoreHidden(state.settings.hiddenToday, selected) },
    progress,
    daily,
    undo: selected.has(state.undo?.id) ? undefined : state.undo,
  };
}
