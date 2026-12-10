import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import initSqlite from '@sqlite.org/sqlite-wasm';
import { readApkg, unpackEntry } from '../src/apkg.js';
import { packageMedia } from '../src/zip-media.js';
import { packageId } from '../src/package-id.js';

const sql = await initSqlite();
const fixture = name => readFileSync(new URL(`fixtures/${name}.apkg`, import.meta.url));
const archive = name => new Blob([fixture(name)]);
const read = name => readApkg(sql, archive(name));

test('prefers the real modern Anki 25.09 database to the legacy notice', async () => {
  const deck = await read('modern');
  assert.equal(deck.format, 'collection.anki21b');
  assert.equal(deck.cards.length, 3);
  assert.deepEqual(deck.cards.map(card => card.fields.Front).sort(), [
    '<h2>検証問題 1</h2>', '<h2>検証問題 2</h2>', '<h2>検証問題 3</h2>',
  ]);
  assert.equal(new Set(deck.cards.map(card => card.deckId)).size, 2);
  assert.ok(deck.cards.every(card => card.template.answer.includes('{{FrontSide}}')));
});

test('locates imported CSS without expanding media during import', async () => {
  const file = archive('modern-media');
  const deck = await readApkg(sql, file);
  assert.equal(deck.cards[0].original.flag, 1);
  assert.match(deck.cards[0].template.question, /_exam-colors\.css/);
  assert.equal(deck.media, undefined);
  assert.equal(deck.mediaIndex.get('_exam-colors.css'), '0');
  const media = packageMedia(file, deck.mediaIndex);
  try {
    const bytes = await media.read('_exam-colors.css');
    assert.match(new TextDecoder().decode(unpackEntry(bytes)), /color/);
    assert.equal(await media.read('_exam-colors.css'), bytes);
    assert.equal(await media.read('unlisted.png'), undefined);
  } finally {
    await media.close();
  }
});

test('also reads legacy JSON templates and media', async () => {
  const file = archive('legacy');
  const deck = await readApkg(sql, file);
  assert.equal(deck.cards.length, 3);
  assert.equal(deck.cards.filter(card => card.cloze).length, 2);
  assert.equal(deck.mediaIndex.size, 2);
  const media = packageMedia(file, deck.mediaIndex);
  try {
    const bytes = await media.read('roundtrip.png');
    assert.deepEqual(Array.from(bytes.subarray(0, 4)), [137, 80, 78, 71]);
  } finally {
    await media.close();
  }
});

test('streamed hashing preserves earlier saved APKG identifiers', async () => {
  const bytes = fixture('legacy');
  assert.equal(await packageId(new Blob([bytes])), createHash('sha256').update(bytes).digest('hex'));
  const example = new Uint8Array([1, 2, 3]);
  const legacy = packageMedia(undefined, undefined, new Map([['image.png', example]]));
  assert.equal(await legacy.read('image.png'), example);
  await legacy.close();
  assert.equal(await legacy.read('image.png'), undefined);
});
