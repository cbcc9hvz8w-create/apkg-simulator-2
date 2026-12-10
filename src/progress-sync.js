import { apiBase } from './sync-location.js';
import { setupPackageSync } from './package-sync.js';
import { createSyncKey, isSyncKey, syncKeyId } from '../sync/access-key.mjs';
import { canonical, mergeIndependentReviews } from '../sync/merge-progress.mjs';
import { planProgressSync } from '../sync/plan.mjs';
import { hasProgress, validateSnapshot } from '../sync/snapshot.mjs';
import { readSyncSnapshot, saveSyncCheckpoint } from './storage.js';

const storageKey = 'apkg-sync-id-v1';

export function hasSavedSyncId() {
  try { return isSyncKey(localStorage.getItem(storageKey)); }
  catch { return false; }
}

async function snapshotHash(snapshot) {
  if (!snapshot) return null;
  const bytes = new TextEncoder().encode(JSON.stringify(canonical(snapshot)));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function call(path, options) {
  const request = new AbortController();
  const timeout = setTimeout(() => request.abort(), 12_000);
  try {
    const response = await fetch(apiBase + path, { ...options, credentials: 'omit', cache: 'no-store', signal: request.signal });
    if (response.status === 401) return { keyRequired: true };
    if (response.status === 409) return { conflict: true };
    if (response.status === 426) throw new Error('更新確認でアプリを更新してから同期してください。');
    if (response.status === 413) throw new Error('学習記録が同期できる容量を超えています。');
    if (!response.ok) throw new Error('同期先と通信できませんでした。');
    return await response.json();
  } catch (error) {
    if (request.signal.aborted) throw new Error('同期先から時間内に応答がありませんでした。');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function synchronizeProgress({ id, collection, revision }, key, applyDownload, { downloadOnly = false } = {}) {
  if (!isSyncKey(key)) return 'key-required';
  const account = await syncKeyId(key);
  const local = await readSyncSnapshot(id, { withOptions: true, withCards: true, sinceRevision: revision });
  if (local.checkpoint && local.checkpoint.account !== account) return 'account-changed';
  const allowedCards = new Map(collection.cards.map(card => [card.id, card]));
  const allowedDecks = new Set(collection.decks.keys());
  if (!validateSnapshot(local.snapshot, allowedCards, allowedDecks)) throw new Error('この端末の学習記録の形式を確認できませんでした。');

  const route = '/progress/' + encodeURIComponent(id) + '?deckOptions=1&cards=1&tagEdits=1&steps=2&dayLimits=4&suspensions=1&reviewOrder=4&interday=1&presets=1&answerTimer=1&newCardOrder=1&lapseCount=1&fsrs=2&loadBalance=1';
  const accountHeader = { Authorization: `Bearer ${key}`, 'X-APKG-Sync-Account': account };
  const remote = await call(route, { headers: accountHeader });
  if (remote.keyRequired) return 'key-required';
  if (remote.conflict) return 'account-changed';
  if (!Number.isSafeInteger(remote.revision) ||
      (remote.revision ? !validateSnapshot(remote.snapshot, allowedCards, allowedDecks) : remote.snapshot !== null)) {
    throw new Error('同期先の学習記録の形式を確認できませんでした。');
  }

  // An explicit reset is still a change once the deck has been synchronized.
  const localHash = hasProgress(local.snapshot) || local.snapshot.deckOptions || local.snapshot.cardChanges || local.checkpoint ? await snapshotHash(local.snapshot) : null;
  const remoteHash = await snapshotHash(remote.snapshot);
  const plan = planProgressSync({ hash: localHash }, { revision: remote.revision, hash: remoteHash }, local.checkpoint);
  let snapshot = local.snapshot;
  if (plan === 'conflict') {
    const base = local.checkpoint?.base;
    const merged = !downloadOnly && remote.snapshot &&
      validateSnapshot(base, allowedCards, allowedDecks) && mergeIndependentReviews(base, snapshot, remote.snapshot);
    if (!merged || !validateSnapshot(merged, allowedCards, allowedDecks)) return 'conflict';
    const applied = await applyDownload(local.revision, {
      account, revision: remote.revision, hash: remoteHash, base: remote.snapshot,
    }, merged);
    if (!applied) return 'download-pending';
    snapshot = merged;
  }

  if (plan === 'upload' || plan === 'conflict') {
    if (downloadOnly) return 'unchanged';
    const saved = await call(route, {
      method: 'PUT', headers: { ...accountHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: remote.revision, snapshot }),
    });
    if (saved.keyRequired) return 'key-required';
    if (saved.conflict) return 'conflict';
    if (saved.revision !== remote.revision + 1) throw new Error('同期先の版を確認できませんでした。');
    const hash = plan === 'upload' ? localHash : await snapshotHash(snapshot);
    await saveSyncCheckpoint(id, { account, revision: saved.revision, hash, base: snapshot }, local.revision);
    return plan === 'upload' ? 'uploaded' : 'merged';
  }

  if (plan === 'download') {
    const applied = await applyDownload(local.revision, { account, revision: remote.revision, hash: remoteHash, base: remote.snapshot }, remote.snapshot);
    return applied ? 'downloaded' : 'download-pending';
  }

  if (remote.revision && (remote.revision !== local.checkpoint?.revision || !local.checkpoint?.base)) {
    await saveSyncCheckpoint(id, { account, revision: remote.revision, hash: remoteHash, base: remote.snapshot }, local.revision);
  }
  return 'unchanged';
}

export function setupProgressSync(dialog, runSync, canAutoSync, packageActions) {
  const button = dialog.querySelector('#progress-sync');
  const panel = dialog.querySelector('#progress-sync-panel');
  const status = dialog.querySelector('#progress-sync-status');
  const field = panel.querySelector('#progress-sync-key');
  const create = panel.querySelector('#progress-sync-create-key');
  const copy = panel.querySelector('#progress-sync-copy-key');
  const save = panel.querySelector('#progress-sync-save-key');
  const autoStorageKey = 'apkg-auto-sync-v1';
  const automatic = panel.querySelector('#progress-sync-auto');
  const messages = {
    uploaded: 'この端末の学習記録を同期しました。',
    downloaded: '別の端末の学習記録を反映しました。',
    merged: '両方の端末で解いた別々のカードの学習記録をまとめました。',
    unchanged: '同期する変更はありません。',
    conflict: '両方の端末に別の変更があります。学習記録を上書きせず、同期を止めました。',
    'download-pending': '別の端末に新しい学習記録があります。デッキ一覧に戻ると取り込みます。',
    'account-changed': 'このデッキを同期したときと異なる同期IDです。',
    'no-deck': '先にAPKGを読み込むか、下の「APKGと画像の同期」から受け取ってください。',
    'key-required': '同期IDを作るか、もう一方の端末で作った同期IDを保存してください。',
  };
  if (!apiBase) return () => {};
  button.hidden = false;
  let key;
  let timer;
  let pending = false;
  let transferBusy = false;
  let rerun = false;
  try {
    key = localStorage.getItem(storageKey);
    automatic.checked = Boolean(key && localStorage.getItem(autoStorageKey) === 'on');
  }
  catch { /* The browser may deny persistent storage. */ }
  field.value = key ?? '';
  automatic.disabled = !isSyncKey(key);

  function saveKey(next) {
    if (!isSyncKey(next)) {
      status.textContent = '同期IDを確認してください。';
      return;
    }
    try {
      if (key !== next) {
        localStorage.removeItem(autoStorageKey);
        automatic.checked = false;
        clearTimeout(timer);
        resetFiles();
      }
      localStorage.setItem(storageKey, next);
      key = next;
      automatic.disabled = false;
      field.type = 'password';
      field.value = next;
      status.textContent = '同期IDを保存しました。';
    } catch {
      status.textContent = 'この端末に同期IDを保存できませんでした。';
    }
  }

  const resetFiles = setupPackageSync(panel, {
    ...packageActions,
    key: () => key,
    canStart: () => !pending && field.value.trim() === key,
    transferState(active) {
      transferBusy = active;
      create.disabled = active;
      save.disabled = active;
      if (!active && rerun) {
        rerun = false;
        schedule();
      }
    },
  });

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

  function schedule() {
    if (!automatic.checked || !isSyncKey(key)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!automatic.checked || document.hidden || !navigator.onLine) return;
      if (pending || transferBusy) {
        rerun = true;
        return;
      }
      if (!canAutoSync()) return;
      run(true);
    }, 1500);
  }

  automatic.addEventListener('change', () => {
    try {
      if (automatic.checked) {
        localStorage.setItem(autoStorageKey, 'on');
        schedule();
      } else {
        localStorage.removeItem(autoStorageKey);
        clearTimeout(timer);
      }
    } catch {
      automatic.checked = false;
      status.textContent = '自動同期の設定を保存できませんでした。';
    }
  });

  async function run(background) {
    if (pending || transferBusy) {
      rerun = true;
      return;
    }
    pending = true;
    create.disabled = true;
    save.disabled = true;
    if (!background) status.textContent = '同期しています。';
    try {
      const result = await runSync(key, background);
      if (result) status.textContent = messages[result];
    } catch (error) {
      status.textContent = error instanceof Error && error.name !== 'TimeoutError' ? error.message : '同期できませんでした。';
    } finally {
      pending = false;
      create.disabled = false;
      save.disabled = false;
      if (rerun) {
        rerun = false;
        schedule();
      }
    }
  }

  button.addEventListener('click', () => {
    panel.hidden = false;
    if (!isSyncKey(key)) {
      status.textContent = messages['key-required'];
      return;
    }
    if (field.value.trim() !== key) {
      status.textContent = '入力した同期IDを保存してから同期してください。';
      return;
    }
    if (transferBusy) {
      status.textContent = 'APKGの転送が終わってから同期してください。';
      return;
    }
    if (!pending) run(false);
  });

  window.addEventListener('online', schedule);
  document.addEventListener('close', schedule, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });
  return schedule;
}
