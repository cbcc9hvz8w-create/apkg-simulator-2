import { test } from 'node:test';
import assert from 'node:assert/strict';
import { burySiblings, cardKind, gradeInterval, gradePlan, parseLearningSteps, usesRelearnInterval, hiddenForToday, hideForToday, orderedCards, recordGrade, restoreHidden, studyQueue, undoGrade, parseInterval, formatInterval, recordDailyAnswer, resetStudy, applyStudyReset, applyCardSuspensions, setCardSuspensions } from '../src/practice.js';

const now = new Date(2026, 11, 10, 12).getTime();
const minute = 60_000;
const newCard = (id, deckId = 2) => ({ id, deckId, original: { type: 0, queue: 0, due: id } });
const deck = {
  createdAt: new Date(2026, 11, 10, 4).getTime() / 1000,
  decks: new Map([[1, '親'], [2, '親::子'], [3, 'その他']]),
  cards: [newCard(1), newCard(2), newCard(3, 3)],
};

test('explicit review order uses current intervals and keeps due intraday cards first', () => {
  const review = { id: 4, deckId: 2, original: { type: 2, queue: 2, due: -2, interval: 10 } };
  const retry = { id: 5, deckId: 2, original: { type: 3, queue: 1, due: now / 1000 - 5 } };
  const cards = [review, ...deck.cards];
  const day = 86_400_000;
  const progress = { 1: { grade: 'good', due: now - day, answered: now - 3 * day } };
  const next = (cards, reviewOrder) => studyQueue(cards, deck, progress, now, now, {
    reviewOrder, reviewMix: 'review-first', review: 1, newCardsIgnoreReviewLimit: false,
  }).card.id;
  assert.equal(next(cards, 'short-interval'), 1);
  assert.equal(next(cards, 'long-interval'), 4);
  assert.equal(next(cards, 'due'), 4);
  assert.equal(next([...cards, retry], 'short-interval'), 5);
  assert.deepEqual(cards.map(card => card.id), [4, 1, 2, 3]);
});

test('review ease and lapse count change once and carry through relearning', () => {
  const card = { id: 4, deckId: 2, original: { type: 2, queue: 2, due: 1, interval: 12, easeFactor: 1500, lapses: 4 } };
  const answer = (progress, grade, options) => recordGrade({ progress, id: card.id, card, grade, now, ...options });
  const lapse = answer({}, 'again', { relearning: true, interval: { amount: 30, unit: 'minute' } });
  assert.equal(lapse.progress[4].easeFactor, 1300);
  assert.equal(lapse.progress[4].lapses, 5);
  const repeat = answer(lapse.progress, 'again', { relearning: true, interval: { amount: 30, unit: 'minute' } });
  assert.equal(repeat.progress[4].lapses, 5);
  const recovered = answer(repeat.progress, 'easy', { relearning: true, interval: { amount: 5, unit: 'day' } });
  assert.equal(recovered.progress[4].easeFactor, 1300);
  const later = answer(recovered.progress, 'easy', { interval: { amount: 7, unit: 'day' } });
  assert.equal(later.progress[4].easeFactor, 1450);
  assert.equal(later.progress[4].lapses, 5);
  assert.equal(undoGrade(later.progress, later.undo)[4].easeFactor, 1300);
});

test('interday learning uses the review budget before review display order is applied', () => {
  const review = { id: 4, deckId: 2, original: { type: 2, queue: 2, due: -2, interval: 10 } };
  const learning = { id: 5, deckId: 2, original: { type: 1, queue: 3, due: -1 } };
  const cards = [review, learning, deck.cards[0]];
  const options = { interdayMix: 'after', reviewMix: 'review-first', review: 1 };
  assert.equal(studyQueue(cards, deck, {}, now, now, options).card.id, learning.id);
  const daily = recordDailyAnswer(undefined, learning, undefined, now, { trackInterday: true });
  assert.deepEqual(daily.review, [learning.id]);
  assert.deepEqual(daily.interday, [learning.id]);
  const { progress } = recordGrade({ progress: {}, id: learning.id, grade: 'easy', now, interval: { amount: 5, unit: 'day' } });
  assert.equal(studyQueue(cards, deck, progress, now, now, options, daily).card.id, deck.cards[0].id);
  assert.deepEqual(resetStudy({ settings: {}, progress, daily }, [learning]).daily.interday, []);
});

test('cards hidden for the day come back at rollover or after restoring their scope', () => {
  const before = new Date(2026, 11, 10, 3, 59).getTime();
  const nextDay = new Date(2026, 11, 10, 4).getTime();
  const record = hideForToday(hideForToday(undefined, 1, before), 3, before);
  assert.deepEqual(hiddenForToday(record, before), [1, 3]);
  const queue = studyQueue(deck.cards, deck, {}, before, before, {}, undefined, undefined, record);
  assert.equal(queue.card.id, 2);
  assert.equal(queue.hiddenCount, 2);
  assert.equal(queue.nextDue, nextDay);
  const restored = restoreHidden(record, new Set([1, 2]));
  assert.deepEqual(hiddenForToday(restored, before), [3]);
  assert.equal(studyQueue(deck.cards, deck, {}, nextDay, before, {}, undefined, undefined, record).card.id, 1);
  assert.deepEqual(hideForToday(record, 2, nextDay).ids, [2]);
});

test('the library preview counts the remaining quota without affecting selection', () => {
  const daily = recordDailyAnswer(undefined, deck.cards[0], undefined, now);
  const { progress } = recordGrade({ progress: {}, id: 1, grade: 'good', now, interval: parseInterval('5', 'day') });
  const queue = studyQueue(deck.cards, deck, progress, now, now, { new: 2 }, daily, undefined, undefined, true);
  assert.equal(queue.card.id, 2);
  assert.deepEqual(queue.available, { new: 1, review: 0 });
});

test('settings use exact minute delays while formatting hours', () => {
  assert.equal(formatInterval(parseInterval('１８０', 'minute')), '3時間後');
  const interval = parseInterval('270', 'minute');
  const { progress } = recordGrade({ progress: {}, id: 1, grade: 'good', now, interval });
  assert.equal(formatInterval(interval), '4.5時間後');
  assert.equal(progress[1].due - now, minute * 270);
  assert.deepEqual(parseInterval('３０Ｍ', 'day'), { amount: 30, unit: 'minute' });
  assert.deepEqual(parseInterval('3h', 'minute'), { amount: 3, unit: 'hour' });
  assert.deepEqual(parseInterval(' 4.5 h ', 'day'), interval);
  assert.deepEqual(parseInterval('4.5', 'hour'), interval);
  assert.deepEqual(parseInterval('1.15h', 'minute'), { amount: 69, unit: 'minute' });
  assert.deepEqual(parseInterval('5d', 'hour'), { amount: 5, unit: 'day' });
  assert.equal(parseInterval('0.01h', 'minute'), undefined);
  assert.equal(parseInterval('1.5d', 'day'), undefined);
  assert.equal(parseInterval('30m 1d', 'minute'), undefined);
  assert.equal(parseInterval('36501d', 'minute'), undefined);
  assert.equal(parseInterval('0', 'minute'), undefined);
  assert.equal(parseInterval('1e2', 'minute'), undefined);
});

test('parent scope includes children and only short misses come back early', () => {
  const cards = orderedCards(deck, 1);
  assert.deepEqual(cards.map(card => card.id), [1, 2]);
  const first = recordGrade({ progress: {}, id: 1, grade: 'again', now, interval: parseInterval('30', 'minute') });
  assert.equal(studyQueue(cards, deck, first.progress, now).card.id, 2);
  const second = recordGrade({ progress: first.progress, id: 2, grade: 'again', now, interval: parseInterval('1', 'day') });
  assert.equal(studyQueue(cards, deck, second.progress, now).card.id, 1);
  assert.equal(studyQueue(cards, deck, second.progress, now).retryCount, 2);
  assert.deepEqual(undoGrade(second.progress, second.undo), first.progress);
});

test('Anki review dates are used and suspended cards stay out', () => {
  const due = { id: 11, original: { type: 2, queue: 2, due: 0 } };
  const future = { id: 12, original: { type: 2, queue: 2, due: 1 } };
  const suspended = { id: 13, original: { type: 0, queue: -1, due: 1 } };
  const queue = studyQueue([future, suspended, due], deck, {}, now);
  assert.equal(queue.card.id, 11);
  assert.equal(queue.newCount, 0);
  assert.equal(queue.nextDue, new Date(2026, 11, 11, 4).getTime());
});

test('a timed retry interrupts both sorted and shuffled new cards only once due', () => {
  const cards = [newCard(1), newCard(2), newCard(3), newCard(4)];
  const collection = { ...deck, cards };
  const interval = parseInterval('30', 'minute');
  let { progress } = recordGrade({ progress: {}, id: 4, grade: 'again', now, interval });
  ({ progress } = recordGrade({ progress, id: 3, grade: 'again', now: now + minute, interval }));
  for (const settings of [{}, { order: 'shuffle', orderSeed: 13 }]) {
    const ordered = orderedCards(collection, '', settings);
    const before = studyQueue(ordered, collection, progress, now + 30 * minute - 1);
    assert.ok([1, 2].includes(before.card.id));
    assert.equal(studyQueue(ordered, collection, progress, now + 30 * minute).card.id, 4);
    assert.equal(studyQueue(ordered, collection, progress, now + 31 * minute).card.id, 4);
    const correct = recordGrade({ progress, id: 4, grade: 'good', now: now + 31 * minute, interval: parseInterval('5', 'day') });
    assert.equal(studyQueue(ordered, collection, correct.progress, now + 31 * minute).card.id, 3);
  }
});

test('Anki learning and relearning cards are shown in the retry counter', () => {
  const due = { id: 11, original: { type: 3, queue: 1, due: now / 1000 } };
  const later = { id: 12, original: { type: 1, queue: 1, due: now / 1000 + 1800 } };
  const dayLearning = { id: 13, original: { type: 1, queue: 3, due: 1 } };
  const suspended = { id: 14, original: { type: 3, queue: -1, due: now / 1000 } };
  const queue = studyQueue([newCard(1), later, dayLearning, suspended, due], deck, {}, now);
  assert.equal(queue.card.id, due.id);
  assert.equal(queue.retryCount, 3);
  assert.equal(cardKind(due, {}), 'retry');
  assert.equal(cardKind(dayLearning, {}), 'retry');
  const correct = recordGrade({ progress: {}, id: due.id, grade: 'good', now, interval: parseInterval('5', 'day') });
  const after = studyQueue([newCard(1), later, dayLearning, due], deck, correct.progress, now);
  assert.equal(after.card.id, 1);
  assert.equal(after.retryCount, 2);
  assert.equal(after.correctCount, 1);
});


test('daily new cap does not hide a short retry and resets the next study day', () => {
  const cards = orderedCards(deck, 1);
  const limits = { new: 1, review: 1 };
  const first = cards[0];
  const seen = recordDailyAnswer(undefined, first, undefined, now);
  const miss = recordGrade({ progress: {}, id: first.id, grade: 'again', now, interval: parseInterval('30', 'minute') });
  assert.equal(studyQueue(cards, deck, miss.progress, now, 0, limits, seen).card.id, first.id);
  const correct = recordGrade({ progress: miss.progress, id: first.id, grade: 'good', now, interval: parseInterval('5', 'day') });
  const blocked = studyQueue(cards, deck, correct.progress, now, 0, limits, seen);
  assert.equal(blocked.card, undefined);
  assert.ok(blocked.capReached);
  assert.equal(studyQueue(cards, deck, correct.progress, blocked.nextDue, 0, limits, seen).card.id, 2);
  assert.equal(studyQueue(cards, deck, correct.progress, now, 0, { ...limits, new: 0 }, seen).card.id, 2);
});


test('reset converts the selected cards while retaining flags and other decks', () => {
  const imported = { id: 8, deckId: 2, original: { type: 2, queue: -1, due: 18, flag: 4 } };
  const existingNew = newCard(7, 2);
  const state = {
    settings: { flags: { 8: 2 } },
    progress: { 8: { grade: 'good' }, 20: { grade: 'again' } },
    daily: { day: now, new: [7], review: [8, 20] },
    undo: { id: 8 },
  };
  const result = resetStudy(state, [imported, existingNew]);
  assert.deepEqual(result.progress, { 20: { grade: 'again' } });
  assert.deepEqual(result.daily.review, [20]);
  assert.equal(result.undo, undefined);
  assert.equal(result.settings.flags[8], 2);
  const reset = applyStudyReset([imported, existingNew], result.settings.resetIds);
  assert.equal(reset[0].original.queue, 0);
  assert.equal(reset[0].original.flag, 4);
  assert.equal(reset[1].original.due, existingNew.original.due);
});

test('a filtered queue uses daily limits and answers from its whole deck', () => {
  const daily = recordDailyAnswer(undefined, deck.cards[0], undefined, now);
  const { progress } = recordGrade({ progress: {}, id: 1, grade: 'good', now, interval: parseInterval('5', 'day') });
  const queue = studyQueue([deck.cards[1]], deck, progress, now, now, { new: 1 }, daily, undefined, undefined, false, deck.cards);
  assert.equal(queue.capReached, true);
  assert.equal(queue.card, undefined);
});


test('a distant imported intraday card can fill an empty queue without pulling in tomorrow’s cards', () => {
  const near = { id: 11, original: { type: 1, queue: 1, due: (now + 20 * minute) / 1000 } };
  const far = { id: 12, original: { type: 3, queue: 1, due: (now + 25 * minute) / 1000 } };
  const dayLearning = { id: 13, original: { type: 1, queue: 3, due: 1 } };
  assert.equal(studyQueue([near, far, newCard(1)], deck, {}, now).card.id, 1);
  assert.equal(studyQueue([far, near], deck, {}, now).card.id, near.id);
  assert.equal(studyQueue([far, dayLearning], deck, {}, now).card.id, far.id);
  assert.equal(studyQueue([dayLearning], deck, {}, now).card, undefined);
  const interval = parseInterval('30', 'minute');
  const { progress } = recordGrade({ progress: {}, id: 1, grade: 'again', now, interval });
  assert.equal(studyQueue([far, dayLearning, newCard(1)], deck, progress, now).card.id, 1);
});

test('short Hard stays in learning and leaves daily review slots available', () => {
  const review = { id: 11, deckId: 2, original: { type: 2, queue: 2, due: 0 } };
  const interval = parseInterval('45', 'minute');
  const { progress } = recordGrade({ progress: {}, id: 1, grade: 'hard', now, interval, learning: true });
  const learning = deck.cards[0];
  const firstAnswer = recordDailyAnswer(undefined, learning, undefined, now);
  const afterRetry = recordDailyAnswer(firstAnswer, learning, progress[1], now + 45 * minute);
  assert.deepEqual(firstAnswer, afterRetry);
  assert.equal(cardKind(learning, progress), 'retry');
  assert.equal(studyQueue([learning, review], deck, progress, now, now).card.id, review.id);
  assert.equal(studyQueue([review, learning], deck, progress, now + 45 * minute, now).card.id, learning.id);
  assert.equal(studyQueue([learning], deck, progress, now, now).correctCount, 0);
  const ordinaryHard = recordGrade({ progress: {}, id: review.id, grade: 'hard', now, interval });
  assert.equal(cardKind(review, ordinaryHard.progress), undefined);
  assert.equal(studyQueue([review], deck, ordinaryHard.progress, now).card, undefined);
});


test('learning and relearning use separate Again intervals across retries', () => {
  const card = newCard(1);
  const settings = { relearnInterval: parseInterval('12', 'minute') };
  const grade = (grade, previous = {}) => {
    const relearning = usesRelearnInterval(card, previous[1]);
    return recordGrade({ progress: previous, id: 1, grade, now, relearning, interval: gradeInterval(settings, grade, relearning) }).progress;
  };
  const firstMiss = grade('again');
  assert.equal(firstMiss[1].due - now, 30 * minute);
  assert.equal(grade('again', firstMiss)[1].due - now, 30 * minute);
  const graduated = grade('good', firstMiss);
  const reviewMiss = grade('again', graduated);
  assert.equal(reviewMiss[1].due - now, 12 * minute);
  assert.equal(grade('again', reviewMiss)[1].due - now, 12 * minute);
  assert.deepEqual(gradeInterval({}, 'again', true), gradeInterval({}, 'again'));
});


test('sibling bury follows Anki queue priority and excludes the current card and short learning', () => {
  const newSibling = id => ({ ...newCard(id), noteId: 10 });
  const current = newSibling(1);
  const review = { ...newSibling(3), original: { type: 2, queue: 2, due: 0 } };
  const interday = { ...newSibling(4), original: { type: 1, queue: 3, due: 0 } };
  const intraday = { ...newSibling(5), original: { type: 1, queue: 1, due: now / 1000 } };
  const unavailable = { ...newSibling(6), original: { type: 0, queue: -1, due: 6 } };
  const cards = [current, newSibling(2), review, interday, intraday, unavailable, newCard(7)];
  const parameters = { cards, progress: {}, now, options: { new: true, review: true, interday: true } };
  assert.deepEqual(burySiblings({ ...parameters, current }), [2]);
  assert.deepEqual(burySiblings({ ...parameters, current: review }), [1, 2]);
  assert.deepEqual(burySiblings({ ...parameters, current: interday }), [1, 2, 3]);
  assert.deepEqual(burySiblings({ ...parameters, current: intraday }), [1, 2, 3, 4]);
  assert.deepEqual(burySiblings({ ...parameters, current: review, hiddenToday: hideForToday(undefined, 2, now) }), [1]);
});


test('new/review ordering mixes equal groups across answers and keeps due learning first', () => {
  const short = { id: 11, original: { type: 1, queue: 1, due: now / 1000 } };
  const review = id => ({ id, original: { type: 2, queue: 2, due: 0 } });
  const cards = [newCard(1), newCard(2), review(3), review(4)];
  const queue = (reviewMix, progress = {}, daily, list = cards, newLimit = 0) =>
    studyQueue(list, deck, progress, now, now, { reviewMix, new: newLimit }, daily);
  assert.equal(queue('new-first').card.id, 1);
  assert.equal(queue('review-first').card.id, 3);
  assert.equal(queue('new-first', {}, undefined, [...cards, short]).card.id, 11);
  assert.equal(queue('mix').card.id, 3);

  let daily = recordDailyAnswer(undefined, cards[2], undefined, now);
  let { progress } = recordGrade({ progress: {}, id: 3, grade: 'good', now, interval: parseInterval('5', 'day') });
  assert.equal(queue('mix', progress, daily).card.id, 1);
  daily = recordDailyAnswer(daily, cards[0], undefined, now);
  ({ progress } = recordGrade({ progress, id: 1, grade: 'good', now, interval: parseInterval('5', 'day') }));
  assert.equal(queue('mix', progress, daily).card.id, 4);
  assert.equal(queue('new-first', progress, daily, cards, 1).card.id, 4);
});

test('multi-step new cards advance, reset, and graduate; imported remaining counts resume correctly', () => {
  const { steps } = parseLearningSteps('3m 30m', 'minute');
  const settings = { learningSteps: steps, intervals: { good: parseInterval('5d'), easy: parseInterval('7d') } };
  const card = newCard(1);
  const again = gradePlan(settings, card, undefined, 'again', now);
  const hard = gradePlan(settings, card, undefined, 'hard', now);
  assert.deepEqual([again.learningStep, again.interval.amount, hard.interval.amount], [0, 3, 16.5]);
  assert.equal(formatInterval(hard.interval), '17分後');
  const good = gradePlan(settings, card, undefined, 'good', now);
  assert.deepEqual([good.learningStep, good.interval.amount], [1, 30]);
  const { progress } = recordGrade({ progress: {}, id: card.id, grade: 'good', now, ...good });
  assert.equal(progress[card.id].due - now, 30 * minute);
  assert.equal(cardKind(card, progress), 'retry');
  assert.equal(studyQueue([card], deck, progress, now).correctCount, 0);
  assert.equal(gradePlan(settings, card, progress[card.id], 'again', now).learningStep, 0);
  assert.deepEqual(gradePlan(settings, card, progress[card.id], 'good', now).interval, { amount: 5, unit: 'day' });

  const imported = { ...card, original: { ...card.original, type: 1, queue: 1, remainingSteps: 1001 } };
  assert.equal(gradePlan(settings, imported, undefined, 'hard', now).interval.amount, 30);
  assert.equal(gradePlan(settings, imported, undefined, 'good', now).learningStep, undefined);
  const afterMidnight = new Date(2026, 11, 10, 3, 45).getTime();
  assert.deepEqual(gradePlan(settings, card, undefined, 'good', afterMidnight).interval, { amount: 1, unit: 'day' });
});

test('relearning steps start only on a lapse and survive a step that crosses the day boundary', () => {
  const { steps } = parseLearningSteps('2m 15m', 'minute');
  const settings = { relearningSteps: steps, intervals: { good: parseInterval('5d') } };
  const card = { ...newCard(1), original: { type: 2, queue: 2, due: 0 } };
  assert.deepEqual(gradePlan(settings, card, undefined, 'good', now).interval, { amount: 5, unit: 'day' });
  const miss = gradePlan(settings, card, undefined, 'again', now);
  assert.deepEqual([miss.interval.amount, miss.learningStep], [2, 0]);
  const first = recordGrade({ progress: {}, id: card.id, grade: 'again', now, ...miss });
  assert.equal(gradePlan(settings, card, first.progress[card.id], 'hard', now).interval.amount, 8.5);
  const nextDay = new Date(2026, 11, 10, 3, 50).getTime();
  const forward = gradePlan(settings, card, first.progress[card.id], 'good', nextDay);
  assert.deepEqual(forward.interval, { amount: 1, unit: 'day' });
  const second = recordGrade({ progress: first.progress, id: card.id, grade: 'good', now: nextDay, ...forward });
  const pending = second.progress[card.id];
  assert.equal(pending.relearning, true);
  assert.equal(pending.learningStep, 1);
  assert.equal(studyQueue([card], deck, second.progress, nextDay).card, undefined);
  assert.equal(studyQueue([card], deck, second.progress, pending.due).card.id, card.id);
  assert.deepEqual(gradePlan(settings, card, pending, 'good', pending.due).interval, { amount: 5, unit: 'day' });

  const imported = { ...card, original: { ...card.original, type: 3, queue: 1, remainingSteps: 1001 } };
  assert.equal(gradePlan(settings, imported, undefined, 'hard', now).interval.amount, 15);
  assert.equal(gradePlan(settings, imported, undefined, 'good', now).learningStep, undefined);
});

test('suspension changes queue eligibility without changing the underlying due date or type', () => {
  const fresh = newCard(1);
  const review = { id: 2, original: { type: 2, queue: -1, due: 23 } };
  const learning = { id: 3, original: { type: 3, queue: -1, due: now / 1000 } };
  const dayLearning = { id: 4, original: { type: 3, queue: -1, due: 1 } };
  const source = [fresh, review, learning, dayLearning];
  const overrides = setCardSuspensions(undefined, source, new Set([1]), true);
  assert.deepEqual(overrides, { 1: true });
  assert.deepEqual(applyCardSuspensions(source, overrides).map(card => card.original.queue), [-1, -1, -1, -1]);
  const resumed = setCardSuspensions(overrides, source, new Set([1, 2, 3, 4]), false);
  assert.deepEqual(resumed, { 2: false, 3: false, 4: false });
  const cards = applyCardSuspensions(source, resumed);
  assert.deepEqual(cards.map(card => card.original.queue), [0, 2, 1, 3]);
  assert.deepEqual(cards.map(card => card.original.due), source.map(card => card.original.due));
  assert.equal(studyQueue(cards, deck, {}, now).card.id, 3);
});

test('the shared review limit reserves due reviews before new cards and includes earlier new answers', () => {
  const fresh = newCard(1);
  const review = { ...newCard(2), original: { type: 2, queue: 2, due: 0 } };
  const collection = { ...deck, cards: [fresh, review] };
  const limits = { review: 1, reviewMix: 'new-first', newCardsIgnoreReviewLimit: false };
  const queue = studyQueue(collection.cards, collection, {}, now, now, limits, undefined, undefined, undefined, true);
  assert.equal(queue.card.id, review.id);
  assert.deepEqual(queue.available, { new: 0, review: 1 });

  const active = { ...limits, newCardsIgnoreReviewLimit: true };
  assert.equal(studyQueue(collection.cards, collection, {}, now, now, active).card.id, fresh.id);
  const { progress } = recordGrade({ progress: {}, id: fresh.id, grade: 'good', now, interval: parseInterval('5d') });
  const daily = recordDailyAnswer(undefined, fresh, undefined, now);
  const left = studyQueue(collection.cards, collection, progress, now, now, limits, daily);
  assert.equal(left.card, undefined);
  assert.equal(left.capReached, true);
  assert.equal(studyQueue(collection.cards, collection, progress, now, now, { ...limits, review: 0 }, daily).card.id, review.id);
});
