import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardSearch, normalizeSearch, sortBrowserCards } from '../src/card-search.js';

const items = [
  { deck: '内科 復習::循環器', tags: ['国試::2026'], flag: 2, learning: true, isDue: true, text: () => normalizeSearch('心臓の異常 A Ｂ') },
  { deck: '外科', tags: ['国試風'], flag: 0, newCard: true, text: () => normalizeSearch('肺の異常') },
];

test('combines search qualifiers, Japanese text, quotes and exclusions', () => {
  assert.deepEqual(items.filter(cardSearch('deck:"内科 復習" tag:国試 flag:２ "a b" is:due')), [items[0]]);
  assert.deepEqual(items.filter(cardSearch('異常 -is:learning')), [items[1]]);
  assert.deepEqual(items.filter(cardSearch('tag:国試風 -deck:外科')), []);
  assert.deepEqual(items.filter(cardSearch('is:new')), [items[1]]);
});

test('orders scheduled cards by due time before new cards, with an original-order tie breaker', () => {
  const item = (id, due, newCard) => ({ card: { id, original: { due: id } }, due, newCard });
  const cards = [item(3, 12, false), item(1, 0, true), item(2, 12, false), item(4, 10, false)];
  assert.deepEqual(sortBrowserCards(cards, 'due').map(x => x.card.id), [4, 2, 3, 1]);
  assert.deepEqual(sortBrowserCards(cards, 'original').map(x => x.card.id), [1, 2, 3, 4]);
});
