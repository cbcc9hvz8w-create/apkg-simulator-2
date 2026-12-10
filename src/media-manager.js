import { unpackEntry } from './apkg.js';
import { collectMediaReferences, imageMime } from './media-references.js';

const pageSize = 60;
const decoder = new TextDecoder();
const compareNames = new Intl.Collator('ja', { numeric: true }).compare;
const folded = name => name.normalize('NFKC').toLowerCase();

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
  let files;
  let matches = [];
  let shown = 0;
  let generation = 0;
  let previewRequest = 0;
  let previewUrl;
  let archive;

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
      detail.textContent = { used: '参照あり', unused: '未使用', missing: '不足' }[kind];
      row.append(label, detail);
      if (kind !== 'missing' && imageMime(name)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.preview = name;
        button.textContent = '確認';
        button.setAttribute('aria-label', `${name}を確認`);
        row.append(button);
      }
      rows.append(row);
    }
    shown = Math.min(shown + pageSize, matches.length);
    more.hidden = shown >= matches.length;
  }

  function filter() {
    if (!files) return;
    const text = folded(query.value.trim());
    matches = files.filter(({ name, kind }) =>
      (!scope.value || scope.value === kind) && (!text || folded(name).includes(text)));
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
  rows.addEventListener('click', async event => {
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
  dialog.querySelector('#close-media-manager').addEventListener('click', () => dialog.close());
  dialog.querySelector('#back-from-media-manager').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    generation++;
    archive = undefined;
    clearPreview();
  });

  return async ({ filename, cards, names, media, faces }) => {
    if (dialog.open) return;
    clearPreview();
    const request = ++generation;
    const active = () => request === generation && dialog.open;
    archive = media;
    files = undefined;
    query.value = '';
    scope.value = '';
    rows.replaceChildren();
    more.hidden = true;
    for (const counter of totals) counter.textContent = '—';
    title.textContent = filename;
    status.textContent = 'メディアの参照を調べています。';
    dialog.showModal();
    try {
      const references = await collectMediaReferences(cards, faces, names, async name => {
        try {
          const bytes = await media.read(name);
          return bytes && decoder.decode(unpackEntry(bytes));
        } catch { return undefined; }
      }, active);
      if (!active() || !references) return;
      const unused = [...names].filter(name => !references.has(name));
      const missing = [...references].filter(name => !names.has(name));
      const counts = { stored: names.size, referenced: references.size, unused: unused.length, missing: missing.length };
      for (const counter of totals) counter.textContent = counts[counter.dataset.mediaCount].toLocaleString('ja-JP');
      files = [
        ...[...names].map(name => ({ name, kind: references.has(name) ? 'used' : 'unused' })),
        ...missing.map(name => ({ name, kind: 'missing' })),
      ].sort((a, b) => compareNames(a.name, b.name));
      filter();
    } catch {
      if (active()) status.textContent = 'メディアの参照状況を確認できませんでした。';
    }
  };
}
