const DAY_MS = 24 * 60 * 60 * 1000;

export function reviewSummary(history, now) {
  let correct = 0;
  let recent = 0;
  for (const entry of history) {
    if (entry.grade === 'good' || entry.grade === 'easy') correct++;
    if (entry.answered > now - 30 * DAY_MS && entry.answered <= now) recent++;
  }
  return { total: history.length, correct, recent };
}
