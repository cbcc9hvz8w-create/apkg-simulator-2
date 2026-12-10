import { cardSchedule, hiddenForToday, scheduledReviewInterval } from './practice.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MATURE_INTERVAL_MS = 21 * DAY_MS;

export function deckCardCounts(cards, collection, progress, importedAt, now, hiddenToday) {
  const counts = { total: cards.length, new: 0, learning: 0, suspended: 0, due: 0, young: 0, mature: 0 };
  const hidden = new Set(hiddenForToday(hiddenToday, now));
  for (const card of cards) {
    const attempt = progress[card.id];
    const schedule = cardSchedule(card, collection, attempt, importedAt, now, hidden.has(card.id));
    if (schedule.suspended) counts.suspended++;
    else if (schedule.newCard) counts.new++;
    else {
      if (schedule.learning) counts.learning++;
      else if (!schedule.buried && schedule.due <= now) counts.due++;
      if (scheduledReviewInterval(card, attempt) >= MATURE_INTERVAL_MS) counts.mature++;
      else if (!schedule.learning) counts.young++;
    }
  }
  return counts;
}

const HOUR_MS = 3_600_000;
const JST_OFFSET_MS = 9 * HOUR_MS;

export function reviewPeriod(history, now, days) {
  const lastDay = Math.floor((now + JST_OFFSET_MS) / DAY_MS);
  const firstDay = lastDay - days + 1;
  const daily = Array(days).fill(0);
  const hourly = Array(24).fill(0);
  const ratings = { again: 0, hard: 0, good: 0, easy: 0 };
  let total = 0;
  let timed = 0;
  let elapsed = 0;
  for (const { grade, answered, answerMs } of history) {
    const local = answered + JST_OFFSET_MS;
    const day = Math.floor(local / DAY_MS);
    if (day < firstDay || answered > now) continue;
    daily[day - firstDay]++;
    hourly[Math.floor((local - day * DAY_MS) / HOUR_MS)]++;
    ratings[grade]++;
    total++;
    if (answerMs !== undefined) {
      timed++;
      elapsed += answerMs;
    }
  }
  return { total, ratings, daily, hourly, firstDayAt: firstDay * DAY_MS - JST_OFFSET_MS, totalMs: timed ? elapsed : undefined, averageMs: timed ? elapsed / timed : undefined };
}
