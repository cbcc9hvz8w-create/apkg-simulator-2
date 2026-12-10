import { createSyncKey, isSyncKey, syncKeyId } from '../sync/access-key.mjs';
import { planProgressSync } from '../sync/plan.mjs';
import { hasProgress, validateSnapshot } from '../sync/snapshot.mjs';
import { readSyncSnapshot, saveSyncSnapshot } from './storage.js';

const api = '/api/sync/v1';

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

async function snapshotHash(snapshot) {
  if (!snapshot) return null;
  const bytes = new TextEncoder().encode(JSON.stringify(canonical(snapshot)));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function call(path, options) {
  const response = await fetch(api + path, { ...options, credentials: 'same-origin', cache: 'no-store' });
  if (response.status === 401) return { keyRequired: true };
  if (response.status === 409) return { conflict: true };
  if (response.status === 413) throw new Error('学習記録が同期できる容量を超えています。');
  if (!response.ok) throw new Error('同期先と通信できませんでした。');
  return response.json();
}

export async function synchronizeProgress(id, cards, key) {
  if (!isSyncKey(key)) return 'key-required';
  const account = await syncKeyId(key);
  const local = await readSyncSnapshot(id);
  if (local.checkpoint && local.checkpoint.account !== account) return 'account-changed';
  const allowedCards = new Set(cards.map(card => card.id));
  if (!validateSnapshot(local.snapshot, allowedCards)) throw new Error('この端末の学習記録の形式を確認できませんでした。');

  const route = '/progress/' + encodeURIComponent(id);
  const accountHeader = { Authorization: `Bearer ${key}`, 'X-APKG-Sync-Account': account };
  const remote = await call(route, { headers: accountHeader });
  if (remote.keyRequired) return 'key-required';
  if (remote.conflict) return 'account-changed';
  if (!Number.isSafeInteger(remote.revision) ||
      (remote.revision ? !validateSnapshot(remote.snapshot, allowedCards) : remote.snapshot !== null)) {
    throw new Error('同期先の学習記録の形式を確認できませんでした。');
  }

  // An explicit reset is still a change once the deck has been synchronized.
  const localHash = hasProgress(local.snapshot) || local.checkpoint ? await snapshotHash(local.snapshot) : null;
  const remoteHash = await snapshotHash(remote.snapshot);
  const plan = planProgressSync({ hash: localHash }, { revision: remote.revision, hash: remoteHash }, local.checkpoint);
  if (plan === 'conflict') return 'conflict';

  if (plan === 'upload') {
    const saved = await call(route, {
      method: 'PUT', headers: { ...accountHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: remote.revision, snapshot: local.snapshot }),
    });
    if (saved.keyRequired) return 'key-required';
    if (saved.conflict) return 'conflict';
    if (saved.revision !== remote.revision + 1) throw new Error('同期先の版を確認できませんでした。');
    await saveSyncSnapshot(id, local.revision, { account, revision: saved.revision, hash: localHash });
    return 'uploaded';
  }

  if (plan === 'download') {
    await saveSyncSnapshot(id, local.revision, { account, revision: remote.revision, hash: remoteHash }, remote.snapshot);
    return 'downloaded';
  }

  if (remote.revision && remote.revision !== local.checkpoint?.revision) {
    await saveSyncSnapshot(id, local.revision, { account, revision: remote.revision, hash: remoteHash });
  }
  return 'unchanged';
}

export function setupProgressSync(dialog, runSync) {
  const button = dialog.querySelector('#progress-sync');
  const panel = dialog.querySelector('#progress-sync-panel');
  const status = dialog.querySelector('#progress-sync-status');
  const field = panel.querySelector('#progress-sync-key');
  const create = panel.querySelector('#progress-sync-create-key');
  const copy = panel.querySelector('#progress-sync-copy-key');
  const save = panel.querySelector('#progress-sync-save-key');
  const storageKey = 'apkg-sync-id-v1';
  const messages = {
    uploaded: 'この端末の学習記録を同期しました。',
    downloaded: '別の端末の学習記録を反映しました。',
    unchanged: '同期する変更はありません。',
    conflict: '両方の端末に別の変更があります。学習記録を上書きせず、同期を止めました。',
    'account-changed': 'このデッキを同期したときと異なる同期IDです。',
    'key-required': '同期IDを作るか、もう一方の端末で作った同期IDを保存してください。',
  };
  if (!document.querySelector('meta[name="apkg-cloud-sync"][content="enabled"]')) return;
  button.hidden = false;
  let key;
  try { key = localStorage.getItem(storageKey); }
  catch { /* The browser may deny persistent storage. */ }
  field.value = key ?? '';

  function saveKey(next) {
    if (!isSyncKey(next)) {
      status.textContent = '同期IDを確認してください。';
      return;
    }
    try {
      localStorage.setItem(storageKey, next);
      key = next;
      field.type = 'password';
      field.value = next;
      status.textContent = '同期IDを保存しました。';
    } catch {
      status.textContent = 'この端末に同期IDを保存できませんでした。';
    }
  }

  create.addEventListener('click', () => {
    if (key && !window.confirm('同期IDを置き換えますか？ 元の同期IDを控えておいてください。')) return;
    saveKey(createSyncKey());
  });
  save.addEventListener('click', () => saveKey(field.value.trim()));
  copy.addEventListener('click', async () => {
    if (!isSyncKey(key)) {
      status.textContent = messages['key-required'];
      return;
    }
    try {
      await navigator.clipboard.writeText(key);
      status.textContent = '同期IDをコピーしました。';
    } catch {
      field.value = key;
      field.type = 'text';
      field.focus();
      field.select();
      status.textContent = '同期IDを選択しました。コピーしてください。';
    }
  });
  field.addEventListener('blur', () => { field.type = 'password'; });

  button.addEventListener('click', async () => {
    panel.hidden = false;
    if (!isSyncKey(key)) {
      status.textContent = messages['key-required'];
      return;
    }
    if (field.value.trim() !== key) {
      status.textContent = '入力した同期IDを保存してから同期してください。';
      return;
    }
    button.disabled = true;
    status.textContent = '同期しています。';
    try {
      const result = await runSync(key);
      status.textContent = messages[result] ?? 'ほかの処理が終わってから同期してください。';
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : '同期できませんでした。';
    } finally {
      button.disabled = false;
    }
  });
}
