import { openZip } from './zip-media.js';
import { decompress } from 'fzstd';
import { fieldText, readFields } from './anki-protobuf.js';
import { affectsScheduling, selectFsrsHistory } from './anki-fsrs-history.js';
import { legacyDeckSettings, modernDeckSettings } from './anki-deck-settings.js';

const decoder = new TextDecoder();
const COLLECTIONS = ['collection.anki21b', 'collection.anki21', 'collection.anki2'];

export function unpackEntry(bytes) {
  const isZstd = bytes[0] === 0x28 && bytes[1] === 0xb5 && bytes[2] === 0x2f && bytes[3] === 0xfd;
  return isZstd ? decompress(bytes) : bytes;
}

function rows(db, sql) {
  return db.exec({ sql, rowMode: 'object', returnValue: 'resultRows' });
}

export function openCollection(sqlite, bytes, writable = false) {
  const { capi, wasm } = sqlite;
  const db = new sqlite.oo1.DB(':memory:');
  try {
    // We only read by numeric keys, so no query uses the text index's ordering.
    db.checkRc(capi.sqlite3_create_collation_v2(db.pointer, 'unicase', capi.SQLITE_UTF8, 0,
      (_, leftSize, left, rightSize, right) => {
        const memory = wasm.heap8u();
        const a = decoder.decode(memory.subarray(left, left + leftSize));
        const b = decoder.decode(memory.subarray(right, right + rightSize));
        return a.localeCompare(b, 'und', { sensitivity: 'accent' });
      }, 0));
    const memory = capi.sqlite3_malloc(bytes.length);
    if (!memory) throw new Error('APKGを開くためのメモリが不足しています。');
    wasm.heap8u().set(bytes, memory);
    db.checkRc(capi.sqlite3_deserialize(db.pointer, 'main', memory, bytes.length, bytes.length,
      capi.SQLITE_DESERIALIZE_FREEONCLOSE | (writable ? capi.SQLITE_DESERIALIZE_RESIZEABLE : capi.SQLITE_DESERIALIZE_READONLY)));
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function modernModels(db) {
  const models = new Map(rows(db, 'SELECT id, name, config FROM notetypes NOT INDEXED').map(row => {
    const config = readFields(row.config);
    return [row.id, { name: row.name, fields: [], templates: [], css: fieldText(config, 3), cloze: config.get(1)?.[0] === 1n }];
  }));
  for (const { ntid, ord, name } of rows(db, 'SELECT ntid, ord, name FROM fields NOT INDEXED')) {
    const model = models.get(ntid);
    if (model) model.fields[ord] = name;
  }
  for (const { ntid, ord, name, config } of rows(db, 'SELECT ntid, ord, name, config FROM templates NOT INDEXED')) {
    const model = models.get(ntid);
    if (!model) continue;
    const fields = readFields(config);
    model.templates[ord] = { name, question: fieldText(fields, 1), answer: fieldText(fields, 2) };
  }
  return models;
}

function legacyModels(models) {
  return new Map(Object.values(JSON.parse(models)).map(model => [model.id, {
    name: model.name,
    cloze: model.type === 1,
    css: model.css ?? '',
    fields: Object.fromEntries(model.flds.map(field => [field.ord, field.name])),
    templates: Object.fromEntries(model.tmpls.map(template => [template.ord, {
      name: template.name,
      question: template.qfmt,
      answer: template.afmt,
    }])),
  }]));
}

function mediaIndex(bytes, names) {
  const files = new Map();
  if (!bytes) return files;
  const manifest = unpackEntry(bytes);
  const text = decoder.decode(manifest);
  const mappings = text.trimStart().startsWith('{')
    ? Object.entries(JSON.parse(text))
    : (readFields(manifest).get(1) ?? []).map((item, index) => {
      const fields = readFields(item);
      return [String(fields.get(255)?.[0] ?? index), fieldText(fields, 1)];
    });
  for (const [index, name] of mappings) {
    if (!/^\d+$/.test(index) || !name || !names.has(index) || files.has(name)) {
      throw new Error('APKGに含まれるメディアの一覧を読み取れません。');
    }
    files.set(name, index);
  }
  return files;
}

export function standaloneSqlite(bytes) {
  if (decoder.decode(bytes.subarray(0, 16)) !== 'SQLite format 3\0') {
    throw new Error('APKGに有効なカードデータがありません。');
  }
  if (bytes[18] !== 2 || bytes[19] !== 2) return bytes;
  // Anki exports one complete SQLite file, without a separate WAL journal.
  // SQLite opens the standalone copy in rollback-journal mode.
  const copy = bytes.slice();
  copy[18] = copy[19] = 1;
  return copy;
}

export async function readApkg(sql, file) {
  const zip = await openZip(file);
  try {
    const collection = COLLECTIONS.find(name => zip.names.has(name));
    if (!collection) throw new Error('このファイルにAnkiのカードが見つかりません。');
    const [database, manifest] = await Promise.all([zip.read(collection), zip.read('media')]);
    const media = mediaIndex(manifest, zip.names);
    return { ...readCollection(sql, database), format: collection, mediaIndex: media };
  } finally {
    await zip.close();
  }
}

function readFsrsCardData(text) {
  if (!text || text === '{}') return {};
  try {
    const { s, d, dr, decay, lrt } = JSON.parse(text);
    const lastReviewSeconds = Number.isSafeInteger(lrt) && lrt > 0 ? lrt : undefined;
    if (!(Number.isFinite(s) && s > 0 && Number.isFinite(d) && d >= 1 && d <= 10)) {
      return lastReviewSeconds === undefined ? {} : { lastReviewSeconds };
    }
    return { memoryState: {
      stability: s, difficulty: d,
      ...(Number.isFinite(dr) && dr > 0 && dr <= 1 && { desiredRetention: dr }),
      ...(Number.isFinite(decay) && decay > 0 && { decay }),
      ...(lastReviewSeconds !== undefined && { lastReviewSeconds }),
    } };
  } catch {
    return {};
  }
}

function readFsrsHistory(db, cards, presets) {
  const columns = new Set(rows(db, 'PRAGMA table_info(revlog)').map(column => column.name));
  if (!['id', 'cid', 'ease', 'ivl', 'factor', 'type'].every(column => columns.has(column))) return;
  const unsupplied = new Map(cards.filter(({ original }) =>
    original.type !== 0 && !original.memoryState?.lastReviewSeconds).map(card => [card.id, card]));
  if (!unsupplied.size) return;

  // Read one card at a time to avoid holding the whole SQLite history in memory.
  let currentId;
  let entries = [];
  let lastReviewSeconds;
  function keepCardHistory() {
    const card = unsupplied.get(currentId);
    if (!card) return;
    if (card.original.lastReviewSeconds === undefined && lastReviewSeconds !== undefined) {
      card.original.lastReviewSeconds = lastReviewSeconds;
    }
    if (!card.original.memoryState) {
      const history = selectFsrsHistory(entries, presets?.get(card.deckId)?.fsrs?.ignoreReviewsBefore);
      if (history) card.original.fsrsHistory = history;
    }
  }

  db.exec({
    sql: `SELECT r.cid, r.id, r.ease, r.ivl, r.factor, r.type
      FROM revlog r JOIN cards c ON c.id = r.cid
      WHERE c.type != 0 ORDER BY r.cid, r.id`,
    rowMode: 'array',
    callback: ([cardId, time, rating, interval, easeFactor, kind]) => {
      if (cardId !== currentId) {
        keepCardHistory();
        currentId = cardId;
        entries = [];
        lastReviewSeconds = undefined;
      }
      const card = unsupplied.get(cardId);
      if (!card || !Number.isSafeInteger(time) || time <= 0 ||
          ![rating, interval, easeFactor, kind].every(Number.isSafeInteger)) return;
      const entry = { time, rating, interval, easeFactor, kind };
      if (affectsScheduling(entry)) lastReviewSeconds = Math.floor(time / 1000);
      if (!card.original.memoryState) entries.push(entry);
    },
  });
  keepCardHistory();
}

function readCollection(sql, bytes) {
  const db = openCollection(sql, standaloneSqlite(unpackEntry(bytes)));
  try {
    const [col] = rows(db, 'SELECT crt, models, decks FROM col');
    const modern = rows(db, "SELECT 1 FROM sqlite_master WHERE name = 'notetypes'").length > 0;
    const models = modern ? modernModels(db) : legacyModels(col.models);
    const deckRows = modern ? rows(db, 'SELECT id, name FROM decks NOT INDEXED') : Object.values(JSON.parse(col.decks));
    const decks = new Map(deckRows.map(deck => [deck.id, deck.name.replaceAll('\x1f', '::')]));
    let originalDeckSettings;
    try {
      originalDeckSettings = modern
        ? modernDeckSettings(rows(db, 'SELECT id, kind FROM decks NOT INDEXED'), rows(db, 'SELECT id, name, config FROM deck_config NOT INDEXED'))
        : legacyDeckSettings(deckRows, Object.values(JSON.parse(rows(db, 'SELECT dconf FROM col')[0].dconf)));
    } catch { /* Deck settings are optional in exports and older APKGs. */ }

    const cards = rows(db, `SELECT c.id, c.did, c.ord, c.type, c.queue, c.due, c.ivl, c.factor, c.mod,
      c.odue, c.odid, c.reps, c.lapses, c.flags, c.data, c."left" AS remaining_steps, n.flds, n.mid, n.id AS note_id, n.tags
      FROM cards c JOIN notes n ON c.nid = n.id ORDER BY c.id`).map(row => {
      const model = models.get(row.mid);
      const template = model?.templates[model.cloze ? 0 : row.ord];
      if (!template || !decks.has(row.did)) throw new Error('カードのデッキかテンプレートが見つかりません。');
      const values = row.flds.split('\x1f');
      return {
        id: row.id,
        noteId: row.note_id,
        deckId: row.did,
        tags: row.tags.trim().split(/\s+/).filter(Boolean),
        ordinal: row.ord,
        fields: Object.fromEntries(Object.entries(model.fields).map(([index, name]) => [name, values[index] ?? ''])),
        noteType: model.name,
        template,
        css: model.css,
        cloze: model.cloze,
        original: {
          type: row.type,
          queue: row.queue,
          due: row.due,
          interval: row.ivl,
          easeFactor: row.factor,
          modifiedAt: row.mod,
          originalDue: row.odue,
          originalDeckId: row.odid,
          reps: row.reps,
          lapses: row.lapses,
          remainingSteps: row.remaining_steps,
          flag: row.flags & 7,
          ...readFsrsCardData(row.data),
        },
      };
    });
    if (!cards.length) throw new Error('カードが入っていないAPKGです。');
    readFsrsHistory(db, cards, originalDeckSettings);
    return { createdAt: col.crt, decks, cards, originalDeckSettings };
  } finally {
    db.close();
  }
}
