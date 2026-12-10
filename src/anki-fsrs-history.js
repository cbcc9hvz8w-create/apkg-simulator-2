const learning = 0;
const filtered = 3;
const manual = 4;

export function affectsScheduling({ rating, kind, easeFactor }) {
  return rating >= 1 && rating <= 4 && !(kind === filtered && easeFactor === 0);
}

export function selectFsrsHistory(entries, ignoreBefore) {
  const cutoff = /^\d{4}-\d{2}-\d{2}$/.test(ignoreBefore ?? '') ? Date.parse(ignoreBefore) || 0 : 0;
  let firstLearning = -1;
  let firstInterday = -1;
  // Find the most recent learning series, or the first retained day-based grade.
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index];
    if (entry.kind === filtered && entry.easeFactor === 0) continue;
    const graded = affectsScheduling(entry);
    if (graded && entry.time > cutoff && (entry.interval >= 1 || entry.interval <= -86400)) firstInterday = index;
    if (graded && entry.kind === learning) {
      firstLearning = index;
    } else if (entry.kind === manual && entry.easeFactor === 0 || firstLearning !== -1) {
      break;
    }
  }
  if (firstLearning !== -1 && entries[firstLearning].time < cutoff && firstLearning < entries.length - 1) {
    firstLearning = -1;
  }
  const start = firstLearning === -1 ? firstInterday : firstLearning;
  if (start === -1) return undefined;
  const retained = entries.slice(start).filter(affectsScheduling);
  if (!retained.length) return undefined;

  const first = retained[0];
  return {
    reviews: retained.map(({ time, rating }) => [Math.floor(time / 1000), rating]),
    ...(firstLearning === -1 && { initial: { interval: Math.max(1, first.interval), easeFactor: first.easeFactor || 2500 } }),
  };
}
