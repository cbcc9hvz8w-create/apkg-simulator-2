export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

function same(left, right) {
  return left === right || JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

function addedReviews(base, reviews) {
  const byId = new Map(reviews.map(entry => [entry.reviewId, entry]));
  for (const original of base) {
    if (!same(original, byId.get(original.reviewId))) return undefined;
    byId.delete(original.reviewId);
  }
  return [...byId.values()];
}

function touchedCards(before, after, reviews) {
  const changed = new Set(reviews.map(entry => String(entry.cardId)));
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!same(before[id], after[id])) {
      if (!Object.hasOwn(after, id)) return undefined;
      changed.add(id);
    }
  }
  return changed;
}

function mergeDaily(before, local, remote) {
  if (same(local, remote) || same(remote, before)) return local;
  if (same(local, before)) return remote;
  if (!local || !remote || local.day !== remote.day) return undefined;

  const fresh = new Set([...local.new, ...remote.new]);
  const review = new Set([...local.review, ...remote.review]);
  const interday = new Set([...(local.interday ?? []), ...(remote.interday ?? [])]);
  if ([...fresh].some(id => review.has(id))) return undefined;
  if (before?.day === local.day &&
      (before.new.some(id => !fresh.has(id)) || before.review.some(id => !review.has(id)) ||
        before.interday?.some(id => !interday.has(id)))) return undefined;
  return { day: local.day, new: [...fresh], review: [...review], ...(interday.size && { interday: [...interday] }) };
}

// Merge only append-only grading on different cards. Settings, resets, manual
// hiding and edits to existing history still require the two copies to agree.
export function mergeIndependentReviews(base, local, remote) {
  for (const field of ['flags', 'resetIds', 'hiddenToday', 'suspensions', 'deckOptions', 'cardChanges']) {
    if (!same(base[field], local[field]) || !same(base[field], remote[field])) return undefined;
  }
  const localAdded = addedReviews(base.reviews, local.reviews);
  const remoteAdded = addedReviews(base.reviews, remote.reviews);
  if (!localAdded?.length || !remoteAdded?.length) return undefined;
  const localCards = touchedCards(base.progress, local.progress, localAdded);
  const remoteCards = touchedCards(base.progress, remote.progress, remoteAdded);
  if (!localCards || !remoteCards || [...localCards].some(id => remoteCards.has(id))) return undefined;

  const daily = mergeDaily(base.daily, local.daily, remote.daily);
  if (daily === undefined) return undefined;
  const progress = { ...remote.progress };
  for (const id of localCards) {
    if (Object.hasOwn(local.progress, id)) progress[id] = local.progress[id];
  }

  // Keep the remote IDs stable so this copy can be reconciled again if a new
  // upload arrives while the merged snapshot is being saved.
  const reviews = [...remote.reviews];
  const used = new Set(reviews.map(entry => entry.reviewId));
  let nextId = [...reviews, ...localAdded].reduce((largest, entry) => Math.max(largest, entry.reviewId), 0);
  for (const entry of localAdded) {
    if (used.has(entry.reviewId)) {
      nextId++;
      if (nextId >= Number.MAX_SAFE_INTEGER - 1) return undefined;
      reviews.push({ ...entry, reviewId: nextId });
    } else {
      reviews.push(entry);
    }
  }
  reviews.sort((a, b) => a.reviewId - b.reviewId);
  return { ...remote, progress, daily, reviews };
}
