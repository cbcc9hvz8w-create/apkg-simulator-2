const BATCH_SIZE = 50;

function normalize(value) {
  return value.normalize('NFKC').toLocaleLowerCase();
}

function plainText(html) {
  const scratch = document.createElement('template');
  scratch.innerHTML = html;
  for (const node of scratch.content.querySelectorAll('script,style,template')) node.remove();
  return scratch.content.textContent.trim().replace(/\s+/g, ' ');
}

export function setupCardBrowser(dialog, { getCards, getDecks, onSave, onAdd }) {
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
  const index = new WeakMap();
  let selected;
  let adding = false;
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

  function showResults() {
    const words = normalize(input.value.trim()).split(/\s+/).filter(Boolean);
    const items = getCards().filter(card => {
      if (!words.length) return true;
      const text = normalize([...searchable(card), ...(card.tags ?? [])].join(' '));
      return words.every(word => text.includes(word));
    });
    const entries = items.slice(0, tileLimit).map(card => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.cardId = card.id;
      const header = card.fields.Header ? plainText(card.fields.Header) : '';
      button.textContent = (header || searchable(card).find(Boolean))?.slice(0, 140) || '画像・空欄のカード';
      return button;
    });
    matches.textContent = `${items.length.toLocaleString('ja-JP')}枚`;
    more.hidden = items.length <= tileLimit;
    results.replaceChildren(...entries);
  }

  function openSearch() {
    title.textContent = 'カードを探す';
    editor.hidden = true;
    search.hidden = false;
    showResults();
  }

  function openEdit(card) {
    selected = card;
    adding = card === undefined;
    title.textContent = adding ? 'カードを追加' : 'カードを編集';
    addDeckLabel.hidden = !adding;
    if (adding) {
      const { decks, selectedId } = getDecks();
      addDeck.replaceChildren(...decks.map(([id, name]) => new Option(name, id)));
      if (selectedId !== undefined) addDeck.value = String(selectedId);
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

  let queryTimer;
  input.addEventListener('input', () => {
    tileLimit = BATCH_SIZE;
    clearTimeout(queryTimer);
    queryTimer = setTimeout(showResults, 100);
  });
  more.addEventListener('click', () => {
    tileLimit += BATCH_SIZE;
    showResults();
  });
  results.addEventListener('click', event => {
    const button = event.target.closest('[data-card-id]');
    if (!button) return;
    const card = getCards().find(item => item.id === Number(button.dataset.cardId));
    if (card) openEdit(card);
  });
  dialog.querySelector('#add-card').addEventListener('click', () => openEdit());
  dialog.querySelector('#back-browser').addEventListener('click', () => { if (!pending) openSearch(); });
  dialog.querySelector('#close-browser').addEventListener('click', () => { if (!pending) dialog.close(); });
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

  return () => {
    if (dialog.open) return;
    tileLimit = BATCH_SIZE;
    input.value = '';
    openSearch();
    dialog.showModal();
  };
}
