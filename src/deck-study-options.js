import { dailyBuckets, dailyLimitsOnDay, defaultDailyLimit, gradeInterval, grades, siblingQueues } from './practice.js';

import { answerTimerKeys } from '../sync/study-options.mjs';
import { answerTimerDefaults } from './answer-timer.js';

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
  const presets = settings.studyPresets ?? {};
  const effective = new Map();

  function presetIdFor(id) {
    return id === undefined ? settings.studyPresetId : overrides[id]?.studyPresetId;
  }

  function forDeck(id) {
    if (id === undefined) {
      const preset = presets[presetIdFor(id)];
      if (!preset && !settings.dailyLimitOverrides) return settings;
      return {
        ...settings, ...preset,
        dailyLimits: { ...(preset?.dailyLimits ?? settings.dailyLimits), ...settings.dailyLimitOverrides },
      };
    }
    if (!effective.has(id)) {
      const ancestor = ancestors.get(id)?.at(-1);
      const inherited = forDeck(ancestor);
      const override = overrides[id];
      const preset = presets[presetIdFor(id)];
      const own = preset ? { ...override, ...preset } : override;
      effective.set(id, own ? {
        ...inherited, ...own,
        intervals: { ...inherited.intervals, ...own.intervals },
        dailyLimits: { ...inherited.dailyLimits, ...own.dailyLimits, ...own.dailyLimitOverrides },
        burySiblings: own.burySiblings || inherited.burySiblings
          ? { ...inherited.burySiblings, ...own.burySiblings } : undefined,
      } : inherited);
    }
    return effective.get(id);
  }

  function forReviewScope(scope, cards) {
    const current = forDeck(scope);
    if (scope !== undefined || current.reviewOrder && current.reviewOrder !== 'deck' || !cards.length) return current;
    // The library's single row opens an all-deck session. Its root's review order still applies.
    const rootFor = card => ancestors.get(card.deckId)?.[0] ?? card.deckId;
    const root = rootFor(cards[0]);
    return cards.every(card => rootFor(card) === root) ? forDeck(root) : current;
  }

  function todayForDeck(id) {
    return id === undefined ? settings.dailyLimitsToday : overrides[id]?.dailyLimitsToday;
  }

  function limitsForDeck(id, day) {
    return dailyLimitsOnDay(forDeck(id).dailyLimits, todayForDeck(id), day);
  }

  function limitSources(id) {
    const active = forDeck(id);
    const own = id === undefined ? settings : overrides[id];
    const legacy = id !== undefined && !presetIdFor(id) ? own?.dailyLimits : undefined;
    return {
      preset: presets[active.studyPresetId]?.dailyLimits ?? settings.dailyLimits,
      deck: { ...legacy, ...own?.dailyLimitOverrides },
    };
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
        const local = overrides[deck];
        const base = presets[presetIdFor(deck)]?.dailyLimits ?? local?.dailyLimits;
        const daily = local?.dailyLimitOverrides ? { ...base, ...local.dailyLimitOverrides } : base;
        const temporary = local?.dailyLimitsToday;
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
        const own = presets[presetIdFor(deck)] ? forDeck(deck) : overrides[deck];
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
    forReviewScope,
    limitsInScope,
    appliesParentLimits,
    limitsForDeck,
    limitSources,
    todayForDeck,
    presetIdFor,
    ordersInScope,
    hasOverride: id => Object.hasOwn(overrides, id),
    inherited: id => forDeck(ancestors.get(id)?.at(-1)),
  };
}

function editLocalScope(settings, scope, fields) {
  const local = { ...(scope === undefined ? settings : settings.deckStudy?.[scope]), ...fields };
  for (const key of Object.keys(fields)) {
    if (fields[key] === undefined) delete local[key];
  }
  if (scope === undefined) return local;
  const deckStudy = { ...settings.deckStudy };
  if (Object.keys(local).length) deckStudy[scope] = local;
  else delete deckStudy[scope];
  return { ...settings, deckStudy };
}

export function selectDeckStudyPreset(settings, scope, id) {
  if (id !== undefined && !Object.hasOwn(settings.studyPresets ?? {}, id)) return settings;
  return editLocalScope(settings, scope, { studyPresetId: id });
}

export function saveDeckLimitEdits(settings, scope, presetId, edits) {
  let next = settings;
  if (Object.keys(edits.preset).length) {
    const preset = settings.studyPresets?.[presetId];
    next = preset ? {
      ...settings,
      studyPresets: { ...settings.studyPresets, [presetId]: {
        ...preset, dailyLimits: { ...preset.dailyLimits, ...edits.preset },
      } },
    } : { ...settings, dailyLimits: { ...settings.dailyLimits, ...edits.preset } };
  }
  if (!Object.keys(edits.deck).length) return next;
  const local = scope === undefined ? next : next.deckStudy?.[scope];
  const limits = { ...local?.dailyLimitOverrides };
  const clearLegacy = scope !== undefined && !local?.studyPresetId;
  const legacy = { ...local?.dailyLimits };
  for (const [bucket, amount] of Object.entries(edits.deck)) {
    if (amount === null) {
      delete limits[bucket];
      if (clearLegacy) delete legacy[bucket];
    } else limits[bucket] = amount;
  }
  return editLocalScope(next, scope, {
    dailyLimitOverrides: Object.keys(limits).length ? limits : undefined,
    ...(clearLegacy && { dailyLimits: Object.keys(legacy).length ? legacy : undefined }),
  });
}

export function saveSingleDailyLimit(settings, scope, { bucket, kind, amount, day, presetId }) {
  if (kind !== 'today') return saveDeckLimitEdits(settings, scope, presetId, {
    preset: kind === 'preset' ? { [bucket]: amount } : {},
    deck: kind === 'deck' ? { [bucket]: amount } : {},
  });
  const local = scope === undefined ? settings : settings.deckStudy?.[scope];
  const today = local?.dailyLimitsToday;
  const limits = today?.day === day ? { ...today.limits } : {};
  if (amount === null) delete limits[bucket];
  else limits[bucket] = amount;
  return editLocalScope(settings, scope, {
    dailyLimitsToday: Object.keys(limits).length ? { day, limits } : undefined,
  });
}

function presetValues(settings, name) {
  return {
    optionLabel: name,
    ...(settings.fsrsEnabled !== undefined && { fsrsEnabled: settings.fsrsEnabled }),
    ...(settings.fsrsRetention !== undefined && { fsrsRetention: settings.fsrsRetention }),
    ...(settings.fsrsLoadBalance !== undefined && { fsrsLoadBalance: settings.fsrsLoadBalance }),
    ...Object.fromEntries(answerTimerKeys.filter(key => settings[key] !== undefined).map(key => [key, settings[key]])),
    intervals: Object.fromEntries(Object.keys(grades).map(grade => [grade, gradeInterval(settings, grade)])),
    learningSteps: settings.learningSteps ?? null,
    relearningSteps: settings.relearningSteps ?? null,
    relearnInterval: settings.relearnInterval ?? null,
    dailyLimits: { new: defaultDailyLimit, review: defaultDailyLimit, ...settings.dailyLimits },
    burySiblings: Object.fromEntries(siblingQueues.map(queue => [queue, settings.burySiblings?.[queue] ?? false])),
    order: settings.order ?? 'original',
    orderSeed: settings.orderSeed ?? 0,
    reviewMix: settings.reviewMix ?? 'deck',
    interdayMix: settings.interdayMix ?? 'deck',
    reviewOrder: settings.reviewOrder ?? 'deck',
    newGather: settings.newGather ?? 'simulator',
    newSort: settings.newSort ?? 'gather-order',
  };
}

export function duplicateDeckStudyPreset(settings, scope, id, current, title, shared = settings.studyPresets) {
  const names = new Set(Object.values(shared ?? {}).map(preset => preset.optionLabel));
  const base = current.optionLabel || title;
  let index = 1;
  let name;
  do {
    const suffix = index === 1 ? 'のコピー' : `のコピー ${index}`;
    name = base.slice(0, 80 - suffix.length) + suffix;
    index++;
  } while (names.has(name));
  return selectDeckStudyPreset({
    ...settings, studyPresets: { ...settings.studyPresets, [id]: presetValues(current, name) },
  }, scope, id);
}

export function saveDeckStudyOptions(settings, scope, next, inherited, keepDailyLimits = false) {
  const id = scope === undefined ? settings.studyPresetId : settings.deckStudy?.[scope]?.studyPresetId;
  const preset = settings.studyPresets?.[id];
  const common = Object.fromEntries(['applyParentLimits', 'newCardsIgnoreReviewLimit']
    .filter(key => Object.hasOwn(next, key)).map(key => [key, next[key]]));
  if (preset) {
    return {
      ...editLocalScope(settings, scope, { dailyLimitsToday: next.dailyLimitsToday }), ...common,
      studyPresets: {
        ...settings.studyPresets,
        [id]: presetValues(keepDailyLimits ? { ...next, dailyLimits: preset.dailyLimits } : next,
          next.optionLabel?.trim() || preset.optionLabel),
      },
    };
  }
  if (scope === undefined) return { ...settings, ...next, ...(keepDailyLimits && { dailyLimits: settings.dailyLimits }) };
  const own = {};
  if (Boolean(next.fsrsEnabled) !== Boolean(inherited.fsrsEnabled)) own.fsrsEnabled = Boolean(next.fsrsEnabled);
  if (Boolean(next.fsrsLoadBalance) !== Boolean(inherited.fsrsLoadBalance)) own.fsrsLoadBalance = Boolean(next.fsrsLoadBalance);
  if ((next.fsrsRetention ?? null) !== (inherited.fsrsRetention ?? null)) own.fsrsRetention = next.fsrsRetention ?? null;
  for (const key of answerTimerKeys) {
    if ((next[key] ?? answerTimerDefaults[key]) !== (inherited[key] ?? answerTimerDefaults[key])) own[key] = next[key];
  }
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
  const local = settings.deckStudy?.[scope];
  if (local?.dailyLimitOverrides) own.dailyLimitOverrides = local.dailyLimitOverrides;
  if (keepDailyLimits) {
    if (local?.dailyLimits) own.dailyLimits = local.dailyLimits;
  } else {
    for (const bucket of dailyBuckets) {
      if (next.dailyLimits[bucket] !== (inherited.dailyLimits?.[bucket] ?? defaultDailyLimit)) {
        (own.dailyLimits ??= {})[bucket] = next.dailyLimits[bucket];
      }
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
  if ((next.newGather ?? 'simulator') !== (inherited.newGather ?? 'simulator')) own.newGather = next.newGather ?? 'simulator';
  if ((next.newSort ?? 'gather-order') !== (inherited.newSort ?? 'gather-order')) own.newSort = next.newSort ?? 'gather-order';
  if ((next.optionLabel ?? '') !== (inherited.optionLabel ?? '')) own.optionLabel = next.optionLabel;
  const deckStudy = { ...settings.deckStudy };
  if (Object.keys(own).length) deckStudy[scope] = own;
  else delete deckStudy[scope];
  return { ...settings, ...common, deckStudy };
}
