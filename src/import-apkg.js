export function importApkg(file, expectedId) {
  const worker = new Worker(new URL('./import-worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    worker.addEventListener('message', ({ data }) => {
      if (data.error) reject(Object.assign(new Error(data.error), { code: data.code }));
      else resolve(data);
    }, { once: true });
    worker.addEventListener('error', () => reject(new Error('APKGの読み込みを開始できませんでした。')), { once: true });
    worker.addEventListener('messageerror', () => reject(new Error('APKGの読み込み結果を受け取れませんでした。')), { once: true });
    worker.postMessage({ file, expectedId });
  }).finally(() => worker.terminate());
}
