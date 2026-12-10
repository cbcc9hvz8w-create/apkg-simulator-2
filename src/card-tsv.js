const columns = ['deck', 'noteId', 'cardId', 'noteType', 'cardType', 'tags'];

function cell(value) {
  return String(value ?? '').replaceAll('\t', ' ').replace(/\r\n?/g, '\n').replaceAll('\n', '\\n');
}

export function cardTsv(cards, deckNames) {
  const fieldNames = [...new Set(cards.flatMap(card => Object.keys(card.fields)))]
    .sort((a, b) => a.localeCompare(b, 'ja'));
  const header = [...columns, ...fieldNames.map(name => cell(`field:${name}`))].join('\t');
  const rows = cards.map(card => [
    deckNames.get(card.deckId), card.noteId, card.id, card.noteType, card.template.name,
    card.tags?.join(' '), ...fieldNames.map(name => card.fields[name]),
  ].map(cell).join('\t'));
  return new Blob(['\uFEFF', header, '\n', rows.join('\n'), '\n'], { type: 'text/tab-separated-values;charset=utf-8' });
}
