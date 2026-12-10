const separator = '::';

export function displayDeckNames(decks, overrides) {
  if (!overrides || !Object.keys(overrides).length) return decks;
  const ids = new Map([...decks].map(([id, name]) => [name, id]));
  return new Map([...decks].map(([id, name]) => {
    const parts = name.split(separator);
    const renamed = parts.map((part, index) => {
      const ancestor = ids.get(parts.slice(0, index + 1).join(separator));
      return overrides[ancestor] ?? part;
    });
    return [id, renamed.join(separator)];
  }));
}

const comparable = value => value.normalize('NFKC').toLowerCase();

export function renameDeck(decks, overrides, id, text) {
  const original = decks.get(id);
  if (!original) throw new Error('名前を変えるデッキを選んでください。');
  const name = text.trim();
  if (!name || name.length > 120 || /[\r\n\u0000-\u001f]/.test(name) || comparable(name).includes(separator)) {
    throw new Error('デッキ名は1〜120文字で入力してください。「::」は使えません。');
  }

  const parts = original.split(separator);
  const depth = parts.length - 1;
  const parent = parts.slice(0, depth).join(separator);
  const existing = displayDeckNames(decks, overrides);
  for (const [otherId, otherName] of decks) {
    const sibling = otherName.split(separator);
    if (sibling.length <= depth || sibling[depth] === parts[depth] || sibling.slice(0, depth).join(separator) !== parent) continue;
    if (comparable(existing.get(otherId).split(separator)[depth]) === comparable(name)) {
      throw new Error('同じ階層にその名前のデッキがあります。');
    }
  }

  const next = { ...overrides };
  if (name === parts[depth]) delete next[id];
  else next[id] = name;
  return next;
}
