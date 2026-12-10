import { newGatherOrders, newDisplayOrders, reviewOrders, reviewMixes, interdayMixes } from './anki-deck-settings.js';
import { encodeBlob, encodeFloat, encodeFloats, encodeInteger, readFields, replaceFields } from './anki-protobuf.js';

const minuteMultipliers = { minute: 1, hour: 60, day: 1440 };
const integerFields = {
  newLimit: 9, reviewLimit: 10, good: 18, easy: 19, newGather: 34, newSort: 32, newMix: 30,
  reviewOrder: 33, interdayMix: 31, timer: 25, stopTimerOnAnswer: 38, maxTaken: 24,
  buryNew: 27, buryReview: 28, buryInterday: 29,
};
const floatFields = { secondsToShowQuestion: 41, desiredRetention: 37 };

function defined(fields) {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

function minutes(interval) {
  return interval.amount * minuteMultipliers[interval.unit];
}

function steps(multiple, single) {
  if (Array.isArray(multiple)) return multiple.map(minutes);
  if (single) return [minutes(single)];
  return single === null && multiple === null ? [] : undefined;
}

function enumValue(values, value) {
  const match = Object.entries(values).find(([, name]) => name === value);
  return match ? Number(match[0]) : undefined;
}

function nativeLimit(value) {
  return value === 0 ? 9999 : value;
}

export function apkgDeckSettings(settings, deckOptions, deckIds) {
  return Array.from(deckIds).flatMap(id => {
    const current = deckOptions.forDeck(id);
    const limits = deckOptions.limitSources(id);
    const presetLimits = { ...current.dailyLimits };
    for (const bucket of Object.keys(limits.deck)) presetLimits[bucket] = limits.preset?.[bucket];
    const reviewOrder = current.reviewOrder === 'deck' ? undefined
      : enumValue(reviewOrders, current.reviewOrder);
    const fields = defined({
      learn: steps(current.learningSteps, current.intervals?.again),
      relearn: steps(current.relearningSteps, current.relearnInterval),
      good: current.intervals?.good?.unit === 'day' ? current.intervals.good.amount : undefined,
      easy: current.intervals?.easy?.unit === 'day' ? current.intervals.easy.amount : undefined,
      newLimit: nativeLimit(presetLimits.new),
      reviewLimit: nativeLimit(presetLimits.review),
      newGather: enumValue(newGatherOrders, current.newGather),
      newSort: enumValue(newDisplayOrders, current.newSort) ?? (current.order === 'shuffle' ? 4 : undefined),
      newMix: enumValue(reviewMixes, current.reviewMix),
      interdayMix: enumValue(interdayMixes, current.interdayMix),
      reviewOrder: reviewOrder ?? (current.order === 'shuffle' ? 8 : undefined),
      buryNew: current.burySiblings?.new,
      buryReview: current.burySiblings?.review,
      buryInterday: current.burySiblings?.interday,
      timer: current.showTimer,
      stopTimerOnAnswer: current.stopTimerOnAnswer,
      maxTaken: current.maximumAnswerSeconds > 0 ? current.maximumAnswerSeconds : undefined,
      secondsToShowQuestion: current.secondsToShowQuestion,
      desiredRetention: current.fsrsRetention ?? undefined,
    });
    const overrides = defined({ newLimit: nativeLimit(limits.deck.new), reviewLimit: nativeLimit(limits.deck.review) });
    const preset = settings.studyPresets?.[current.studyPresetId];
    if (!Object.keys(fields).length && !Object.keys(overrides).length && !preset) return [];
    return [{ id, fields, overrides, presetName: preset?.optionLabel }];
  });
}

function updateLegacyPreset(preset, fields) {
  return {
    ...preset,
    ...defined({
      timer: fields.timer === undefined ? undefined : Number(fields.timer),
      stopTimerOnAnswer: fields.stopTimerOnAnswer, maxTaken: fields.maxTaken,
      secondsToShowQuestion: fields.secondsToShowQuestion,
      questionAction: fields.secondsToShowQuestion > 0 ? 0 : undefined,
      newGatherPriority: fields.newGather, newSortOrder: fields.newSort, newMix: fields.newMix,
      interdayLearningMix: fields.interdayMix, reviewOrder: fields.reviewOrder,
      buryInterdayLearning: fields.buryInterday, desiredRetention: fields.desiredRetention,
    }),
    new: {
      ...preset.new,
      ...defined({ delays: fields.learn, perDay: fields.newLimit, bury: fields.buryNew }),
      ints: [fields.good ?? preset.new.ints[0], fields.easy ?? preset.new.ints[1], ...preset.new.ints.slice(2)],
    },
    lapse: { ...preset.lapse, ...defined({ delays: fields.relearn }) },
    rev: { ...preset.rev, ...defined({ perDay: fields.reviewLimit, bury: fields.buryReview }) },
  };
}

function updateModernPreset(source, fields) {
  const changes = new Map();
  for (const [name, number] of Object.entries(integerFields)) {
    if (fields[name] !== undefined) changes.set(number, encodeInteger(number, fields[name]));
  }
  for (const [name, number] of Object.entries(floatFields)) {
    if (fields[name] !== undefined) changes.set(number, encodeFloat(number, fields[name]));
  }
  if (fields.learn !== undefined) changes.set(1, encodeFloats(1, fields.learn));
  if (fields.relearn !== undefined) changes.set(2, encodeFloats(2, fields.relearn));
  if (fields.secondsToShowQuestion > 0) changes.set(36, encodeInteger(36, 0));
  return replaceFields(source, changes);
}

function query(db, sql) {
  return db.exec({ sql, rowMode: 'object', returnValue: 'resultRows' });
}

export function writeDeckSettings(db, requested, modern, now) {
  if (!requested.length) return;
  const original = modern ? undefined : query(db, 'SELECT decks, dconf FROM col')[0];
  const decks = modern ? query(db, 'SELECT id,kind FROM decks') : Object.values(JSON.parse(original.decks));
  const presets = modern ? query(db, 'SELECT id,name,config FROM deck_config') : Object.values(JSON.parse(original.dconf));
  const decksById = new Map(decks.map(deck => [Number(deck.id), deck]));
  const presetsById = new Map(presets.map(preset => [Number(preset.id), preset]));
  const names = new Set(presets.map(preset => preset.name.toLowerCase()));
  let nextId = Math.max(1, ...presetsById.keys());
  const copies = new Map();

  for (const { id, fields, overrides, presetName } of requested) {
    const deck = decksById.get(id);
    if (!deck || (!modern && deck.dyn)) continue;
    const normal = modern ? readFields(deck.kind).get(1)?.[0] : undefined;
    if (modern && !normal) continue;
    const originalId = modern ? Number(readFields(normal).get(1)?.at(-1) ?? 1) : Number(deck.conf ?? 1);
    const assigned = presetsById.get(originalId) ?? presetsById.get(1);
    let outputId = originalId;
    if (Object.keys(fields).length || presetName) {
      if (!assigned) throw new Error('元のAnkiプリセットが見つかりません。');
      const key = JSON.stringify([assigned.id, fields, presetName ?? null]);
      if (!copies.has(key)) {
        const base = presetName || `${assigned.name} (APKG Simulator)`;
        let name = base;
        for (let suffix = 2; names.has(name.toLowerCase()); suffix++) name = `${base} ${suffix}`;
        names.add(name.toLowerCase());
        const copyId = ++nextId;
        if (modern) {
          db.exec({ sql: 'INSERT INTO deck_config (id,name,mtime_secs,usn,config) VALUES (?,?,?,-1,?)',
            bind: [copyId, name, now, updateModernPreset(assigned.config, fields)] });
        } else {
          presets.push({ ...updateLegacyPreset(assigned, fields), id: copyId, name, mod: now, usn: -1 });
        }
        copies.set(key, copyId);
      }
      outputId = copies.get(key);
    }

    if (modern) {
      const changes = new Map([[1, encodeInteger(1, outputId)]]);
      if (overrides.newLimit !== undefined) changes.set(7, encodeInteger(7, overrides.newLimit));
      if (overrides.reviewLimit !== undefined) changes.set(6, encodeInteger(6, overrides.reviewLimit));
      const kind = replaceFields(deck.kind, new Map([[1, encodeBlob(1, replaceFields(normal, changes))]]));
      db.exec({ sql: 'UPDATE decks SET kind=?,mtime_secs=?,usn=-1 WHERE id=?', bind: [kind, now, id] });
    } else Object.assign(deck, overrides, { conf: outputId, mod: now, usn: -1 });
  }

  if (!modern) {
    const keyed = rows => JSON.stringify(Object.fromEntries(rows.map(row => [row.id, row])));
    db.exec({ sql: 'UPDATE col SET decks=?,dconf=?', bind: [keyed(decks), keyed(presets)] });
  }
}
