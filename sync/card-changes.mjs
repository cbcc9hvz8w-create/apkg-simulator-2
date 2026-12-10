const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fieldValues = value => record(value) && Object.values(value).every(field => typeof field === 'string');

export function makeBasicCard({ id, deckId, position, fields }) {
  return {
    id, noteId: id, deckId, tags: [], ordinal: 0, fields, noteType: '基本',
    template: { name: 'カード1', question: '{{Front}}', answer: '{{FrontSide}}<hr id="answer">{{Back}}' },
    css: '', cloze: false,
    original: { type: 0, queue: 0, due: position, flag: 0 },
  };
}

export function readCardChanges(progress) {
  const tagEdits = progress?.settings?.tagEdits;
  const hasTagEdits = Boolean(Object.keys(tagEdits ?? {}).length);
  if (!progress?.addedCards?.length && !Object.keys(progress?.edits ?? {}).length && !hasTagEdits) return undefined;
  return {
    edits: progress.edits ?? {},
    ...(hasTagEdits && { tagEdits }),
    added: (progress.addedCards ?? []).map(({ id, deckId, original, fields }) => ({
      id, deckId, position: original.due, fields,
    })),
  };
}

export function validateCardChanges(value, originalCards, allowedDecks) {
  if (!record(value) || !Array.isArray(value.added) || !record(value.edits) ||
      Object.keys(value).some(key => !['added', 'edits', 'tagEdits'].includes(key))) return false;
  const added = new Map();
  for (const card of value.added) {
    if (!record(card) || Object.keys(card).length !== 4 || !Number.isSafeInteger(card.id) || card.id >= 0 ||
        added.has(card.id) || !Number.isSafeInteger(card.deckId) || card.deckId <= 0 ||
        (allowedDecks && !allowedDecks.has(card.deckId)) || !Number.isSafeInteger(card.position) || card.position <= 0 ||
        !fieldValues(card.fields) || !basicFields(card.fields)) return false;
    added.set(card.id, card.fields);
  }
  if (value.tagEdits !== undefined && (!record(value.tagEdits) || !Object.entries(value.tagEdits).every(([key, tags]) => {
    const id = Number(key);
    return Number.isSafeInteger(id) && id !== 0 && String(id) === key &&
      (id < 0 ? added.has(id) : !originalCards || originalCards.has(id)) &&
      Array.isArray(tags) && tags.every(tag => typeof tag === 'string' && /^\S+$/u.test(tag));
  }))) return false;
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
