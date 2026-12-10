import { compatibleDeckSettings } from './anki-deck-settings.js';
import { formatLearningSteps } from './practice.js';

export function setupOriginalDeckSettings(dialog) {
  const details = dialog.querySelector('#anki-preset');
  const name = details.querySelector('#anki-preset-name');
  const rows = details.querySelector('dl');
  const apply = details.querySelector('button');
  const status = dialog.querySelector('#options-status');
  let compatible;

  apply.addEventListener('click', () => {
    for (const [grade, { amount, unit }] of Object.entries(compatible.intervals)) {
      const input = dialog.querySelector(`#interval-${grade}`);
      input.value = amount;
      input.setCustomValidity('');
      dialog.querySelector(`#unit-${grade}`).value = unit;
    }
    if (compatible.learningSteps) {
      dialog.querySelector('#interval-again').value = formatLearningSteps(compatible.learningSteps);
      dialog.querySelector('#unit-again').value = 'minute';
    }
    for (const grade of ['again', 'good']) dialog.querySelector(`#interval-${grade}`).dispatchEvent(new Event('input'));
    if (compatible.relearnInterval) {
      const input = dialog.querySelector('#interval-relearn');
      input.value = compatible.relearningSteps ? formatLearningSteps(compatible.relearningSteps) : compatible.relearnInterval.amount;
      input.setCustomValidity('');
      dialog.querySelector('#unit-relearn').value = compatible.relearningSteps ? 'minute' : compatible.relearnInterval.unit;
    }
    for (const [bucket, limit] of Object.entries(compatible.dailyLimits)) {
      const input = dialog.querySelector(`#limit-${bucket}`);
      input.value = limit;
      input.setCustomValidity('');
      dialog.querySelector(`#limit-${bucket}-tab-deck`).click();
    }
    if (compatible.reviewMix) dialog.querySelector('#new-review-mix').value = compatible.reviewMix;
    if (compatible.interdayMix) dialog.querySelector('#interday-mix').value = compatible.interdayMix;
    if (compatible.reviewOrder) dialog.querySelector('#review-order').value = compatible.reviewOrder;
    for (const [queue, bury] of Object.entries(compatible.burySiblings ?? {})) {
      dialog.querySelector(`#bury-${queue}`).checked = bury;
    }
    status.textContent = '入力欄に反映しました。「設定を保存」で適用できます。';
  });

  return preset => {
    details.open = false;
    details.hidden = !preset;
    if (!preset) return;
    compatible = compatibleDeckSettings(preset);
    apply.hidden = !compatible.reviewMix && !compatible.interdayMix && !compatible.reviewOrder && !compatible.burySiblings &&
      !compatible.relearnInterval && !Object.keys(compatible.intervals).length && !Object.keys(compatible.dailyLimits).length;
    name.textContent = preset.name;
    const minutes = values => values.map(amount => `${Number(amount.toFixed(3))}分`).join('、') || 'なし';
    const count = value => Number.isFinite(value) ? `${value.toLocaleString('ja-JP')}枚` : '―';
    const days = value => Number.isFinite(value) ? `${value}日` : '―';
    rows.replaceChildren(...[
      ['習得ステップ', minutes(preset.learn)], ['再習得ステップ', minutes(preset.relearn)],
      ['卒業間隔', days(preset.good)], ['簡単の間隔', days(preset.easy)],
      ['新規カード/日', count(preset.newLimit)], ['復習カード/日', count(preset.reviewLimit)],
    ].flatMap(([label, value]) => {
      const title = document.createElement('dt');
      title.textContent = label;
      const text = document.createElement('dd');
      text.textContent = value;
      return [title, text];
    }));
  };
}
