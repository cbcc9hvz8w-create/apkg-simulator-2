import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basicCard, editedCards, editNote } from '../src/note-edits.js';

const template = { question: '{{cloze:Text}}', answer: '{{cloze:Text}}' };
const fields = { Text: '{{c1::上}} {{c2::下}}', Extra: '補足' };
const cards = [
  { id: 11, noteId: 1, cloze: true, template, fields },
  { id: 12, noteId: 1, cloze: true, template, fields },
  { id: 13, noteId: 2, cloze: true, template, fields },
];

test('editing propagates to exactly the sibling cards and leaves imports intact', () => {
  const result = editNote(cards, {}, 11, { Text: '{{c1::上側}} {{c2::下側}}', Extra: '更新', Unknown: 'ignore' });
  const changed = editedCards(cards, result);
  assert.equal(changed[0].fields.Extra, '更新');
  assert.equal(changed[1].fields.Extra, '更新');
  assert.equal(changed[1].fields.Unknown, undefined);
  assert.equal(changed[2], cards[2]);
  assert.equal(cards[0].fields.Extra, '補足');
});

test('cloze edit cannot remove or add an ordinal', () => {
  assert.throws(() => editNote(cards, {}, 11, { Text: '{{c1::上側}}' }), /番号を増減/);
  assert.throws(() => editNote(cards, {}, 11, { Text: '{{c1::上側}} {{c2::下側}} {{c3::別}}' }), /番号を増減/);
});


test('new cards preserve text and allocate a distinct local note id', () => {
  const imported = cards.map(item => ({ ...item, original: { type: 0, due: item.id } }));
  const card = basicCard(imported, 1, { Front: '<example>\n2 & 3', Back: '解答' });
  assert.equal(card.id, -1);
  assert.equal(card.noteId, -1);
  assert.equal(card.fields.Front, '&lt;example&gt;<br>2 &amp; 3');
  assert.equal(card.original.type, 0);
  assert.equal(card.original.due, 14);
  assert.throws(() => basicCard(imported, 1, { Front: '問題', Back: '   ' }), /問題と解答/);
});
