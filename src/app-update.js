import { version } from '../package.json';

function waitFor(target, event, ready, timeoutMessage, start = () => {}) {
  return new Promise((resolve, reject) => {
    function finish(error) {
      target.removeEventListener(event, check);
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    }
    function check() {
      if (ready()) finish();
    }
    const timer = setTimeout(() => finish(new Error(timeoutMessage)), 20000);
    target.addEventListener(event, check);
    try {
      start();
      check();
    } catch (error) {
      finish(error);
    }
  });
}

export function setupAppUpdate({ button, status, runUpdate, isBusy }) {
  const serviceWorkers = navigator.serviceWorker;
  let initialController = serviceWorkers.controller;
  if (!initialController) {
    serviceWorkers.addEventListener('controllerchange', () => {
      initialController = serviceWorkers.controller;
    }, { once: true });
  }

  const register = () => serviceWorkers.register('./service-worker.js', { updateViaCache: 'none' });
  let registration = register().catch(() => null);
  button.hidden = false;
  button.addEventListener('click', () => {
    if (isBusy()) {
      status.textContent = '処理が終わってから更新を確認してください。';
      return;
    }
    void runUpdate(async () => {
      button.disabled = true;
      status.textContent = '更新を確認しています。';
      try {
        if (!navigator.onLine) throw new Error('更新の確認にはインターネット接続が必要です。');
        let current = await registration;
        if (!current) {
          registration = register().catch(() => null);
          current = await registration;
        }
        if (!current) throw new Error('更新を確認できませんでした。時間をおいてお試しください。');
        if (!serviceWorkers.controller) {
          status.textContent = 'オフラインで使う準備をしています。少し待ってから更新を確認してください。';
          return;
        }
        try {
          await current.update();
        } catch {
          throw new Error('更新を確認できませんでした。通信を確認してもう一度お試しください。');
        }

        const installing = current.installing;
        if (installing) {
          await waitFor(installing, 'statechange', () => !['parsed', 'installing'].includes(installing.state),
            '更新のダウンロードに時間がかかっています。少し待ってからもう一度お試しください。');
          if (installing.state === 'redundant') throw new Error('更新を保存できませんでした。もう一度お試しください。');
        }
        const waiting = current.waiting;
        if (waiting) {
          const previous = serviceWorkers.controller;
          await waitFor(serviceWorkers, 'controllerchange', () => serviceWorkers.controller && serviceWorkers.controller !== previous,
            '最新版への切り替えに時間がかかっています。もう一度お試しください。',
            () => waiting.postMessage('APPLY_UPDATE'));
        }
        if (serviceWorkers.controller && serviceWorkers.controller !== initialController) {
          location.reload();
          return;
        }
        status.textContent = `最新の v${version} を使用しています。`;
      } finally {
        button.disabled = false;
      }
    });
  });
}
