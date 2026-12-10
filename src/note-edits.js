import { makeBasicCard } from '../sync/card-changes.mjs';
import { clozeNumbers } from './cloze.mjs';

export function editedCards(cards, edits, tagEdits) {
  return cards.map(card => {
    const fields = edits[card.id];
    const tags = tagEdits?.[card.id];
    return fields || tags ? { ...card, fields: fields ?? card.fields, tags: tags ?? card.tags } : card;
  });
}

export function editNoteTags(sourceCards, previousEdits, selectedIds, input, removing) {
  const requested = new Map();
  for (const tag of input.trim().split(/\s+/u).filter(Boolean)) {
    if (!requested.has(tag.toLowerCase())) requested.set(tag.toLowerCase(), tag);
  }
  const selected = new Set(selectedIds);
  const notes = new Set();
  let found = 0;
  for (const card of sourceCards) {
    if (!selected.has(card.id)) continue;
    notes.add(card.noteId ?? card.id);
    found++;
  }
  if (!requested.size || found !== selected.size) throw new Error('タグと対象カードを確認してください。');
  const next = { ...previousEdits };
  let changed = false;
  for (const card of sourceCards) {
    if (!notes.has(card.noteId ?? card.id)) continue;
    const original = card.tags ?? [];
    const before = previousEdits?.[card.id] ?? original;
    const existing = new Set(before.map(tag => tag.toLowerCase()));
    const after = removing ? before.filter(tag => !requested.has(tag.toLowerCase()))
      : [...before, ...[...requested].filter(([key]) => !existing.has(key)).map(([, tag]) => tag)];
    if (after.length === before.length) continue;
    changed = true;
    if (after.length === original.length && after.every((tag, i) => tag === original[i])) delete next[card.id];
    else next[card.id] = after;
  }
  return { changed, tags: next, notes: notes.size };
}

function clozeFields(card) {
  const templates = `${card.template.question}\n${card.template.answer}`;
  return [...new Set(Array.from(templates.matchAll(/\{\{(?:[^{}:]+:)*cloze:([^{}:]+)\}\}/gi),
    match => match[1].trim()))];
}

function clozeOrdinals(card, fields) {
  return [...new Set(clozeFields(card).flatMap(name => clozeNumbers(fields[name] ?? '')))]
    .sort((a, b) => a - b).join(',');
}

export function editNote(cards, edits, cardId, updatedFields) {
  const card = cards.find(item => item.id === cardId);
  if (!card) throw new Error('カードが見つかりません。');
  if (card.cloze && card.noteId === undefined) {
    throw new Error('以前に読み込んだ穴埋めカードです。同じAPKGを読み込み直してから編集してください。');
  }

  const fields = Object.fromEntries(Object.keys(card.fields).map(name => [name, String(updatedFields[name] ?? '')]));
  if (card.cloze && clozeOrdinals(card, fields) !== clozeOrdinals(card, card.fields)) {
    throw new Error('穴埋めの番号を増減せずに編集してください。');
  }
  const siblings = card.noteId === undefined ? [card] : cards.filter(item => item.noteId === card.noteId);
  const next = { ...edits };
  for (const item of siblings) next[item.id] = fields;
  return next;
}

function textAsHtml(text) {
  return text.trim().replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replace(/\r?\n/g, '<br>');
}

export function basicCard(cards, deckId, values) {
  if (!values.Front?.trim() || !values.Back?.trim()) {
    throw new Error('問題と解答を入力してください。');
  }
  const id = cards.reduce((minimum, card) => Math.min(minimum, card.id, card.noteId ?? card.id), 0) - 1;
  const position = cards.reduce((last, card) =>
    card.original.type === 0 ? Math.max(last, card.original.due) : last, 0) + 1;
  return makeBasicCard({ id, deckId, position, fields: { Front: textAsHtml(values.Front), Back: textAsHtml(values.Back) } });
}
