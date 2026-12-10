import assert from 'node:assert/strict';
import { test } from 'node:test';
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
