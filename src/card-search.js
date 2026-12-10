const collator = new Intl.Collator('ja', { numeric: true });
const states = {
  new: item => item.newCard,
  learning: item => item.learning,
  review: item => !item.newCard && !item.learning,
  due: item => item.isDue,
  suspended: item => item.suspended,
  buried: item => item.buried,
};

export function normalizeSearch(value) {
  return value.normalize('NFKC').toLocaleLowerCase();
}

export function cardSearch(query) {
  const terms = normalizeSearch(query).match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  const filters = terms.map(raw => {
    const exclude = raw.startsWith('-') && raw.length > 1;
    const term = (exclude ? raw.slice(1) : raw).replaceAll('"', '');
    const [key, ...parts] = term.split(':');
    const value = parts.join(':');
    let matches;
    if (key === 'deck' && value) matches = item => normalizeSearch(item.deck).includes(value);
    if (key === 'tag' && value) {
      matches = item => item.tags.some(tag => {
        const normalized = normalizeSearch(tag);
        return normalized === value || normalized.startsWith(value + '::');
      });
    }
    if (key === 'flag' && /^[0-7]$/.test(value)) matches = item => item.flag === Number(value);
    if (key === 'is' && Object.hasOwn(states, value)) matches = states[value];
    matches ??= item => item.text().includes(term);
    return item => Boolean(matches(item)) !== exclude;
  });
  return item => filters.every(filter => filter(item));
}

export function sortBrowserCards(items, order) {
  const original = (a, b) => a.card.original.due - b.card.original.due || a.card.id - b.card.id;
  if (order === 'deck') return items.sort((a, b) => collator.compare(a.deck, b.deck) || original(a, b));
  if (order === 'due') {
    return items.sort((a, b) => Number(a.newCard) - Number(b.newCard) || a.due - b.due || original(a, b));
  }
  if (order === 'interval') return items.sort((a, b) => a.interval - b.interval || original(a, b));
  if (order === 'ease') return items.sort((a, b) => (a.easeFactor ?? Infinity) - (b.easeFactor ?? Infinity) || original(a, b));
  if (order === 'lapses') return items.sort((a, b) => a.lapses - b.lapses || original(a, b));
  return items.sort(original);
}
