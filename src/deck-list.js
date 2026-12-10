import { deckTree } from './deck-tree.js';

const collator = new Intl.Collator('ja', { numeric: true });
const format = value => value.toLocaleString('ja-JP');
const expanded = new Map();

function setupDeckRows(panel, onSelect, onOptions, onSprint) {
  const rows = panel.querySelector('[data-deck-rows]');
  const status = panel.querySelector('[data-deck-status]');
  let pending = false;

  function row(node, selected, expansion, includeChildren, today, all = false) {
    const item = document.createElement('li');
    if (today) item.className = 'library-deck';
    const selection = document.createElement(!all && node.id === undefined && node.path ? 'div' : 'button');
    selection.className = 'deck-list-row';
    const name = document.createElement('strong');
    name.textContent = node.name;
    const counts = document.createElement('span');
    counts.textContent = `${format(node.total)} / 新規 ${format(node.fresh)}`;
    selection.append(name, counts);
    if (selection instanceof HTMLButtonElement) {
      selection.type = 'button';
      selection.dataset.scope = all ? '' : node.id ?? '';
      if (node.id === selected) selection.setAttribute('aria-current', 'true');
    }
    item.append(selection);
    if (onOptions && node.id !== undefined) {
      if (!today) item.className = 'library-subdeck';
      const menu = document.createElement('button');
      menu.type = 'button';
      menu.className = 'library-deck-menu';
      menu.dataset.deckOptions = node.id;
      menu.setAttribute('aria-label', `${node.name}のデッキオプション`);
      menu.textContent = '•••';
      item.append(menu);
    }
    if (onSprint && (node.id !== undefined || all)) {
      const sprint = document.createElement('button');
      sprint.type = 'button';
      sprint.className = 'library-deck-sprint';
      sprint.dataset.deckSprint = all ? '' : String(node.id);
      sprint.setAttribute('aria-label', `${node.name}を時間指定Sprintで演習`);
      sprint.textContent = 'Sprint';
      item.append(sprint);
    }
    if (today && node.id !== undefined) {
      const availability = today(node.id);
      const note = document.createElement('div');
      note.className = 'library-deck-today';
      const fresh = document.createElement('span');
      fresh.textContent = `新規 ${format(availability.new)}`;
      const review = document.createElement('span');
      review.textContent = `復習 ${format(availability.review)}`;
      note.append('今日', fresh, review);
      item.append(note);
    }
    const children = [...node.children.values()].filter(child => child.total)
      .sort((left, right) => collator.compare(left.name, right.name));
    if (includeChildren && children.length) {
      const disclosure = document.createElement('details');
      const expansionKey = node.id ?? node.path;
      disclosure.open = expansion.has(expansionKey);
      const summary = document.createElement('summary');
      summary.textContent = `サブデッキ（${format(children.length)}）`;
      summary.setAttribute('aria-label', `${node.name}のサブデッキ`);
      const list = document.createElement('ul');
      list.append(...children.map(child => row(child, selected, expansion, true)));
      disclosure.append(summary, list);
      disclosure.addEventListener('toggle', () => {
        if (disclosure.open) expansion.add(expansionKey);
        else expansion.delete(expansionKey);
      });
      item.append(disclosure);
    }
    return item;
  }

  rows.addEventListener('click', async event => {
    const button = event.target.closest('button[data-scope],button[data-deck-options],button[data-deck-sprint]');
    if (!button || pending) return;
    pending = true;
    status.textContent = '';
    try {
      if (button.dataset.deckSprint !== undefined) {
        await onSprint(button.dataset.deckSprint ? Number(button.dataset.deckSprint) : undefined);
      } else if (button.dataset.deckOptions) await onOptions(Number(button.dataset.deckOptions));
      else {
        const value = button.dataset.scope;
        await onSelect(value ? Number(value) : undefined);
      }
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'デッキを切り替えられませんでした。';
    } finally {
      pending = false;
    }
  });
  const render = ({ id, collection, cards, progress, selected, today, title }) => {
    const root = deckTree(collection.decks, cards, progress);
    if (!expanded.has(id)) expanded.set(id, new Set());
    const expansion = expanded.get(id);
    const children = [...root.children.values()].filter(child => child.total)
      .sort((left, right) => collator.compare(left.name, right.name));
    const single = today && children.length === 1;
    const entries = children.map(child => row(single && title ? { ...child, name: title } : child, selected, expansion, true, today, single));
    if (!single) entries.unshift(row(root, selected, expansion, false));
    rows.replaceChildren(...entries);
    status.textContent = '';
    return { decks: children.length, cards: root.total };
  };
  return { render, busy: () => pending };
}

export function setupDeckLibrary(panel, onSelect, onOptions, onSprint) {
  return setupDeckRows(panel, onSelect, onOptions, onSprint).render;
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
