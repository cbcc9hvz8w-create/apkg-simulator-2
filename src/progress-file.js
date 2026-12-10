import { isPackageId } from '../sync/package-format.mjs';
import { hasProgress, validateSnapshot } from '../sync/snapshot.mjs';
import { readSyncSnapshot } from './storage.js';

const format = 'apkg-simulator-progress-v1';
const maxSize = 32 * 1024 * 1024;

function validate(state, snapshot) {
  if (!validateSnapshot(snapshot, new Set(state.collection.cards.map(card => card.id)))) {
    throw new Error('学習記録の内容を確認できませんでした。');
  }
  if (Object.values(snapshot.progress).some(attempt => attempt.learningStep !== undefined)) {
    throw new Error('途中の習得ステップを移すには、同期IDを使ってください。');
  }
  if (!hasProgress(snapshot)) throw new Error('移せる学習記録がありません。');
}

export async function progressFile(state) {
  const { snapshot } = await readSyncSnapshot(state.id);
  validate(state, snapshot);
  const blob = new Blob([JSON.stringify({ format, packageId: state.id, snapshot })], { type: 'application/json' });
  if (blob.size > maxSize) throw new Error('学習記録が32 MBを超えています。');
  return blob;
}

export async function readProgressFile(file, state) {
  if (file.size > maxSize) throw new Error('学習記録が32 MBを超えています。');
  let data;
  try { data = JSON.parse(await file.text()); }
  catch { throw new Error('学習記録のファイルを確認できませんでした。'); }
  if (data?.format !== format || !isPackageId(data.packageId)) {
    throw new Error('このアプリの学習記録ファイルを選んでください。');
  }
  if (data.packageId !== state.id) throw new Error('学習記録とAPKGが一致しません。元と同じAPKGを選んでください。');
  validate(state, data.snapshot);
  return data.snapshot;
}
