export function setupSavedCardSearches(panel, { read, write, capture, apply }) {
  const select = panel.querySelector('#saved-card-search');
  const add = panel.querySelector('#name-card-search');
  const update = panel.querySelector('#update-card-search');
  const remove = panel.querySelector('#delete-card-search');
  const row = panel.querySelector('#card-search-name-row');
  const name = panel.querySelector('#card-search-name');
  const save = panel.querySelector('#save-card-search');
  const cancel = panel.querySelector('#cancel-card-search');
  const status = panel.querySelector('#saved-card-search-status');
  let pending = false;

  function refresh(selected = select.value) {
    select.replaceChildren(new Option('保存済みフィルター', ''),
      ...read().map(item => new Option(item.name, item.id)));
    select.value = selected;
    if (select.selectedIndex === -1) select.selectedIndex = 0;
    select.disabled = pending;
    add.disabled = pending;
    update.disabled = pending || !select.value;
    remove.disabled = pending || !select.value;
    save.disabled = pending;
  }

  function hideName() {
    row.hidden = true;
    name.value = '';
  }

  select.addEventListener('change', () => {
    const item = read().find(item => item.id === select.value);
    if (item) apply(item);
    hideName();
    status.textContent = '';
    refresh();
  });

  async function commit(next, selected, message) {
    if (pending) return;
    pending = true;
    refresh();
    try {
      await write(next);
      hideName();
      status.textContent = message;
      refresh(selected);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : '条件を保存できませんでした。';
    } finally {
      pending = false;
      refresh();
    }
  }

  add.addEventListener('click', () => {
    row.hidden = false;
    status.textContent = '';
    name.focus();
  });
  cancel.addEventListener('click', () => {
    if (pending) return;
    hideName();
    add.focus();
  });

  function addSearch() {
    const label = name.value.trim();
    if (!label) {
      status.textContent = '検索条件名を入力してください。';
      name.focus();
      return;
    }
    const entries = read();
    if (entries.some(item => item.name.normalize('NFKC') === label.normalize('NFKC'))) {
      status.textContent = '同じ名前の検索条件があります。';
      name.focus();
      return;
    }
    const id = crypto.randomUUID();
    return commit([...entries, { ...capture(), id, name: label }], id, '検索条件を保存しました。');
  }
  save.addEventListener('click', addSearch);
  name.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    addSearch();
  });
  update.addEventListener('click', () => {
    const id = select.value;
    const condition = capture();
    return commit(read().map(item => item.id === id ? { ...item, ...condition } : item), id, '検索条件を更新しました。');
  });
  remove.addEventListener('click', () => {
    const id = select.value;
    const item = read().find(entry => entry.id === id);
    if (!item || !window.confirm(`検索条件「${item.name}」を削除しますか？`)) return;
    return commit(read().filter(entry => entry.id !== id), '', '検索条件を削除しました。');
  });

  return {
    get pending() { return pending; },
    reset() {
      hideName();
      status.textContent = '';
      refresh('');
    },
  };
}
