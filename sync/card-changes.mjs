const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fieldValues = value => record(value) && Object.values(value).every(field => typeof field === 'string');

export function makeBasicCard({ id, deckId, position, fields }) {
  return {
    id, noteId: id, deckId, tags: [], ordinal: 0, fields,
    template: { question: '{{Front}}', answer: '{{FrontSide}}<hr id="answer">{{Back}}' },
    css: '', cloze: false,
    original: { type: 0, queue: 0, due: position, flag: 0 },
  };
}

export function readCardChanges(progress) {
  if (!progress?.addedCards?.length && !Object.keys(progress?.edits ?? {}).length) return undefined;
  return {
    edits: progress.edits ?? {},
    added: (progress.addedCards ?? []).map(({ id, deckId, original, fields }) => ({
      id, deckId, position: original.due, fields,
    })),
  };
}

export function validateCardChanges(value, originalCards, allowedDecks) {
  if (!record(value) || Object.keys(value).length !== 2 || !Array.isArray(value.added) || !record(value.edits)) return false;
  const added = new Map();
  for (const card of value.added) {
    if (!record(card) || Object.keys(card).length !== 4 || !Number.isSafeInteger(card.id) || card.id >= 0 ||
        added.has(card.id) || !Number.isSafeInteger(card.deckId) || card.deckId <= 0 ||
        (allowedDecks && !allowedDecks.has(card.deckId)) || !Number.isSafeInteger(card.position) || card.position <= 0 ||
        !fieldValues(card.fields) || !basicFields(card.fields)) return false;
    added.set(card.id, card.fields);
  }
  return Object.entries(value.edits).every(([key, fields]) => {
    const id = Number(key);
    if (!Number.isSafeInteger(id) || String(id) !== key || id === 0 || !fieldValues(fields)) return false;
    if (id < 0) return added.has(id) && basicFields(fields);
    if (originalCards && !originalCards.has(id)) return false;
    const original = originalCards instanceof Map ? originalCards.get(id)?.fields : undefined;
    return !original || Object.keys(original).length === Object.keys(fields).length &&
      Object.keys(original).every(name => Object.hasOwn(fields, name));
  });
}

function basicFields(fields) {
  return Object.keys(fields).length === 2 && Object.hasOwn(fields, 'Front') && Object.hasOwn(fields, 'Back');
}
