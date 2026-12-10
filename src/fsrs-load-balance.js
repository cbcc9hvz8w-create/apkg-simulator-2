import { reviewDayBounds } from './anki-interval-spread.js';

export const loadBalanceDays = 99;
const negligibleLoad = 0.0001;
const normalWeek = [1, 1, 1, 1, 1, 1, 1];
const round32 = Math.fround;

export function balanceReviewDays(days, minimum, maximum, fraction, workload) {
  if (!workload || Math.trunc(days) > 90 || minimum > 90) return undefined;
  const [lower, upper] = reviewDayBounds(days, minimum, maximum);
  if (upper >= loadBalanceDays) return undefined;
  const { scheduled, weekdays, sibling, easyDays = normalWeek } = workload;
  const offsets = Array.from({ length: upper - lower + 1 }, (_, index) => lower + index);
  const reviews = offsets.map(offset => scheduled.get(offset)?.count ?? 0);
  const loads = offsets.map(offset => {
    const level = easyDays[weekdays[offset]];
    return level === 0 ? negligibleLoad : level === 1 ? 1 : 0.5;
  });
  const totalReviews = reviews.reduce((sum, count) => sum + count, 0);
  const totalLoad = loads.reduce((sum, load) => round32(sum + round32(load)), 0);
  const cumulative = [];
  let totalWeight = 0;
  for (const [index, offset] of offsets.entries()) {
    const count = reviews[index];
    let weight = 1;
    if (count) {
      const load = loads[index];
      const reduced = load === 0.5 && count * 2 > (totalReviews - count) / (totalLoad - 0.5);
      const dayWeight = load < 0.5 || reduced ? negligibleLoad : 1;
      const siblingWeight = sibling !== undefined && scheduled.get(offset)?.notes.has(sibling) ? 0.001 : 1;
      const cardCountWeight = round32(round32(1 / count) ** round32(2.15));
      const intervalWeight = round32(round32(1 / offset) ** 3);
      weight = round32(round32(round32(cardCountWeight * intervalWeight) * round32(siblingWeight)) * round32(dayWeight));
    }
    totalWeight = round32(totalWeight + weight);
    cumulative.push(totalWeight);
  }
  const draw = round32(fraction * totalWeight);
  const selected = cumulative.findIndex(bound => draw < bound);
  return offsets[selected === -1 ? offsets.length - 1 : selected];
}
