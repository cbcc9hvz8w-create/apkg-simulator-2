import { isRemainingNew } from './practice.js';

function node(name, path) {
  return { name, path, children: new Map(), total: 0, fresh: 0 };
}

export function deckTree(decks, cards, progress) {
  const root = node('すべてのデッキ', '');
  const paths = new Map();
  for (const [id, name] of decks) {
    const parts = name.split('::');
    let parent = root;
    for (const part of parts) {
      if (!parent.children.has(part)) {
        const path = parent.path ? `${parent.path}::${part}` : part;
        parent.children.set(part, node(part, path));
      }
      parent = parent.children.get(part);
    }
    parent.id = id;
    paths.set(id, parts);
  }

  for (const card of cards) {
    const fresh = Number(isRemainingNew(card, progress));
    root.total++;
    root.fresh += fresh;
    let parent = root;
    for (const part of paths.get(card.deckId) ?? []) {
      parent = parent.children.get(part);
      parent.total++;
      parent.fresh += fresh;
    }
  }
  return root;
}
