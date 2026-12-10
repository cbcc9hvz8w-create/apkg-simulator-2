import { chacha12 } from '@noble/ciphers/chacha.js';

const Uint32Range = 2 ** 32;
const ranges = [[2.5, 7, 0.15], [7, 20, 0.1], [20, Infinity, 0.05]];
const round32 = Math.fround;

export function ankiIntervalRandom(cardId, repetitions) {
  // Anki 25.09 uses rand 0.9 StdRng: PCG32 seed expansion followed by ChaCha12.
  let state = BigInt.asUintN(64, BigInt(cardId) + BigInt(repetitions));
  const key = new Uint8Array(32);
  const words = new DataView(key.buffer);
  for (let offset = 0; offset < key.length; offset += 4) {
    state = BigInt.asUintN(64, state * 6364136223846793005n + 11634580027462260723n);
    const shifted = Number(BigInt.asUintN(32, ((state >> 18n) ^ state) >> 27n));
    const rotation = Number(state >> 59n);
    words.setUint32(offset, (shifted >>> rotation) | (shifted << (32 - rotation)), true);
  }
  const bytes = chacha12(key, new Uint8Array(12), new Uint8Array(8));
  const random = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const first = random.getUint32(0, true);
  const second = random.getUint32(4, true);
  return { fraction: (first >>> 9) / 2 ** 23, first, second };
}

export function reviewDayBounds(days, minimum, maximum) {
  const clamp = value => Math.max(minimum, Math.min(value, maximum));
  const interval = round32(clamp(days));
  let delta = 0;
  if (interval >= 2.5) {
    delta = 1;
    for (const [start, end, rate] of ranges) {
      delta = round32(delta + round32(round32(rate) * Math.max(0, round32(Math.min(interval, end) - start))));
    }
  }
  const lower = clamp(Math.round(round32(interval - delta)));
  let upper = clamp(Math.round(round32(interval + delta)));
  if (upper === lower && upper > 2 && upper < maximum) upper++;
  return [lower, upper];
}

export function spreadReviewDays(days, minimum, maximum, fraction) {
  const [lower, upper] = reviewDayBounds(days, minimum, maximum);
  return Math.min(upper, Math.floor(round32(lower + round32(fraction * (upper - lower + 1)))));
}

export function spreadLearningSeconds(seconds, random) {
  const range = Math.floor(Math.min(seconds / 4, 300));
  if (!range) return seconds;
  const product = random.first * range;
  const lowWord = product % Uint32Range;
  const correction = lowWord > Uint32Range - range &&
    lowWord + Math.floor(random.second * range / Uint32Range) >= Uint32Range;
  return seconds + Math.floor(product / Uint32Range) + Number(correction);
}
