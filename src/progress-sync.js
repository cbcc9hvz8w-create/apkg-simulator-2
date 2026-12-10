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
  if (response.status === 401) return { signIn: true };
  if (response.status === 409) return { conflict: true };
  if (response.status === 413) throw new Error('学習記録が同期できる容量を超えています。');
  if (!response.ok) throw new Error('同期先と通信できませんでした。');
  return response.json();
}

export async function synchronizeProgress(id, cards) {
  const identity = await call('/account');
  if (identity.signIn) return 'sign-in';
  const account = identity.accountId;
  if (typeof account !== 'string' || !account) throw new Error('同期先のアカウントを確認できませんでした。');
  const local = await readSyncSnapshot(id);
  if (local.checkpoint && local.checkpoint.account !== account) return 'account-changed';
  const allowedCards = new Set(cards.map(card => card.id));
  if (!validateSnapshot(local.snapshot, allowedCards)) throw new Error('この端末の学習記録の形式を確認できませんでした。');

  const route = '/progress/' + encodeURIComponent(id);
  const accountHeader = { 'X-APKG-Sync-Account': account };
  const remote = await call(route, { headers: accountHeader });
  if (remote.signIn) return 'sign-in';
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
    if (saved.signIn) return 'sign-in';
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
  const link = panel.querySelector('a');
  const messages = {
    uploaded: 'この端末の学習記録を同期しました。',
    downloaded: '別の端末の学習記録を反映しました。',
    unchanged: '同期する変更はありません。',
    conflict: '両方の端末に別の変更があります。学習記録を上書きせず、同期を止めました。',
    'account-changed': 'このデッキを同期したときと異なるアカウントです。',
    'sign-in': '同じChatGPTアカウントでサインインしてください。',
  };
  if (!document.querySelector('meta[name="apkg-cloud-sync"][content="enabled"]')) return;
  button.hidden = false;
  button.addEventListener('click', async () => {
    panel.hidden = false;
    button.disabled = true;
    link.hidden = true;
    status.textContent = '同期しています。';
    try {
      const result = await runSync();
      link.hidden = result !== 'sign-in';
      status.textContent = messages[result] ?? 'ほかの処理が終わってから同期してください。';
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : '同期できませんでした。';
    } finally {
      button.disabled = false;
    }
  });
}
