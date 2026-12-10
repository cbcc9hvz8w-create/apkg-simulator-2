import { sha1 } from '@noble/hashes/legacy.js';
import { BlobReader, BlobWriter, ZipWriter } from '@zip.js/zip.js';
import { openCollection, standaloneSqlite, unpackEntry } from './apkg.js';
import { readFields, fieldText } from './anki-protobuf.js';
import { openZip } from './zip-media.js';
import { writeSchedules } from './apkg-export-schedules.js';
import { writeDeckSettings } from './apkg-export-settings.js';

const encoder = new TextEncoder();
const collectionNames = ['collection.anki21b', 'collection.anki21', 'collection.anki2'];

function uintField(value) {
  const bytes = [];
  do {
    bytes.push((value & 127) | (value >= 128 ? 128 : 0));
    value >>>= 7;
  } while (value);
  return bytes;
}

function byteField(number, bytes) {
  return [new Uint8Array([...uintField(number * 8 + 2), ...uintField(bytes.byteLength)]), bytes];
}

function textField(number, text) {
  return byteField(number, encoder.encode(text));
}

function smallProto(...fields) {
  return new Uint8Array(fields.flatMap(bytes => [...bytes]));
}

function rawZstd(bytes) {
  const header = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0xa0, 0, 0, 0, 0]);
  new DataView(header.buffer).setUint32(5, bytes.byteLength, true);
  const chunks = [header];
  const blockSize = 128 * 1024;
  for (let offset = 0; offset < bytes.byteLength || offset === 0; offset += blockSize) {
    const block = bytes.subarray(offset, offset + blockSize);
    const tag = block.byteLength * 8 + Number(offset + block.byteLength === bytes.byteLength);
    chunks.push(new Uint8Array([tag, tag >>> 8, tag >>> 16]), block);
  }
  return new Blob(chunks);
}

function modernMedia(media, replacements) {
  const output = [];
  for (const [index, bytes] of (readFields(unpackEntry(media)).get(1) ?? []).entries()) {
    const fields = readFields(bytes);
    const data = replacements.get(String(fields.get(255)?.[0] ?? index));
    if (!data) {
      output.push(...byteField(1, bytes));
      continue;
    }
    const entry = [
      ...byteField(1, encoder.encode(fieldText(fields, 1))),
      new Uint8Array([16, ...uintField(data.byteLength)]),
      ...byteField(3, sha1(data)),
    ];
    if (fields.has(255)) entry.push(new Uint8Array([...uintField(255 * 8), ...uintField(Number(fields.get(255)[0]))]));
    const blob = new Blob(entry);
    output.push(new Uint8Array([...uintField(10), ...uintField(blob.size)]), blob);
  }
  return new Blob(output).arrayBuffer().then(buffer => rawZstd(new Uint8Array(buffer)));
}

function query(db, sql, bind = []) {
  return db.exec({ sql, bind, rowMode: 'object', returnValue: 'resultRows' });
}

function fieldTextForCache(value) {
  return value.replace(/<(?:style|script)\b[^>]*>[\s\S]*?<\/(?:style|script)>/gi, '')
    .replace(/<img\b[^>]*\bsrc=(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi, (_, a, b, c) => a ?? b ?? c)
    .replace(/<[^>]*>/g, '').replaceAll('&nbsp;', ' ').replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');
}

function firstFieldChecksum(value) {
  const checksum = sha1(encoder.encode(fieldTextForCache(value)));
  return new DataView(checksum.buffer, checksum.byteOffset, checksum.byteLength).getUint32(0);
}

function addBasicNotetype(db, card, modern, now) {
  const { name: templateName, question, answer } = card.template;
  const fieldNames = ['Front', 'Back'];
  const models = modern ? query(db, 'SELECT id,name FROM notetypes')
    : Object.values(JSON.parse(query(db, 'SELECT models FROM col')[0].models));
  const id = models.reduce((maximum, model) => Math.max(maximum, Number(model.id)), 0) + 1;
  const allowedName = 'APKG Simulator 基本';
  const existingNames = new Set(models.map(model => model.name.toLowerCase()));
  let name = allowedName;
  for (let suffix = 2; existingNames.has(name.toLowerCase()); suffix++) name = `${allowedName} ${suffix}`;

  if (modern) {
    const config = smallProto(...textField(3, card.css), ...byteField(8, new Uint8Array([16, 1, 26, 1, 0])));
    db.exec({ sql: 'INSERT INTO notetypes (id,name,mtime_secs,usn,config) VALUES (?,?,?,-1,?)',
      bind: [id, name, now, config] });
    const fieldConfig = smallProto(...textField(3, 'Arial'), [32, 20]);
    for (const [ordinal, field] of fieldNames.entries()) {
      db.exec({ sql: 'INSERT INTO fields (ntid,ord,name,config) VALUES (?,?,?,?)',
        bind: [id, ordinal, field, fieldConfig] });
    }
    const templateConfig = smallProto(...textField(1, question), ...textField(2, answer));
    db.exec({ sql: 'INSERT INTO templates (ntid,ord,name,mtime_secs,usn,config) VALUES (?,0,?,?,-1,?)',
      bind: [id, templateName, now, templateConfig] });
  } else {
    const model = {
      id, name, type: 0, mod: now, usn: -1, sortf: 0, did: null, css: card.css,
      latexPre: '', latexPost: '', latexsvg: false, req: [[0, 'any', [0]]],
      flds: fieldNames.map((field, ord) => ({ name: field, ord, sticky: false, rtl: false, font: 'Arial', size: 20 })),
      tmpls: [{ name: templateName, ord: 0, qfmt: question, afmt: answer, bqfmt: '', bafmt: '', did: null, bfont: '', bsize: 0 }],
    };
    db.exec({ sql: 'UPDATE col SET models=?',
      bind: [JSON.stringify(Object.fromEntries([...models, model].map(item => [item.id, item])))] });
  }
  return id;
}

function addCards(db, packageId, cards, modern, now) {
  const ids = new Map();
  if (!cards.length) return ids;
  const notetypeId = addBasicNotetype(db, cards[0], modern, now);
  const lastNote = query(db, 'SELECT max(id) AS id FROM notes')[0].id;
  const lastCard = query(db, 'SELECT max(id) AS id FROM cards')[0].id;
  let id = Math.max(lastNote, lastCard, 1_000_000_000_000);
  let position = query(db, 'SELECT max(due) AS position FROM cards WHERE type=0 AND odid=0')[0].position ?? 0;
  for (const card of cards) {
    id++;
    ids.set(card.id, id);
    position++;
    const guid = Array.from(sha1(encoder.encode(`${packageId}:${card.id}`)).subarray(0, 10),
      byte => byte.toString(16).padStart(2, '0')).join('');
    const { Front: front, Back: back } = card.fields;
    const tags = card.tags.length ? ` ${card.tags.join(' ')} ` : '';
    db.exec({ sql: 'INSERT INTO notes (id,guid,mid,mod,usn,tags,flds,sfld,csum,flags,data) VALUES (?,?,?,?,-1,?,?,?,?,0,\'\')',
      bind: [id, guid, notetypeId, now, tags, `${front}\x1f${back}`, fieldTextForCache(front), firstFieldChecksum(front)] });
    db.exec({
      sql: `INSERT INTO cards (id,nid,did,ord,mod,usn,type,queue,due,ivl,factor,reps,lapses,left,odue,odid,flags,data)
        VALUES (?,?,?,0,?,-1,0,0,?,0,0,0,0,0,0,0,0,'')`,
      bind: [id, id, card.deckId, now, position],
    });
  }
  return ids;
}

function updateNotes(db, edits, tagEdits, modern, now) {
  const models = modern ? undefined : JSON.parse(query(db, 'SELECT models FROM col')[0].models);
  const modelById = new Map();
  const changedNotes = new Map();
  const ids = new Set([...Object.keys(edits), ...Object.keys(tagEdits)]);
  for (const key of ids) {
    const note = query(db, 'SELECT n.id, n.mid, n.flds, n.tags FROM cards c JOIN notes n ON c.nid=n.id WHERE c.id=?', [Number(key)])[0];
    if (!note) throw new Error('元のAPKGで編集したカードが見つかりません。');
    const change = changedNotes.get(note.id) ?? { note };
    if (edits[key]) change.fields = edits[key];
    if (tagEdits[key]) change.tags = tagEdits[key];
    changedNotes.set(note.id, change);
  }
  for (const { note, fields: fieldEdits, tags: nextTags } of changedNotes.values()) {
    if (!modelById.has(note.mid)) {
      const model = modern
        ? {
          names: query(db, 'SELECT name FROM fields WHERE ntid=? ORDER BY ord', [note.mid]).map(row => row.name),
          sortIndex: Number(readFields(query(db, 'SELECT config FROM notetypes WHERE id=?', [note.mid])[0].config).get(2)?.[0] ?? 0),
        }
        : { names: models[note.mid].flds.map(field => field.name), sortIndex: models[note.mid].sortf };
      modelById.set(note.mid, model);
    }
    const { names, sortIndex } = modelById.get(note.mid);
    const values = note.flds.split('\x1f');
    const fields = fieldEdits ? names.map((name, index) => fieldEdits[name] ?? values[index] ?? '') : values;
    const tags = nextTags ? (nextTags.length ? ` ${nextTags.join(' ')} ` : '') : note.tags;
    db.exec({ sql: 'UPDATE notes SET flds=?,tags=?,sfld=?,csum=?,mod=?,usn=-1 WHERE id=?',
      bind: [fields.join('\x1f'), tags, fieldTextForCache(fields[sortIndex] ?? ''), firstFieldChecksum(fields[0] ?? ''), now, note.id] });
  }
}

function updateDeckNames(db, names, modern, now) {
  if (!Object.keys(names).length) return;
  if (modern) {
    // Move changed names out of the way before final names are applied.
    for (const id of Object.keys(names)) {
      db.exec({ sql: 'UPDATE decks SET name=? WHERE id=?', bind: [`APKG Simulator ${crypto.randomUUID()}`, Number(id)] });
    }
    for (const [id, name] of Object.entries(names)) {
      db.exec({ sql: 'UPDATE decks SET name=?,mtime_secs=?,usn=-1 WHERE id=?',
        bind: [name.replaceAll('::', '\x1f'), now, Number(id)] });
    }
  } else {
    const decks = JSON.parse(query(db, 'SELECT decks FROM col')[0].decks);
    for (const [id, name] of Object.entries(names)) {
      if (decks[id]) Object.assign(decks[id], { name, mod: now, usn: -1 });
    }
    db.exec({ sql: 'UPDATE col SET decks=?', bind: [JSON.stringify(decks)] });
  }
}

export async function writeApkg(sqlite, source, {
  packageId, edits = {}, tagEdits = {}, deckNames = {}, addedCards = [], schedules = [], deckSettings = [], replacements = new Map(),
} = {}, onProgress) {
  const zip = await openZip(source);
  try {
    const collection = collectionNames.find(name => zip.names.has(name));
    if (!collection) throw new Error('元のAPKGにAnkiのカードデータがありません。');
    let database;
    if (addedCards.length || schedules.length || deckSettings.length ||
        [edits, tagEdits, deckNames].some(values => Object.keys(values).length)) {
      const bytes = await zip.read(collection);
      const db = openCollection(sqlite, standaloneSqlite(unpackEntry(bytes)), true);
      try {
        const modern = query(db, "SELECT 1 FROM sqlite_master WHERE name='notetypes'").length > 0;
        const now = Math.floor(Date.now() / 1000);
        db.transaction(() => {
          updateNotes(db, edits, tagEdits, modern, now);
          updateDeckNames(db, deckNames, modern, now);
          const addedIds = addCards(db, packageId, addedCards, modern, now);
          writeSchedules(db, schedules, addedIds, now);
          writeDeckSettings(db, deckSettings, modern, now);
          db.exec({ sql: 'UPDATE col SET mod=?', bind: [Date.now()] });
        });
        const serialized = sqlite.capi.sqlite3_js_db_export(db.pointer);
        database = collection === 'collection.anki21b' ? rawZstd(serialized) : new Blob([serialized]);
      } finally {
        db.close();
      }
    }
    const modern = collection === 'collection.anki21b';
    const manifest = modern && replacements.size ? await modernMedia(await zip.read('media'), replacements) : undefined;
    const writer = new ZipWriter(new BlobWriter('application/zip'), { useWebWorkers: false, level: 0 });
    let count = 0;
    for (const path of zip.names) {
      const replacement = replacements.get(path);
      const blob = path === collection && database ? database
        : path === 'media' && manifest ? manifest
        : replacement ? modern ? rawZstd(replacement) : new Blob([replacement])
        : await zip.readBlob(path);
      await writer.add(path, new BlobReader(blob));
      onProgress?.(++count, zip.names.size);
    }
    return await writer.close();
  } finally {
    await zip.close();
  }
}
