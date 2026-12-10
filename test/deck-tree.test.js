import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displayDeckNames, renameDeck } from '../src/deck-names.js';
import { deckTree } from '../src/deck-tree.js';

test('subdeck counts aggregate only on their own path and retain buried new cards', () => {
  const make = (id, deckId, queue = 0) => ({ id, deckId, original: { type: 0, queue } });
  const decks = new Map([[1, '外科'], [2, '外科::消化器'], [3, '外科学']]);
  const tree = deckTree(decks, [make(8, 2), make(9, 2, -2), make(10, 3, -1), make(11, 1)], { 8: { grade: 'good' } });
  assert.equal(tree.total, 4);
  assert.equal(tree.fresh, 2);
  const surgery = tree.children.get('外科');
  assert.equal(surgery.id, 1);
  assert.equal(surgery.total, 3);
  assert.equal(surgery.fresh, 2);
  assert.equal(surgery.children.get('消化器').fresh, 1);
  assert.equal(tree.children.get('外科学').fresh, 0);
});


test('renaming a parent keeps every ID and preserves names changed in its subtree', () => {
  const original = new Map([[1, '親'], [2, '親::子'], [3, '親::子::孫'], [4, '別']]);
  const child = renameDeck(original, undefined, 2, ' 新しい子 ');
  const parent = renameDeck(original, child, 1, '新しい親');
  const displayed = displayDeckNames(original, parent);
  assert.deepEqual([...displayed], [[1, '新しい親'], [2, '新しい親::新しい子'], [3, '新しい親::新しい子::孫'], [4, '別']]);
  assert.equal(original.get(3), '親::子::孫');
  assert.equal(displayDeckNames(original, renameDeck(original, parent, 2, '子')).get(3), '新しい親::子::孫');
});

test('duplicate and invalid sibling names are rejected even under an implicit parent', () => {
  const original = new Map([[1, '親::A'], [2, '親::B::孫'], [3, '別::B']]);
  assert.throws(() => renameDeck(original, {}, 1, 'ｂ'), /同じ階層/);
  assert.throws(() => renameDeck(original, {}, 1, '親::新しい名前'), /使えません/);
  assert.equal(displayDeckNames(original, renameDeck(original, {}, 1, 'C')).get(3), '別::B');
});
