import { cardLabel, plainText } from './card-label.js';
import { grades } from './practice.js';
import { deckCardCounts, reviewPeriod } from './review-history.js';

const dates = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tokyo', timeZoneName: 'short',
});
const shortDate = new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric', timeZone: 'Asia/Tokyo' });
const DAY_MS = 86_400_000;
const percent = new Intl.NumberFormat('ja-JP', { style: 'percent', maximumFractionDigits: 1 });
const batch = 50;
const localNumber = value => value.toLocaleString('ja-JP');

export function setupHistoryDialog(dialog, loadEntries, clearEntries) {
  const status = dialog.querySelector('#history-status');
  const stats = dialog.querySelector('#history-stats');
  const list = dialog.querySelector('#history-list');
  const period = dialog.querySelector('#history-period');
  const daily = dialog.querySelector('#history-days');
  const hourly = dialog.querySelector('#history-hours');
  const ratings = dialog.querySelector('#history-ratings');
  const metric = (name, value) => { dialog.querySelector(`#history-${name}`).textContent = value; };
  const more = dialog.querySelector('#more-history');
  const clearActions = dialog.querySelector('#history-clear-actions');
  const prepareClear = dialog.querySelector('#prepare-clear-history');
  const confirmClear = dialog.querySelector('#confirm-clear-history');
  const clearTarget = dialog.querySelector('#clear-history-target');
  const clearStatus = dialog.querySelector('#clear-history-status');
  const cancelClear = dialog.querySelector('#cancel-clear-history');
  const clear = dialog.querySelector('#clear-history');
  const close = dialog.querySelector('#close-history');
  const labelCache = new Map();
  let history = [];
  let cardsById = new Map();
  let shown = 0;
  let generation = 0;
  let active;
  let clearing = false;

  function hideClearConfirmation() {
    confirmClear.hidden = true;
    prepareClear.setAttribute('aria-expanded', 'false');
  }

  function appendPage() {
    const entries = history.slice(shown, shown + batch).map(entry => {
      if (!labelCache.has(entry.cardId)) {
        const card = cardsById.get(entry.cardId);
        const label = card ? cardLabel(card, Object.values(card.fields).map(plainText)) : 'カード';
        labelCache.set(entry.cardId, label);
      }
      const row = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = labelCache.get(entry.cardId);
      const result = document.createElement('span');
      result.dataset.result = entry.grade;
      result.textContent = grades[entry.grade].label;
      const timestamp = document.createElement('time');
      const date = new Date(entry.answered);
      timestamp.dateTime = date.toISOString();
      timestamp.textContent = dates.format(date);
      row.append(title, result, timestamp);
      return row;
    });
    list.append(...entries);
    shown += entries.length;
    more.hidden = shown >= history.length;
  }

  function bars(chart, values, label, showCount = false) {
    const max = Math.max(1, ...values);
    chart.style.setProperty('--bar-count', values.length);
    chart.replaceChildren(...values.map((value, index) => {
      const item = document.createElement('li');
      const text = label(index);
      item.title = `${text} ${localNumber(value)}回`;
      const visual = document.createElement('span');
      visual.style.setProperty('--bar-level', `${value / max * 100}%`);
      visual.setAttribute('aria-hidden', 'true');
      if (showCount && value) visual.textContent = localNumber(value);
      const caption = document.createElement('small');
      caption.textContent = text;
      caption.setAttribute('aria-hidden', 'true');
      const accessible = document.createElement('span');
      accessible.className = 'history-bar-description';
      accessible.textContent = item.title;
      item.append(visual, caption, accessible);
      return item;
    }));
  }

  function showPeriod(days) {
    const summary = reviewPeriod(history, Date.now(), days);
    const { good, easy } = summary.ratings;
    metric('accuracy', summary.total ? percent.format((good + easy) / summary.total) : '—');
    metric('average-time', summary.averageMs === undefined ? '—' : `${(summary.averageMs / 1000).toLocaleString('ja-JP', { maximumFractionDigits: 1 })}秒`);
    const totalSeconds = Math.round((summary.totalMs ?? 0) / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor(totalSeconds / 60) % 60;
    const seconds = totalSeconds % 60;
    metric('total-time', summary.totalMs === undefined ? '—'
      : [hours ? `${localNumber(hours)}時間` : '', minutes ? `${minutes}分` : '', `${seconds}秒`].join(''));
    metric('recent', `${localNumber(summary.total)}回`);
    metric('days-label', `${days}日`);
    ratings.replaceChildren(...Object.entries(grades).map(([name, grade]) => {
      const block = document.createElement('div');
      block.dataset.result = name;
      const label = document.createElement('dt');
      label.textContent = grade.label;
      const value = document.createElement('dd');
      value.textContent = localNumber(summary.ratings[name]);
      block.append(label, value);
      return block;
    }));
    bars(daily, summary.daily, index => shortDate.format(summary.firstDayAt + index * DAY_MS));
    bars(hourly, summary.hourly, hour => `${hour}時`, true);
    daily.scrollLeft = daily.scrollWidth;
    for (const button of period.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(Number(button.value) === days));
    }
  }

  period.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) showPeriod(Number(button.value));
  });
  more.addEventListener('click', appendPage);
  close.addEventListener('click', () => { if (!clearing) dialog.close(); });
  dialog.addEventListener('cancel', event => { if (clearing) event.preventDefault(); });
  prepareClear.addEventListener('click', () => {
    clearStatus.textContent = '';
    clearTarget.textContent = `「${active.title}」の回答履歴${localNumber(history.length)}件を削除します。対象にはサブデッキを含みます。`;
    confirmClear.hidden = false;
    prepareClear.setAttribute('aria-expanded', 'true');
    cancelClear.focus();
  });
  cancelClear.addEventListener('click', () => {
    hideClearConfirmation();
    prepareClear.focus();
  });
  clear.addEventListener('click', async () => {
    if (clearing || !active || !history.length || confirmClear.hidden) return;
    clearing = true;
    clear.disabled = true;
    cancelClear.disabled = true;
    prepareClear.disabled = true;
    close.disabled = true;
    try {
      await clearEntries(active.id, active.revision, new Set(cardsById.keys()));
      history = [];
      shown = 0;
      list.replaceChildren();
      metric('total', '0回');
      status.textContent = 'このデッキで記録した採点はまだありません。';
      showPeriod(Number(period.querySelector('[aria-pressed="true"]').value));
      appendPage();
      hideClearConfirmation();
      prepareClear.hidden = true;
      clearStatus.textContent = '回答履歴を削除しました。';
    } catch (error) {
      clearStatus.textContent = error instanceof Error ? error.message : '回答履歴を削除できませんでした。';
    } finally {
      clearing = false;
      clear.disabled = false;
      cancelClear.disabled = false;
      prepareClear.disabled = false;
      close.disabled = false;
      if (prepareClear.hidden) close.focus();
    }
  });
  const open = async ({ id, revision, cards, collection, importedAt, progress, hiddenToday, title }) => {
    if (dialog.open) return;
    const request = ++generation;
    active = { id, revision, title };
    shown = 0;
    clearActions.hidden = true;
    prepareClear.hidden = false;
    hideClearConfirmation();
    clearStatus.textContent = '';
    labelCache.clear();
    cardsById = new Map(cards.map(card => [card.id, card]));
    list.replaceChildren();
    stats.hidden = true;
    more.hidden = true;
    metric('deck', title);
    status.textContent = '学習履歴を読み込んでいます。';
    dialog.showModal();

    try {
      const entries = await loadEntries(id);
      if (request !== generation || !dialog.open) return;
      history = entries.filter(entry => cardsById.has(entry.cardId))
        .sort((first, second) => second.reviewId - first.reviewId);
      const counts = deckCardCounts(cards, collection, progress, importedAt, Date.now(), hiddenToday);
      metric('card-count', localNumber(counts.total));
      for (const name of ['new', 'learning', 'suspended', 'due', 'young', 'mature']) metric(name, localNumber(counts[name]));
      clearActions.hidden = history.length === 0;
      metric('total', `${localNumber(history.length)}回`);
      status.textContent = history.length
        ? '正答率は「正解」と「簡単」の割合です。'
        : 'このデッキで記録した採点はまだありません。';
      stats.hidden = false;
      showPeriod(30);
      appendPage();
    } catch {
      if (request === generation && dialog.open) status.textContent = '学習履歴を読み込めませんでした。';
    }
  };
  return open;
}
