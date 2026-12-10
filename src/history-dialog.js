import { cardLabel, plainText } from './card-label.js';
import { grades } from './practice.js';
import { reviewSummary } from './review-history.js';

const dates = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tokyo', timeZoneName: 'short',
});
const percent = new Intl.NumberFormat('ja-JP', { style: 'percent', maximumFractionDigits: 1 });
const batch = 50;
const localNumber = value => value.toLocaleString('ja-JP');

export function setupHistoryDialog(dialog, loadEntries) {
  const status = dialog.querySelector('#history-status');
  const stats = dialog.querySelector('#history-stats');
  const list = dialog.querySelector('#history-list');
  const more = dialog.querySelector('#more-history');
  const labelCache = new Map();
  let history = [];
  let cardsById = new Map();
  let shown = 0;
  let generation = 0;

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

  more.addEventListener('click', appendPage);
  dialog.querySelector('#close-history').addEventListener('click', () => dialog.close());
  const open = async (id, cards) => {
    if (dialog.open) return;
    const request = ++generation;
    shown = 0;
    labelCache.clear();
    cardsById = new Map(cards.map(card => [card.id, card]));
    list.replaceChildren();
    stats.hidden = true;
    more.hidden = true;
    status.textContent = '学習履歴を読み込んでいます。';
    dialog.showModal();

    try {
      const entries = await loadEntries(id);
      if (request !== generation || !dialog.open) return;
      history = entries.filter(entry => cardsById.has(entry.cardId))
        .sort((first, second) => second.reviewId - first.reviewId);
      const summary = reviewSummary(history, Date.now());
      dialog.querySelector('#history-accuracy').textContent = summary.total
        ? percent.format(summary.correct / summary.total) : '—';
      dialog.querySelector('#history-total').textContent = `${localNumber(summary.total)}回`;
      dialog.querySelector('#history-recent').textContent = `${localNumber(summary.recent)}回`;
      status.textContent = summary.total
        ? '正答率は「正解」と「簡単」の割合です。'
        : 'この版で記録した採点はまだありません。';
      stats.hidden = false;
      appendPage();
    } catch {
      if (request === generation && dialog.open) status.textContent = '学習履歴を読み込めませんでした。';
    }
  };
  return open;
}
