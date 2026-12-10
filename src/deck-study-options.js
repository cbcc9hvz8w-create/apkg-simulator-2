import { dailyBuckets, dailyLimitsOnDay, defaultDailyLimit, gradeInterval, grades, siblingQueues } from './practice.js';

export function deckStudyOptions(decks, settings) {
  const byName = new Map([...decks].map(([id, name]) => [name, id]));
  const ancestors = new Map();
  for (const [id, name] of decks) {
    const parents = [];
    for (let end = name.indexOf('::'); end >= 0; end = name.indexOf('::', end + 2)) {
      const parent = byName.get(name.slice(0, end));
      if (parent !== undefined) parents.push(parent);
    }
    ancestors.set(id, parents);
  }
  const overrides = settings.deckStudy ?? {};
  const effective = new Map();

  function forDeck(id) {
    if (id === undefined) return settings;
    if (!effective.has(id)) {
      const ancestor = ancestors.get(id)?.at(-1);
      const inherited = forDeck(ancestor);
      const own = overrides[id];
      effective.set(id, own ? {
        ...inherited, ...own,
        intervals: { ...inherited.intervals, ...own.intervals },
        dailyLimits: { ...inherited.dailyLimits, ...own.dailyLimits },
        burySiblings: own.burySiblings || inherited.burySiblings
          ? { ...inherited.burySiblings, ...own.burySiblings } : undefined,
      } : inherited);
    }
    return effective.get(id);
  }

  function todayForDeck(id) {
    return id === undefined ? settings.dailyLimitsToday : overrides[id]?.dailyLimitsToday;
  }

  function limitsForDeck(id, day) {
    return dailyLimitsOnDay(forDeck(id).dailyLimits, todayForDeck(id), day);
  }

  function appliesParentLimits(scope) {
    return settings.applyParentLimits === true && Boolean(ancestors.get(scope)?.length);
  }

  function limitsInScope(scope) {
    const parentCaps = new Map();
    if (appliesParentLimits(scope)) {
      for (const deck of ancestors.get(scope)) {
        parentCaps.set(deck, {
          deck,
          daily: { new: defaultDailyLimit, review: defaultDailyLimit, ...forDeck(deck).dailyLimits },
          temporary: todayForDeck(deck),
        });
      }
    }

    const result = new Map();
    for (const [id, parents] of ancestors) {
      const chain = [...parents, id];
      const start = scope === undefined ? 0 : chain.indexOf(scope) + 1;
      const limits = chain.flatMap((deck, index) => {
        if (parentCaps.has(deck)) return [parentCaps.get(deck)];
        if ((scope !== undefined && !start) || index < start) return [];
        const { dailyLimits: daily, dailyLimitsToday: temporary } = overrides[deck] ?? {};
        return daily || temporary ? [{ deck, daily, temporary }] : [];
      });
      if (limits.length) result.set(id, limits);
    }
    return result;
  }

  function ordersInScope(scope) {
    const result = new Map();
    for (const [id, parents] of ancestors) {
      for (const deck of [...parents, id].reverse()) {
        if (deck === scope) break;
        const own = overrides[deck];
        if (own?.order) {
          result.set(id, own);
          break;
        }
      }
    }
    return result;
  }

  return {
    forDeck,
    limitsInScope,
    appliesParentLimits,
    limitsForDeck,
    todayForDeck,
    ordersInScope,
    hasOverride: id => Object.hasOwn(overrides, id),
    inherited: id => forDeck(ancestors.get(id)?.at(-1)),
  };
}

export function saveDeckStudyOptions(settings, scope, next, inherited) {
  if (scope === undefined) return { ...settings, ...next };
  const own = {};
  for (const grade of Object.keys(grades)) {
    const previous = gradeInterval(inherited, grade);
    const interval = next.intervals[grade];
    if (previous.amount !== interval.amount || previous.unit !== interval.unit) (own.intervals ??= {})[grade] = interval;
  }
  for (const key of ['learningSteps', 'relearningSteps']) {
    if (JSON.stringify(next[key] ?? null) !== JSON.stringify(inherited[key] ?? null)) own[key] = next[key] ?? null;
  }
  if (next.dailyLimitsToday) own.dailyLimitsToday = next.dailyLimitsToday;
  const baseRelearn = inherited.relearnInterval;
  const relearn = next.relearnInterval;
  if (relearn?.amount !== baseRelearn?.amount || relearn?.unit !== baseRelearn?.unit) own.relearnInterval = relearn ?? null;
  for (const bucket of dailyBuckets) {
    if (next.dailyLimits[bucket] !== (inherited.dailyLimits?.[bucket] ?? defaultDailyLimit)) {
      (own.dailyLimits ??= {})[bucket] = next.dailyLimits[bucket];
    }
  }
  for (const queue of siblingQueues) {
    if ((next.burySiblings?.[queue] ?? false) !== (inherited.burySiblings?.[queue] ?? false)) {
      (own.burySiblings ??= {})[queue] = next.burySiblings?.[queue] ?? false;
    }
  }
  if (next.order !== (inherited.order ?? 'original')) {
    own.order = next.order;
    own.orderSeed = next.orderSeed;
  }
  if ((next.reviewMix ?? 'deck') !== (inherited.reviewMix ?? 'deck')) own.reviewMix = next.reviewMix ?? 'deck';
  if ((next.interdayMix ?? 'deck') !== (inherited.interdayMix ?? 'deck')) own.interdayMix = next.interdayMix ?? 'deck';
  if ((next.reviewOrder ?? 'deck') !== (inherited.reviewOrder ?? 'deck')) own.reviewOrder = next.reviewOrder ?? 'deck';
  if ((next.optionLabel ?? '') !== (inherited.optionLabel ?? '')) own.optionLabel = next.optionLabel;
  const deckStudy = { ...settings.deckStudy };
  if (Object.keys(own).length) deckStudy[scope] = own;
  else delete deckStudy[scope];
  const common = Object.fromEntries(['applyParentLimits', 'newCardsIgnoreReviewLimit']
    .filter(key => Object.hasOwn(next, key)).map(key => [key, next[key]]));
  return { ...settings, ...common, deckStudy };
}
