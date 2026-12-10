import { deckTree } from './deck-tree.js';

const collator = new Intl.Collator('ja', { numeric: true });
const format = value => value.toLocaleString('ja-JP');
const expanded = new Map();

function setupDeckRows(panel, onSelect) {
  const rows = panel.querySelector('[data-deck-rows]');
  const status = panel.querySelector('[data-deck-status]');
  let pending = false;

  function row(node, selected, expansion, includeChildren) {
    const item = document.createElement('li');
    const selection = document.createElement(node.id === undefined && node.path ? 'div' : 'button');
    selection.className = 'deck-list-row';
    const name = document.createElement('strong');
    name.textContent = node.name;
    const counts = document.createElement('span');
    counts.textContent = `${format(node.total)} / 新規 ${format(node.fresh)}`;
    selection.append(name, counts);
    if (selection instanceof HTMLButtonElement) {
      selection.type = 'button';
      selection.dataset.scope = node.id ?? '';
      if (node.id === selected) selection.setAttribute('aria-current', 'true');
    }
    item.append(selection);
    const children = [...node.children.values()].filter(child => child.total)
      .sort((left, right) => collator.compare(left.name, right.name));
    if (includeChildren && children.length) {
      const disclosure = document.createElement('details');
      disclosure.open = expansion.has(node.path);
      const summary = document.createElement('summary');
      summary.textContent = `サブデッキ（${format(children.length)}）`;
      summary.setAttribute('aria-label', `${node.name}のサブデッキ`);
      const list = document.createElement('ul');
      list.append(...children.map(child => row(child, selected, expansion, true)));
      disclosure.append(summary, list);
      disclosure.addEventListener('toggle', () => {
        if (disclosure.open) expansion.add(node.path);
        else expansion.delete(node.path);
      });
      item.append(disclosure);
    }
    return item;
  }

  rows.addEventListener('click', async event => {
    const button = event.target.closest('button[data-scope]');
    if (!button || pending) return;
    pending = true;
    status.textContent = '';
    try {
      const value = button.dataset.scope;
      await onSelect(value ? Number(value) : undefined);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'デッキを切り替えられませんでした。';
    } finally {
      pending = false;
    }
  });
  const render = ({ id, collection, cards, progress, selected }) => {
    const root = deckTree(collection.decks, cards, progress);
    if (!expanded.has(id)) expanded.set(id, new Set());
    const expansion = expanded.get(id);
    const children = [...root.children.values()].filter(child => child.total)
      .sort((left, right) => collator.compare(left.name, right.name));
    rows.replaceChildren(row(root, selected, expansion, false),
      ...children.map(child => row(child, selected, expansion, true)));
    status.textContent = '';
  };
  return { render, busy: () => pending };
}

export function setupDeckLibrary(panel, onSelect) {
  return setupDeckRows(panel, onSelect).render;
}

export function setupDeckList(dialog, onSelect) {
  const list = setupDeckRows(dialog, async value => {
    await onSelect(value);
    dialog.close();
  });
  dialog.querySelector('#close-deck-list').addEventListener('click', () => {
    if (!list.busy()) dialog.close();
  });
  dialog.addEventListener('cancel', event => { if (list.busy()) event.preventDefault(); });
  return state => {
    if (dialog.open) return;
    list.render(state);
    dialog.showModal();
  };
}
