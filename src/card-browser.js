import { cardLabel, plainText } from './card-label.js';

const BATCH_SIZE = 50;

function normalize(value) {
  return value.normalize('NFKC').toLocaleLowerCase();
}

export function setupCardBrowser(dialog, { getCards, getDecks, renderPreview, onSave, onAdd }) {
  const title = dialog.querySelector('#browser-title');
  const search = dialog.querySelector('#card-search');
  const input = dialog.querySelector('#card-query');
  const matches = dialog.querySelector('#card-matches');
  const results = dialog.querySelector('#card-results');
  const more = dialog.querySelector('#more-cards');
  const editor = dialog.querySelector('#card-edit');
  const fields = dialog.querySelector('#card-fields');
  const addDeck = dialog.querySelector('#add-deck');
  const addDeckLabel = dialog.querySelector('#add-deck-label');
  const editStatus = dialog.querySelector('#edit-status');
  const submit = editor.querySelector('[type="submit"]');
  const close = dialog.querySelector('#close-browser');
  const add = dialog.querySelector('#add-card');
  const deckList = dialog.querySelector('#browser-decks');
  const previewFrame = dialog.querySelector('#browser-preview-frame');
  const previewEmpty = dialog.querySelector('#browser-preview-empty');
  const previewControls = dialog.querySelector('#browser-preview-controls');
  const previewTitle = dialog.querySelector('#browser-preview-title');
  const previewDeck = dialog.querySelector('#browser-preview-deck');
  const narrow = matchMedia('(max-width: 760px)');
  const index = new WeakMap();
  let selected;
  let previewed;
  let disposePreview;
  let deckFilter;
  let appliedQuery;
  let adding = false;
  let returningToSearch = false;
  let tileLimit = BATCH_SIZE;
  let pending;

  function searchable(card) {
    let text = index.get(card.fields);
    if (!text) {
      text = Object.values(card.fields).map(plainText);
      index.set(card.fields, text);
    }
    return text;
  }

  function clearPreview() {
    disposePreview?.();
    disposePreview = undefined;
    previewed = undefined;
    previewFrame.hidden = true;
    previewFrame.removeAttribute('srcdoc');
  }

  function showPreview(card, deckNames) {
    if (card && previewed === card) return;
    clearPreview();
    previewEmpty.hidden = Boolean(card);
    previewControls.hidden = !card;
    previewDeck.hidden = !card;
    if (!card) return;
    previewed = card;
    previewTitle.textContent = cardLabel(card, searchable(card));
    previewDeck.textContent = deckNames.get(card.deckId) ?? '';
    disposePreview = renderPreview(previewFrame, card);
  }

  function showResults() {
    const words = normalize(appliedQuery.trim()).split(/\s+/).filter(Boolean);
    const cards = getCards();
    const deckNames = new Map(getDecks().decks);
    const counts = new Map();
    const items = cards.filter(card => {
      counts.set(card.deckId, (counts.get(card.deckId) ?? 0) + 1);
      if (deckFilter !== undefined && card.deckId !== deckFilter) return false;
      if (!words.length) return true;
      const text = normalize([...searchable(card), ...(card.tags ?? [])].join(' '));
      return words.every(word => text.includes(word));
    });
    const selection = items.find(card => card === previewed) ?? items[0];
    const heading = document.createElement('strong');
    heading.textContent = 'デッキ';
    const deckButtons = [[undefined, 'すべてのデッキ'], ...[...deckNames].filter(([id]) => counts.has(id))].map(([id, name]) => {
      const button = document.createElement('button');
      button.type = 'button';
      const label = document.createElement('span');
      label.textContent = name;
      const count = document.createElement('small');
      count.textContent = (id === undefined ? cards.length : counts.get(id)).toLocaleString('ja-JP');
      button.value = id === undefined ? '' : String(id);
      button.setAttribute('aria-pressed', String(id === deckFilter));
      button.append(label, count);
      return button;
    });
    deckList.replaceChildren(heading, ...deckButtons);
    const entries = items.slice(0, tileLimit).map(card => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.cardId = card.id;
      const heading = document.createElement('strong');
      heading.textContent = cardLabel(card, searchable(card));
      const caption = document.createElement('small');
      caption.textContent = [deckNames.get(card.deckId), ...(card.tags ?? [])].filter(Boolean).join(' · ');
      button.setAttribute('aria-label', heading.textContent);
      if (!narrow.matches) button.setAttribute('aria-pressed', String(card === selection));
      button.append(heading, caption);
      return button;
    });
    matches.textContent = `${items.length.toLocaleString('ja-JP')}枚`;
    more.hidden = items.length <= tileLimit;
    results.replaceChildren(...entries);
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'card-results-empty';
      empty.textContent = '該当するカードがありません。';
      results.append(empty);
    }
    if (!narrow.matches) showPreview(selection, deckNames);
  }

  function openSearch() {
    title.textContent = 'ブラウザ';
    close.textContent = '閉じる';
    add.hidden = false;
    editor.hidden = true;
    search.hidden = false;
    showResults();
  }

  function openEdit(card) {
    selected = card;
    adding = card === undefined;
    title.textContent = adding ? 'カードを追加' : 'カードを編集';
    close.textContent = returningToSearch ? '← ブラウザ' : '閉じる';
    add.hidden = true;
    addDeckLabel.hidden = !adding;
    if (adding) {
      const { decks, selectedId } = getDecks();
      addDeck.replaceChildren(...decks.map(([id, name]) => new Option(name, id)));
      if (returningToSearch && deckFilter !== undefined) addDeck.value = String(deckFilter);
      else if (selectedId !== undefined) addDeck.value = String(selectedId);
    }
    editStatus.textContent = '';
    const entries = adding ? { Front: '', Back: '' } : card.fields;
    const controls = Object.entries(entries).map(([name, value]) => {
      const label = document.createElement('label');
      label.textContent = adding ? (name === 'Front' ? '問題' : '解答') : name;
      const area = document.createElement('textarea');
      area.name = name;
      area.rows = 4;
      area.required = adding;
      area.value = value;
      label.append(area);
      return label;
    });
    fields.replaceChildren(...controls);
    search.hidden = true;
    editor.hidden = false;
  }

  narrow.addEventListener('change', () => {
    if (!dialog.open || search.hidden) return;
    if (narrow.matches) clearPreview();
    showResults();
  });

  dialog.querySelector('#card-search-form').addEventListener('submit', event => {
    event.preventDefault();
    appliedQuery = input.value;
    tileLimit = BATCH_SIZE;
    showResults();
    results.parentElement.scrollTop = 0;
  });
  deckList.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    deckFilter = button.value === '' ? undefined : Number(button.value);
    tileLimit = BATCH_SIZE;
    showResults();
    [...deckList.querySelectorAll('button')].find(item => item.value === button.value)?.focus();
    results.parentElement.scrollTop = 0;
  });
  more.addEventListener('click', () => {
    const firstNew = tileLimit;
    tileLimit += BATCH_SIZE;
    showResults();
    results.children[firstNew]?.focus();
  });
  results.addEventListener('click', event => {
    const button = event.target.closest('[data-card-id]');
    if (!button) return;
    const card = getCards().find(item => item.id === Number(button.dataset.cardId));
    if (!card) return;
    if (narrow.matches) {
      openEdit(card);
      close.focus();
    } else {
      results.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-pressed', 'true');
      showPreview(card, new Map(getDecks().decks));
    }
  });
  dialog.querySelector('#browser-edit-card').addEventListener('click', () => {
    if (!previewed) return;
    openEdit(previewed);
    close.focus();
  });
  add.addEventListener('click', () => {
    openEdit();
    close.focus();
  });
  close.addEventListener('click', () => {
    if (pending) return;
    if (returningToSearch && !editor.hidden) openSearch();
    else dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (!dialog.open) clearPreview();
  });
  dialog.addEventListener('cancel', event => { if (pending) event.preventDefault(); });

  editor.addEventListener('submit', async event => {
    event.preventDefault();
    if ((!adding && !selected) || pending) return;
    pending = true;
    submit.disabled = true;
    editStatus.textContent = '';
    try {
      const values = Object.fromEntries(new FormData(editor));
      if (adding) await onAdd(Number(addDeck.value), values);
      else await onSave(selected.id, values);
      dialog.close();
    } catch (error) {
      editStatus.textContent = error instanceof Error ? error.message : 'カードを保存できませんでした。';
    } finally {
      pending = false;
      submit.disabled = false;
    }
  });

  return (mode = 'search', card) => {
    if (dialog.open) return;
    tileLimit = BATCH_SIZE;
    appliedQuery = '';
    deckFilter = undefined;
    clearPreview();
    input.value = '';
    returningToSearch = mode === 'search';
    if (returningToSearch) openSearch();
    else openEdit(card);
    dialog.showModal();
    close.focus();
  };
}
