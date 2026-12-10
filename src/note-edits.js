import { clozeNumbers } from './cloze.mjs';

export function editedCards(cards, edits) {
  return cards.map(card => {
    const fields = edits[card.id];
    return fields ? { ...card, fields } : card;
  });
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
  return {
    id,
    noteId: id,
    deckId,
    tags: [],
    ordinal: 0,
    fields: { Front: textAsHtml(values.Front), Back: textAsHtml(values.Back) },
    template: { question: '{{Front}}', answer: '{{FrontSide}}<hr id="answer">{{Back}}' },
    css: '',
    cloze: false,
    original: { type: 0, queue: 0, due: position, flag: 0 },
  };
}
