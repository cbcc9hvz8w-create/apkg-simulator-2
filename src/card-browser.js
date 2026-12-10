import { cardLabel, plainText } from './card-label.js';

import { cardSearch, normalizeSearch, sortBrowserCards } from './card-search.js';
import { setupSavedCardSearches } from './saved-card-searches.js';
import { cardTsv } from './card-tsv.js';

const BATCH_SIZE = 50;
const columnKey = 'apkg-browser-columns-v1';
const columnNames = {
  status: '状態', due: '期限', interval: '間隔', deck: 'デッキ', tags: 'タグ', ease: '易しさ', lapses: '忘却',
};

function readColumns() {
  try {
    const saved = JSON.parse(localStorage.getItem(columnKey));
    if (Array.isArray(saved)) {
      const columns = [...new Set(saved.filter(column => Object.hasOwn(columnNames, column)))];
      if (columns.length) return columns;
    }
  } catch { /* Use the defaults when storage is unavailable. */ }
}
const DUE_FORMAT = new Intl.DateTimeFormat('ja-JP', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tokyo',
});
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function intervalLabel(interval) {
  if (!interval) return '—';
  if (interval >= DAY) return `${Number((interval / DAY).toFixed(1))}日`;
  if (interval >= HOUR) return `${Number((interval / HOUR).toFixed(1))}時間`;
  return `${Math.max(1, Math.round(interval / MINUTE))}分`;
}

function statusLabel(item) {
  if (item.suspended) return '一時停止';
  if (item.buried) return '非表示';
  if (item.newCard) return '新規';
  if (item.learning) return '習得中';
  return item.isDue ? '期限' : '復習';
}

const columnValues = {
  status: statusLabel,
  due: item => item.due > 0 ? DUE_FORMAT.format(item.due) : '—',
  interval: item => intervalLabel(item.interval),
  deck: item => item.deck || '—',
  tags: item => item.tags.join(' ') || '—',
  ease: item => item.easeFactor === undefined ? '—' : `${Math.round(item.easeFactor / 10)}%`,
  lapses: item => item.lapses.toLocaleString('ja-JP'),
};

export function setupCardBrowser(dialog, { getCards, getSchedule, getDecks, renderPreview, onSave, onAdd, onStudy, onReset, onSuspend, onTags, getSavedSearches, saveSearches }) {
  const title = dialog.querySelector('#browser-title');
  const search = dialog.querySelector('#card-search');
  const input = dialog.querySelector('#card-query');
  const sort = dialog.querySelector('#card-sort');
  const matches = dialog.querySelector('#card-matches');
  const results = dialog.querySelector('#card-results');
  const resultsHeading = dialog.querySelector('.card-result-heading');
  const openColumns = dialog.querySelector('#browser-columns');
  const columnsPanel = dialog.querySelector('#browser-column-options');
  const columnChoices = dialog.querySelector('#browser-column-choices');
  const columnsStatus = dialog.querySelector('#browser-columns-status');
  const saveColumns = dialog.querySelector('#save-browser-columns');
  const more = dialog.querySelector('#more-cards');
  const study = dialog.querySelector('#study-search-results');
  const select = dialog.querySelector('#select-study-cards');
  const studySelected = dialog.querySelector('#study-selected-cards');
  const resetSelected = dialog.querySelector('#reset-selected-cards');
  const suspendSelected = dialog.querySelector('#suspend-selected-cards');
  const studyStatus = dialog.querySelector('#browser-study-status');
  const addTags = dialog.querySelector('#add-card-tags');
  const removeTags = dialog.querySelector('#remove-card-tags');
  const tagEditor = dialog.querySelector('#card-tags-editor');
  const tagLabel = dialog.querySelector('#card-tags-label');
  const tagInput = dialog.querySelector('#card-tags-input');
  const applyTags = dialog.querySelector('#apply-card-tags');
  const exportTsv = dialog.querySelector('#export-cards-tsv');
  const tsvDownload = dialog.querySelector('#card-tsv-download');
  let deletingTags = false;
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
  let chosenColumns = readColumns();

  function displayedColumns() {
    return chosenColumns ?? (narrow.matches ? ['status'] : ['status', 'due', 'interval']);
  }

  function closeColumns() {
    columnsPanel.hidden = true;
    openColumns.setAttribute('aria-expanded', 'false');
  }

  let previewed;
  let disposePreview;
  let deckFilter;
  let appliedQuery;
  let resultIds = [];
  let suspendedResults = new Set();
  let selecting = false;
  const selectedIds = new Set();
  let adding = false;
  let returningToSearch = false;
  let tileLimit = BATCH_SIZE;
  let pending;

  const savedSearches = setupSavedCardSearches(dialog.querySelector('#saved-card-searches'), {
    read: getSavedSearches,
    write: saveSearches,
    capture() {
      runSearch();
      return { query: appliedQuery, deckFilter, sort: sort.value };
    },
    apply(condition) {
      input.value = condition.query;
      deckFilter = condition.deckFilter;
      sort.value = condition.sort;
      runSearch();
    },
  });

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

  function clearTsvDownload() {
    const url = tsvDownload.getAttribute('href');
    if (url) URL.revokeObjectURL(url);
    tsvDownload.removeAttribute('href');
  }

  function updateStudyActions() {
    const blocked = pending || input.value !== appliedQuery;
    select.disabled = Boolean(pending) || (!selecting && !resultIds.length);
    study.hidden = selecting;
    study.disabled = Boolean(blocked) || !resultIds.length;
    studySelected.hidden = !selecting;
    studySelected.disabled = Boolean(blocked) || !selectedIds.size;
    resetSelected.hidden = !selecting;
    resetSelected.disabled = studySelected.disabled;
    suspendSelected.hidden = !selecting;
    suspendSelected.disabled = studySelected.disabled;
    suspendSelected.textContent = selectedIds.size && [...selectedIds].every(id => suspendedResults.has(id))
      ? '選んだカードを再開' : '選んだカードを一時停止';
    studySelected.textContent = `選んだカードを演習（${selectedIds.size.toLocaleString('ja-JP')}枚）`;
    select.textContent = selecting ? '選択を終了' : 'カードを選択';
    for (const button of [addTags, removeTags]) {
      button.hidden = !selecting;
      button.disabled = studySelected.disabled;
    }
    if (!selectedIds.size) tagEditor.hidden = true;
    applyTags.disabled = studySelected.disabled || !tagInput.value.trim();
    exportTsv.disabled = Boolean(blocked) || !resultIds.length || (selecting && !selectedIds.size);
    search.toggleAttribute('data-selecting', selecting);
  }

  function showResults() {
    const columns = displayedColumns();
    resultsHeading.parentElement.style.setProperty('--card-column-count', String(columns.length));
    const cardHeading = document.createElement('h3');
    cardHeading.textContent = 'カード';
    resultsHeading.replaceChildren(cardHeading, ...columns.map(key => {
      const label = document.createElement('strong');
      label.textContent = columnNames[key];
      return label;
    }));
    const matchesQuery = cardSearch(appliedQuery);
    const cards = getCards();
    const deckNames = new Map(getDecks().decks);
    const readSchedule = getSchedule();
    const counts = new Map();
    const items = [];
    for (const card of cards) {
      counts.set(card.deckId, (counts.get(card.deckId) ?? 0) + 1);
      if (deckFilter !== undefined && card.deckId !== deckFilter) continue;
      const tags = card.tags ?? [];
      const item = {
        ...readSchedule(card),
        card,
        tags,
        deck: deckNames.get(card.deckId) ?? '',
        text: () => normalizeSearch([...searchable(card), ...tags].join(' ')),
      };
      if (matchesQuery(item)) items.push(item);
    }
    sortBrowserCards(items, sort.value);
    resultIds = items.map(item => item.card.id);
    suspendedResults = new Set(items.filter(item => item.suspended).map(item => item.card.id));
    if (selectedIds.size) {
      const matching = new Set(resultIds);
      for (const id of selectedIds) if (!matching.has(id)) selectedIds.delete(id);
    }
    updateStudyActions();
    const resultsPage = items.slice(0, tileLimit);
    const selection = (resultsPage.find(item => item.card === previewed) ?? resultsPage[0])?.card;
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
    const entries = resultsPage.map(item => {
      const { card, tags, deck } = item;
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.cardId = card.id;
      button.className = 'card-result-grid';
      const heading = document.createElement('strong');
      heading.textContent = cardLabel(card, searchable(card));
      const caption = document.createElement('small');
      caption.textContent = [columns.includes('deck') ? '' : deck, ...(columns.includes('tags') ? [] : tags)]
        .filter(Boolean).join(' · ');
      button.setAttribute('aria-label', heading.textContent);
      if (!narrow.matches) button.setAttribute('aria-pressed', String(card === selection));
      const text = document.createElement('span');
      text.append(heading, caption);
      button.append(text, ...columns.map(key => {
        const value = document.createElement('small');
        value.dataset.column = key;
        value.textContent = columnValues[key](item);
        value.title = value.textContent;
        return value;
      }));
      if (!selecting) return button;

      const row = document.createElement('div');
      row.className = 'selectable-card-result';
      const pick = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = String(card.id);
      checkbox.checked = selectedIds.has(card.id);
      checkbox.setAttribute('aria-label', `${heading.textContent}を選択`);
      pick.append(checkbox);
      row.append(pick, button);
      return row;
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

  function runSearch() {
    appliedQuery = input.value;
    tileLimit = BATCH_SIZE;
    showResults();
    results.parentElement.scrollTop = 0;
  }

  dialog.querySelector('#card-search-form').addEventListener('submit', event => {
    event.preventDefault();
    runSearch();
  });
  input.addEventListener('input', () => {
    updateStudyActions();
    studyStatus.textContent = '';
  });
  select.addEventListener('click', () => {
    selecting = !selecting;
    selectedIds.clear();
    studyStatus.textContent = '';
    showResults();
  });
  results.addEventListener('change', event => {
    const checkbox = event.target;
    if (!checkbox.matches('input[type="checkbox"]')) return;
    const id = Number(checkbox.value);
    if (checkbox.checked) selectedIds.add(id);
    else selectedIds.delete(id);
    updateStudyActions();
  });

  async function beginStudy(ids, fromSelection) {
    if (pending || savedSearches.pending || !ids.length || input.value !== appliedQuery) return;
    pending = true;
    updateStudyActions();
    studyStatus.textContent = '';
    try {
      await onStudy(ids, fromSelection);
    } catch (error) {
      studyStatus.textContent = error instanceof Error ? error.message : '演習を開始できませんでした。';
    } finally {
      pending = false;
      updateStudyActions();
    }
  }
  study.addEventListener('click', () => beginStudy(resultIds, false));
  studySelected.addEventListener('click', () => beginStudy(resultIds.filter(id => selectedIds.has(id)), true));
  async function applySelection(action, fallback) {
    if (pending || savedSearches.pending || input.value !== appliedQuery) return;
    const ids = resultIds.filter(id => selectedIds.has(id));
    if (!ids.length) return;
    pending = true;
    updateStudyActions();
    studyStatus.textContent = '';
    try {
      const message = await action(ids);
      if (!message) return;
      selectedIds.clear();
      showResults();
      studyStatus.textContent = message;
    } catch (error) {
      studyStatus.textContent = error instanceof Error ? error.message : fallback;
    } finally {
      pending = false;
      updateStudyActions();
      if (!selectedIds.size) select.focus();
    }
  }

  resetSelected.addEventListener('click', () => applySelection(async ids => {
    const count = ids.length.toLocaleString('ja-JP');
    if (!window.confirm(`選んだ${count}枚を新規に戻しますか？ 過去の回答履歴は残ります。`)) return;
    await onReset(ids);
    return `${count}枚を新規に戻しました。`;
  }, '新規カードに戻せませんでした。'));
  suspendSelected.addEventListener('click', () => applySelection(async ids => {
    const suspend = ids.some(id => !suspendedResults.has(id));
    await onSuspend(ids, suspend);
    return suspend ? '選んだカードを一時停止しました。' : '選んだカードを再開しました。';
  }, 'カードの一時停止を変更できませんでした。'));
  openColumns.addEventListener('click', () => {
    if (!columnsPanel.hidden) {
      closeColumns();
      return;
    }
    const current = displayedColumns();
    columnChoices.replaceChildren(...Object.entries(columnNames).map(([key, text]) => {
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = key;
      checkbox.checked = current.includes(key);
      label.append(checkbox, text);
      return label;
    }));
    saveColumns.disabled = false;
    columnsStatus.textContent = '';
    columnsPanel.hidden = false;
    openColumns.setAttribute('aria-expanded', 'true');
    columnChoices.querySelector('input').focus();
  });
  columnChoices.addEventListener('change', () => {
    saveColumns.disabled = !columnChoices.querySelector('input:checked');
    columnsStatus.textContent = saveColumns.disabled ? '表示する列を1つ以上選んでください。' : '';
  });
  saveColumns.addEventListener('click', () => {
    const next = [...columnChoices.querySelectorAll('input:checked')].map(input => input.value);
    if (!next.length) return;
    try {
      localStorage.setItem(columnKey, JSON.stringify(next));
    } catch {
      columnsStatus.textContent = '表示列を保存できませんでした。';
      return;
    }
    chosenColumns = next;
    closeColumns();
    showResults();
    openColumns.focus();
  });
  dialog.querySelector('#cancel-browser-columns').addEventListener('click', () => {
    closeColumns();
    openColumns.focus();
  });

  function startTagEdit(removing) {
    deletingTags = removing;
    tagLabel.textContent = removing ? '削除するタグ（空白区切り）' : '追加するタグ（空白区切り）';
    tagInput.value = '';
    tagEditor.hidden = false;
    updateStudyActions();
    tagInput.focus();
  }

  addTags.addEventListener('click', () => startTagEdit(false));
  removeTags.addEventListener('click', () => startTagEdit(true));
  dialog.querySelector('#cancel-card-tags').addEventListener('click', () => {
    tagEditor.hidden = true;
    (deletingTags ? removeTags : addTags).focus();
  });
  tagInput.addEventListener('input', updateStudyActions);
  tagInput.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      if (!applyTags.disabled) applyTags.click();
    }
  });
  applyTags.addEventListener('click', () => applySelection(
    ids => onTags(ids, tagInput.value, deletingTags), 'タグを保存できませんでした。',
  ));

  exportTsv.addEventListener('click', () => {
    const ids = selecting ? resultIds.filter(id => selectedIds.has(id)) : resultIds;
    const byId = new Map(getCards().map(card => [card.id, card]));
    const cards = ids.map(id => byId.get(id)).filter(Boolean);
    if (!cards.length) return;
    const { decks, exportName } = getDecks();
    clearTsvDownload();
    tsvDownload.href = URL.createObjectURL(cardTsv(cards, new Map(decks)));
    tsvDownload.download = `${exportName.replace(/[\\/:*?"<>|]/gu, '_') || 'deck'}-cards.tsv`;
    tsvDownload.click();
    studyStatus.textContent = `${cards.length.toLocaleString('ja-JP')}枚を書き出しました。`;
  });
  sort.addEventListener('change', () => {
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
    const first = results.children[firstNew];
    (selecting ? first?.querySelector('input') : first)?.focus();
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
    if (pending || savedSearches.pending) return;
    if (returningToSearch && !editor.hidden) openSearch();
    else dialog.close();
  });
  dialog.addEventListener('close', () => {
    clearTsvDownload();
    tagEditor.hidden = true;
    closeColumns();
    if (!dialog.open) clearPreview();
  });
  dialog.addEventListener('cancel', event => { if (pending || savedSearches.pending) event.preventDefault(); });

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
    selecting = false;
    selectedIds.clear();
    studyStatus.textContent = '';
    deckFilter = undefined;
    clearPreview();
    input.value = '';
    savedSearches.reset();
    sort.value = 'original';
    returningToSearch = mode === 'search';
    if (returningToSearch) openSearch();
    else openEdit(card);
    dialog.showModal();
    close.focus();
  };
}
