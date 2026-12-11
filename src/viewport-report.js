import { version } from '../package.json';

export function setupViewportReport(dialog) {
  const panel = dialog.querySelector('#viewport-report');
  const copy = dialog.querySelector('#viewport-report-copy');
  const output = dialog.querySelector('#viewport-report-text');
  const status = dialog.querySelector('#viewport-report-status');
  const frame = document.querySelector('#card');
  const grades = document.querySelector('#grades');
  const records = [];
  const timestamp = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'Asia/Tokyo' });
  let scheduled;
  let lastMeasure;

  function sample(source) {
    cancelAnimationFrame(scheduled);
    scheduled = requestAnimationFrame(() => {
      const root = document.documentElement;
      const visual = window.visualViewport;
      const round = value => Number.isFinite(value) ? Math.round(value) : null;
      if (visual && visual.scale === 1) dialog.style.setProperty('--settings-viewport-height', `${visual.height}px`);
      else dialog.style.removeProperty('--settings-viewport-height');
      function bounds(element) {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [x, y, width, height].map(round);
      }
      const card = frame.closest('[hidden]') ? null : frame.contentDocument;
      const cardRoot = card?.documentElement;
      const measurement = {
        version: `v${version}`,
        view: document.body.dataset.view,
        display: matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'ホーム画面' : 'ブラウザ',
        screen: [screen.width, screen.height],
        availableScreen: [screen.availWidth, screen.availHeight],
        orientation: matchMedia('(orientation: landscape)').matches ? '横向き' : '縦向き',
        pixelRatio: devicePixelRatio,
        window: [innerWidth, innerHeight],
        outerWindow: [outerWidth, outerHeight],
        focused: document.hasFocus(),
        viewport: [root.clientWidth, root.clientHeight],
        visual: visual ? [round(visual.width), round(visual.height), round(visual.offsetLeft), round(visual.offsetTop), visual.scale] : null,
        body: [round(document.body.getBoundingClientRect().width), document.body.scrollWidth],
        card: cardRoot ? {
          face: card.body?.dataset.apkgFace,
          bounds: bounds(frame),
          viewport: [cardRoot.clientWidth, cardRoot.clientHeight],
          scrollWidth: cardRoot.scrollWidth,
        } : null,
        grades: grades.closest('[hidden]') ? null : bounds(grades),
        settings: dialog.open ? bounds(dialog) : null,
      };
      const key = JSON.stringify(measurement);
      if (lastMeasure === key) return;
      lastMeasure = key;
      records.push({ jst: timestamp.format(new Date()), source, ...measurement });
      if (records.length > 16) records.shift();
      if (panel.open) output.value = records.map(record => JSON.stringify(record)).join('\n');
    });
  }

  for (const event of ['resize', 'orientationchange', 'pageshow', 'focus', 'blur']) {
    window.addEventListener(event, () => sample(event));
  }
  window.visualViewport?.addEventListener('resize', () => sample('visual resize'));
  window.visualViewport?.addEventListener('scroll', () => sample('visual scroll'));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sample('visible');
  });
  dialog.querySelector('#viewport-report-button').addEventListener('click', () => {
    panel.hidden = false;
    panel.open = true;
    output.value = records.map(record => JSON.stringify(record)).join('\n');
    status.textContent = '';
    copy.scrollIntoView({ block: 'nearest' });
    sample('report');
  });
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(output.value);
      status.textContent = '画面サイズの記録をコピーしました。';
    } catch {
      output.focus();
      output.select();
      status.textContent = '記録を選択しました。コピーしてください。';
    }
  });
  sample('start');
  return source => {
    document.documentElement.dataset.surface = document.body.dataset.view;
    sample(source);
  };
}
