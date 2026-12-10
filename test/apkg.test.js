import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import initSqlite from '@sqlite.org/sqlite-wasm';
import { readApkg, unpackEntry } from '../src/apkg.js';

const sql = await initSqlite();
const fixture = (name) => readFileSync(new URL(`fixtures/${name}.apkg`, import.meta.url));
const read = (name) => readApkg(sql, fixture(name));

test('prefers the real modern Anki 25.09 database to the legacy notice', () => {
  const deck = read('modern');
  assert.equal(deck.format, 'collection.anki21b');
  assert.equal(deck.cards.length, 3);
  assert.deepEqual(deck.cards.map(card => card.fields.Front).sort(), [
    '<h2>検証問題 1</h2>', '<h2>検証問題 2</h2>', '<h2>検証問題 3</h2>',
  ]);
  assert.equal(new Set(deck.cards.map(card => card.deckId)).size, 2);
  assert.ok(deck.cards.every(card => card.template.answer.includes('{{FrontSide}}')));
});

test('retains imported CSS, media and Anki flags', () => {
  const deck = read('modern-media');
  assert.equal(deck.cards[0].original.flag, 1);
  assert.match(deck.cards[0].template.question, /_exam-colors\.css/);
  assert.match(new TextDecoder().decode(unpackEntry(deck.media.get('_exam-colors.css'))), /color/);
});

test('also reads legacy JSON templates and media', () => {
  const deck = read('legacy');
  assert.equal(deck.cards.length, 3);
  assert.equal(deck.cards.filter(card => card.cloze).length, 2);
  assert.equal(deck.media.size, 2);
});
