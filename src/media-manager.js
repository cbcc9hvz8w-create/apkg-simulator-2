import { unpackEntry } from './apkg.js';
import { collectMediaReferences, imageMime } from './media-references.js';

const pageSize = 60;
const decoder = new TextDecoder();
const compareNames = new Intl.Collator('ja', { numeric: true }).compare;
const folded = name => name.normalize('NFKC').toLowerCase();

function fileAction(name, action, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset[action] = name;
  button.textContent = label;
  button.setAttribute('aria-label', `${name}を${label}`);
  return button;
}

async function readReplacement(file, type) {
  if (file.type && file.type !== type) throw new Error('同じ形式の画像ファイルを選んでください。');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return bytes;
  } catch {
    throw new Error('選んだファイルを画像として読み込めませんでした。');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function setupMediaManager(dialog) {
  const title = dialog.querySelector('#media-manager-package');
  const form = dialog.querySelector('#media-manager-form');
  const query = dialog.querySelector('#media-manager-query');
  const scope = dialog.querySelector('#media-manager-scope');
  const status = dialog.querySelector('#media-manager-status');
  const rows = dialog.querySelector('#media-manager-list');
  const more = dialog.querySelector('#media-manager-more');
  const preview = dialog.querySelector('#media-manager-preview');
  const totals = dialog.querySelectorAll('[data-media-count]');
  const input = dialog.querySelector('#replace-media-file');
  const prepareOrganize = dialog.querySelector('#prepare-media-organize');
  const confirmOrganize = dialog.querySelector('#confirm-media-organize');
  const applyOrganize = dialog.querySelector('#apply-media-organize');
  const cancelOrganize = dialog.querySelector('#cancel-media-organize');
  const organizeTarget = dialog.querySelector('#media-organize-target');
  const changeStatus = dialog.querySelector('#media-change-status');
  const close = dialog.querySelector('#close-media-manager');
  const back = dialog.querySelector('#back-from-media-manager');
  let files;
  let matches = [];
  let shown = 0;
  let generation = 0;
  let previewRequest = 0;
  let previewUrl;
  let archive;
  let diskNames;
  let references;
  let edits;
  let commit;
  let picking;
  let saving = false;

  function hideConfirmation() {
    confirmOrganize.hidden = true;
    prepareOrganize.setAttribute('aria-expanded', 'false');
  }

  function showFiles() {
    const unused = [...diskNames].filter(name => !references.has(name) && !edits.entries.get(name)?.hidden);
    const missing = [...references].filter(name => !diskNames.has(name));
    const counts = { stored: diskNames.size, referenced: references.size, unused: unused.length, missing: missing.length };
    for (const counter of totals) counter.textContent = counts[counter.dataset.mediaCount].toLocaleString('ja-JP');
    files = [
      ...[...diskNames].map(name => ({
        name,
        kind: references.has(name) ? 'used' : edits.entries.get(name)?.hidden ? 'hidden' : 'unused',
      })),
      ...missing.map(name => ({ name, kind: 'missing' })),
    ].sort((a, b) => compareNames(a.name, b.name));
    prepareOrganize.disabled = !unused.length;
    filter();
  }

  function clearPreview() {
    previewRequest++;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
    preview.replaceChildren();
    preview.hidden = true;
  }

  function renderNext() {
    for (const { name, kind } of matches.slice(shown, shown + pageSize)) {
      const row = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = name;
      const detail = document.createElement('small');
      const edit = edits.entries.get(name);
      detail.textContent = { used: '参照あり', unused: '未使用', missing: '不足', hidden: '整理済み' }[kind];
      const actions = document.createElement('div');
      actions.className = 'media-file-actions';
      if (kind !== 'missing' && imageMime(name)) {
        actions.append(fileAction(name, 'preview', '確認'));
        if (kind !== 'hidden') actions.append(fileAction(name, 'replace', '置換'));
      }
      if (edit) {
        if (edit.replaced) detail.textContent += '・置換済み';
        actions.append(fileAction(name, 'restore', edit.hidden ? '元の一覧に戻す' : '元の画像に戻す'));
      }
      row.append(label, detail, actions);
      rows.append(row);
    }
    shown = Math.min(shown + pageSize, matches.length);
    more.hidden = shown >= matches.length;
  }

  function filter() {
    if (!files) return;
    const text = folded(query.value.trim());
    matches = files.filter(({ name, kind }) =>
      (scope.value ? scope.value === kind : kind !== 'hidden') && (!text || folded(name).includes(text)));
    rows.replaceChildren();
    shown = 0;
    status.textContent = matches.length ? `${matches.length.toLocaleString('ja-JP')}件` : '該当するファイルがありません。';
    renderNext();
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    filter();
  });
  query.addEventListener('input', filter);
  scope.addEventListener('change', filter);
  more.addEventListener('click', renderNext);
  async function submitChanges(buildChanges, message) {
    if (saving || !commit) return;
    saving = true;
    for (const control of [close, back, prepareOrganize, applyOrganize, cancelOrganize]) control.disabled = true;
    changeStatus.textContent = '';
    try {
      const updates = await buildChanges();
      edits = await commit(edits.version, updates);
      clearPreview();
      hideConfirmation();
      showFiles();
      changeStatus.textContent = message;
    } catch (error) {
      changeStatus.textContent = error instanceof Error ? error.message : '変更を保存できませんでした。';
    } finally {
      saving = false;
      for (const control of [close, back, applyOrganize, cancelOrganize]) control.disabled = false;
      prepareOrganize.disabled = !files?.some(file => file.kind === 'unused');
    }
  }

  prepareOrganize.addEventListener('click', () => {
    const unused = files.filter(file => file.kind === 'unused');
    if (!unused.length) return;
    organizeTarget.textContent = `未使用のファイル${unused.length.toLocaleString('ja-JP')}件を一覧から除きます。「整理済み」から戻せます。`;
    confirmOrganize.hidden = false;
    prepareOrganize.setAttribute('aria-expanded', 'true');
    cancelOrganize.focus();
  });
  cancelOrganize.addEventListener('click', () => {
    hideConfirmation();
    prepareOrganize.focus();
  });
  applyOrganize.addEventListener('click', () => {
    if (!files || confirmOrganize.hidden) return;
    const unused = files.filter(file => file.kind === 'unused');
    void submitChanges(
      () => new Map(unused.map(({ name }) => [name, { hidden: true }])),
      `${unused.length.toLocaleString('ja-JP')}件を整理しました。`,
    );
  });
  input.addEventListener('change', () => {
    const file = input.files[0];
    const name = picking;
    picking = undefined;
    if (!file || !name || !dialog.open) return;
    void submitChanges(async () => new Map([[name, { bytes: await readReplacement(file, imageMime(name)) }]]), `「${name}」を置換しました。`);
  });
  rows.addEventListener('click', async event => {
    if (saving) return;
    const replace = event.target.closest('button[data-replace]');
    if (replace) {
      picking = replace.dataset.replace;
      input.accept = imageMime(picking);
      input.value = '';
      input.click();
      return;
    }
    const restore = event.target.closest('button[data-restore]');
    if (restore) {
      const name = restore.dataset.restore;
      void submitChanges(() => new Map([[name, {}]]), `「${name}」を元に戻しました。`);
      return;
    }
    const button = event.target.closest('button[data-preview]');
    if (!button || !archive) return;
    const name = button.dataset.preview;
    clearPreview();
    const request = previewRequest;
    preview.hidden = false;
    preview.textContent = '画像を読み込んでいます。';
    try {
      const bytes = await archive.read(name);
      if (request !== previewRequest || !dialog.open) return;
      if (!bytes) throw new Error('保存された画像が見つかりません。');
      const image = document.createElement('img');
      const caption = document.createElement('figcaption');
      caption.textContent = name;
      image.alt = name;
      previewUrl = URL.createObjectURL(new Blob([unpackEntry(bytes)], { type: imageMime(name) }));
      image.src = previewUrl;
      image.addEventListener('error', () => {
        if (request === previewRequest) preview.textContent = '画像を表示できませんでした。';
      }, { once: true });
      preview.replaceChildren(caption, image);
      preview.scrollIntoView({ block: 'nearest' });
    } catch {
      if (request === previewRequest && dialog.open) preview.textContent = '画像を表示できませんでした。';
    }
  });
  close.addEventListener('click', () => { if (!saving) dialog.close(); });
  back.addEventListener('click', () => { if (!saving) dialog.close(); });
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    generation++;
    archive = undefined;
    picking = undefined;
    commit = undefined;
    clearPreview();
  });

  return async ({ filename, cards, names, media, faces, changes, save }) => {
    if (dialog.open) return;
    clearPreview();
    const request = ++generation;
    const active = () => request === generation && dialog.open;
    archive = media;
    diskNames = names;
    edits = changes;
    commit = save;
    references = undefined;
    files = undefined;
    changeStatus.textContent = '';
    prepareOrganize.disabled = true;
    hideConfirmation();
    query.value = '';
    scope.value = '';
    rows.replaceChildren();
    more.hidden = true;
    for (const counter of totals) counter.textContent = '—';
    title.textContent = filename;
    status.textContent = 'メディアの参照を調べています。';
    dialog.showModal();
    try {
      const found = await collectMediaReferences(cards, faces, names, async name => {
        try {
          const bytes = await media.read(name);
          return bytes && decoder.decode(unpackEntry(bytes));
        } catch { return undefined; }
      }, active);
      if (!active() || !found) return;
      references = found;
      showFiles();
    } catch {
      if (active()) status.textContent = 'メディアの参照状況を確認できませんでした。';
    }
  };
}
