import { apiBase } from './sync-location.js';
import { ArchiveReader } from './archive-reader.js';
import { clearDownloadParts, loadDownloadPart, saveDownloadPart } from './storage.js';
import { isSyncKey, syncKeyId } from '../sync/access-key.mjs';
import { isPackageId, partCount, partSize, SYNC_PART_BYTES, validPackage } from '../sync/package-format.mjs';

async function fileSession(key) {
  if (!isSyncKey(key)) throw new Error('先に同期IDを保存してください。');
  const account = await syncKeyId(key);
  async function request(path, { headers, ...options } = {}) {
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 45_000);
    try {
      const response = await fetch(apiBase + '/files' + path, {
        ...options, signal: abort.signal, credentials: 'omit', cache: 'no-store',
        headers: { Authorization: `Bearer ${key}`, 'X-APKG-Sync-Account': account, ...headers },
      });
      if (response.status === 503) throw new Error('このサイトではAPKG本体の同期を利用できません。');
      if (!response.ok) throw new Error('APKGの通信を完了できませんでした。もう一度お試しください。');
      return response.headers.get('content-type')?.startsWith('application/octet-stream') ? await response.arrayBuffer() : await response.json();
    } catch (error) {
      if (abort.signal.aborted) throw new Error('通信が時間内に終わりませんでした。もう一度お試しください。');
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  return { account, request };
}

async function sendPackage(file, key, report) {
  if (!file?.archive) throw new Error('このAPKGの元ファイルをもう一度読み込んでください。学習記録は残ります。');
  const { id, filename: name, archive } = file;
  const { size } = archive;
  if (!validPackage({ name, size })) throw new Error('512 MB以下のAPKGを送信できます。');
  const { request } = await fileSession(key);
  const route = '/' + id;
  const status = await request(route, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, size }),
  });
  if (status.id !== id || status.size !== size || !Array.isArray(status.missing)) throw new Error('同期先のファイル情報を確認できませんでした。');
  if (status.ready) return;
  const reader = archive.id ? new ArchiveReader(archive) : undefined;
  const missing = new Set(status.missing);
  const total = partCount(size);
  for (const index of missing) {
    if (!Number.isInteger(index) || index < 0 || index >= total) throw new Error('同期先のファイル情報を確認できませんでした。');
  }
  let sent = total - missing.size;
  report(sent, total);
  for (const index of missing) {
    const start = index * SYNC_PART_BYTES;
    const length = partSize(size, index);
    const body = reader ? await reader.readUint8Array(start, length) : archive.slice(start, start + length);
    await request(`${route}/parts/${index}`, { method: 'PUT', body });
    report(++sent, total);
  }
  await request(route + '/complete', { method: 'POST' });
}

async function listPackages(key) {
  const { request } = await fileSession(key);
  const entries = [];
  let cursor;
  do {
    const result = await request(cursor ? '?cursor=' + encodeURIComponent(cursor) : '');
    if (!Array.isArray(result.files)) throw new Error('同期先の一覧を確認できませんでした。');
    entries.push(...result.files.filter(item => isPackageId(item.id) && validPackage(item)));
    cursor = result.cursor;
  } while (cursor);
  return entries;
}

async function receivePackage(metadata, key, report) {
  const { account, request } = await fileSession(key);
  const total = partCount(metadata.size);
  const parts = [];
  for (let index = 0; index < total; index++) {
    const length = partSize(metadata.size, index);
    let chunk = await loadDownloadPart(account, metadata.id, index);
    if (!(chunk instanceof ArrayBuffer) || chunk.byteLength !== length) {
      chunk = await request(`/${metadata.id}/parts/${index}`);
      if (!(chunk instanceof ArrayBuffer) || chunk.byteLength !== length) {
        throw new Error('受け取ったAPKGのサイズが一致しません。');
      }
      await saveDownloadPart(account, metadata.id, index, chunk);
    }
    parts.push(new Blob([chunk]));
    report(index + 1, total);
  }
  const file = new File(parts, metadata.name, { type: 'application/zip' });
  return { file, account, total };
}

export function setupPackageSync(panel, { key, packageInUse, importPackage, restoreProgress, transferState, canStart }) {
  const send = panel.querySelector('#package-sync-send');
  const refresh = panel.querySelector('#package-sync-list');
  const receive = panel.querySelector('#package-sync-receive');
  const select = panel.querySelector('#package-sync-file');
  const tools = panel.querySelector('#package-sync-receive-tools');
  const status = panel.querySelector('#package-sync-status');
  let entries = new Map();
  let pending = false;

  function report(done, total) {
    status.textContent = `APKGを転送しています（${Math.floor(done / total * 100)}％）。`;
  }

  async function run(action) {
    if (pending) return;
    if (!canStart()) {
      status.textContent = '入力した同期IDを保存し、学習記録の同期が終わってからお試しください。';
      return;
    }
    pending = true;
    transferState(true);
    send.disabled = refresh.disabled = receive.disabled = true;
    status.textContent = '同期先に接続しています。';
    try {
      await action();
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'APKGを同期できませんでした。';
    } finally {
      pending = false;
      transferState(false);
      send.disabled = refresh.disabled = receive.disabled = false;
    }
  }

  send.addEventListener('click', () => run(async () => {
    await sendPackage(packageInUse(), key(), report);
    status.textContent = 'APKGを送りました。別の端末から受け取れます。';
  }));
  refresh.addEventListener('click', () => run(async () => {
    entries = new Map((await listPackages(key())).map(item => [item.id, item]));
    select.replaceChildren(...[...entries.values()].map(item => new Option(item.name, item.id)));
    tools.hidden = entries.size === 0;
    status.textContent = entries.size ? `${entries.size}件のAPKGを受け取れます。` : '受け取れるAPKGはまだありません。';
  }));
  receive.addEventListener('click', () => run(async () => {
    const entry = entries.get(select.value);
    if (!entry) return;
    const download = await receivePackage(entry, key(), report);
    status.textContent = 'APKGを確認しています。';
    try {
      await importPackage(download, entry.id);
    } catch (error) {
      if (error.code === 'package_mismatch') await clearDownloadParts(download.account, entry.id, download.total);
      throw error;
    }
    status.textContent = 'APKGを受け取り、学習記録を確認しています。';
    const saved = 'APKGを受け取り、デッキ一覧に追加しました。';
    try {
      const result = await restoreProgress(entry.id, key());
      if (result === 'downloaded') {
        status.textContent = 'APKGを受け取り、別の端末の学習記録も反映しました。';
      } else if (result === 'conflict' || result === 'account-changed') {
        status.textContent = saved + ' この端末の学習記録は保持しました。';
      } else if (result === 'unchanged') {
        status.textContent = saved;
      } else {
        status.textContent = saved + ' 学習記録は上のボタンから同期できます。';
      }
    } catch {
      status.textContent = saved + ' 学習記録は上のボタンから同期できます。';
    }
  }));
  return () => {
    entries.clear();
    select.replaceChildren();
    tools.hidden = true;
    status.textContent = '';
  };
}
