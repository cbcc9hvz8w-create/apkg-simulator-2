import { compatibleDeckSettings } from './anki-deck-settings.js';
import { formatLearningSteps } from './practice.js';

export function setupOriginalDeckSettings(dialog) {
  const details = dialog.querySelector('#anki-preset');
  const name = details.querySelector('#anki-preset-name');
  const rows = details.querySelector('dl');
  const apply = details.querySelector('button');
  const status = dialog.querySelector('#options-status');
  const timerControls = {
    showTimer: dialog.querySelector('#show-answer-timer'),
    stopTimerOnAnswer: dialog.querySelector('#stop-timer-on-answer'),
    maximumAnswerSeconds: dialog.querySelector('#maximum-answer-seconds'),
    secondsToShowQuestion: dialog.querySelector('#seconds-to-show-question'),
  };
  const timerNote = details.querySelector('#anki-timer-note');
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
    if (compatible.newGather) dialog.querySelector('#new-card-gather').value = compatible.newGather;
    if (compatible.newSort) dialog.querySelector('#new-card-sort').value = compatible.newSort;
    if (compatible.reviewMix) dialog.querySelector('#new-review-mix').value = compatible.reviewMix;
    if (compatible.interdayMix) dialog.querySelector('#interday-mix').value = compatible.interdayMix;
    if (compatible.reviewOrder) dialog.querySelector('#review-order').value = compatible.reviewOrder;
    for (const [queue, bury] of Object.entries(compatible.burySiblings ?? {})) {
      dialog.querySelector(`#bury-${queue}`).checked = bury;
    }
    for (const [key, value] of Object.entries(compatible.answerTimer)) {
      const input = timerControls[key];
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value;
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
    const timer = preset.answerTimer;
    const notes = [];
    if (preset.fsrs) notes.push('APKGにはFSRSの有効・無効が含まれていません。使う場合は、デッキオプションの「FSRSで間隔を計算」をオンにしてください。');
    if (timer?.maximumAnswerSeconds === 0) notes.push('上限0秒は意味が異なるため、最長回答秒数は現在の値を使います。');
    if (timer?.secondsToShowQuestion > 0 && timer.questionAction !== 0) {
      notes.push('問題面のリマインダー設定では、解答の自動表示を無効にします。');
    } else if (timer?.secondsToShowQuestion > 0 && timer.secondsToShowQuestion <= 3600 && !Number.isInteger(timer.secondsToShowQuestion)) {
      notes.push('解答の自動表示は、早く表示されないように秒単位で切り上げます。');
    }
    timerNote.textContent = notes.join(' ');
    timerNote.hidden = notes.length === 0;
    const minutes = values => values.map(amount => `${Number(amount.toFixed(3))}分`).join('、') || 'なし';
    const count = value => Number.isFinite(value) ? `${value.toLocaleString('ja-JP')}枚` : '―';
    const days = value => Number.isFinite(value) ? `${value}日` : '―';
    const seconds = value => Number.isFinite(value) ? `${Number(value.toFixed(3))}秒` : '―';
    const percent = value => `${Number((value * 100).toFixed(2))}％`;
    const { fsrs, easyDays } = preset;
    const weekdayNames = ['月', '火', '水', '木', '金', '土', '日'];
    const lightDays = easyDays?.flatMap((level, index) =>
      level === 1 ? [] : [`${weekdayNames[index]}曜 ${level === 0 ? '最小限' : '少なめ'}`]);
    const toggle = value => typeof value === 'boolean' ? (value ? 'オン' : 'オフ') : '―';
    rows.replaceChildren(...[
      ['習得ステップ', minutes(preset.learn)], ['再習得ステップ', minutes(preset.relearn)],
      ['卒業間隔', days(preset.good)], ['簡単の間隔', days(preset.easy)],
      ['新規カード/日', count(preset.newLimit)], ['復習カード/日', count(preset.reviewLimit)],
      ...(fsrs ? [
        ['FSRSプリセットの目標保持率', percent(fsrs.desiredRetention)],
        ...(fsrs.deckRetention === undefined ? [] : [['このデッキの目標保持率', percent(fsrs.deckRetention)]]),
        ['過去の保持率', percent(fsrs.historicalRetention)],
        ['最長復習間隔', days(fsrs.maximumInterval)],
        ...(fsrs.version ? [['FSRSのパラメータ', `FSRS-${fsrs.version}（${fsrs.weights.length}個）`]] : []),
      ] : []),
      ...(lightDays?.length ? [['曜日ごとの復習量', lightDays.join('、')]] : []),
      ...(timer ? [
        ['回答時間を表示', toggle(timer.showTimer)],
        ['解答表示時にタイマーを停止', toggle(timer.stopTimerOnAnswer)],
        ['最長回答秒数', seconds(timer.maximumAnswerSeconds)],
        ['問題面の自動進行', timer.questionAction === 1 && timer.secondsToShowQuestion > 0
          ? `${seconds(timer.secondsToShowQuestion)}後にリマインダー` : seconds(timer.secondsToShowQuestion)],
      ] : []),
    ].flatMap(([label, value]) => {
      const title = document.createElement('dt');
      title.textContent = label;
      const text = document.createElement('dd');
      text.textContent = value;
      return [title, text];
    }));
  };
}
