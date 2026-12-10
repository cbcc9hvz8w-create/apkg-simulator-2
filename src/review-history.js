const DAY_MS = 24 * 60 * 60 * 1000;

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
  return { total, ratings, daily, hourly, firstDayAt: firstDay * DAY_MS - JST_OFFSET_MS, averageMs: timed ? elapsed / timed : undefined };
}
