import { formatLearningSteps, formatInterval, gradeInterval, grades, parseInterval, parseLearningSteps, siblingQueues } from './practice.js';
import { answerTimerDefaults } from './answer-timer.js';
import { setupDailyLimitForm } from './daily-limit-form.js';

const quickGrades = ['again', 'good'];
const unitSuffix = { minute: 'm', hour: 'h', day: 'd' };

export function setupStudyOptionsForm(form, { selectPreset, saveDailyLimit }) {
  const choice = form.querySelector('#options-preset-choice');
  const name = form.querySelector('#options-name');
  const order = form.querySelector('#order');
  const reviewMix = form.querySelector('#new-review-mix');
  const interdayMix = form.querySelector('#interday-mix');
  const reviewOrder = form.querySelector('#review-order');
  const newGather = form.querySelector('#new-card-gather');
  const newSort = form.querySelector('#new-card-sort');
  const limitStatus = form.querySelector('#daily-limit-status');
  const limits = setupDailyLimitForm(form.querySelector('#daily-limit-rows'), saveDailyLimit, message => {
    limitStatus.textContent = message;
  });
  const applyParentLimits = form.querySelector('#apply-parent-limits');
  const newCardsIgnoreReviewLimit = form.querySelector('#new-ignore-review-limit');
  const siblingControls = Object.fromEntries(siblingQueues.map(queue => [queue, form.querySelector(`#bury-${queue}`)]));
  const fsrs = form.querySelector('#options-fsrs');
  const fsrsLoadBalance = form.querySelector('#options-fsrs-load-balance');
  const fsrsRetention = form.querySelector('#options-fsrs-retention');
  const timerControls = {
    showTimer: form.querySelector('#show-answer-timer'),
    stopTimerOnAnswer: form.querySelector('#stop-timer-on-answer'),
    maximumAnswerSeconds: form.querySelector('#maximum-answer-seconds'),
    secondsToShowQuestion: form.querySelector('#seconds-to-show-question'),
  };
  const intervalControls = new Map();
  const detailedIntervals = new Map([
    ['again', { input: form.querySelector('#learning-steps-copy'), unit: 'minute' }],
    ['good', { input: form.querySelector('#graduating-interval-copy'), unit: 'day' }],
  ]);
  const relearn = form.querySelector('#interval-relearn');
  const relearnUnit = form.querySelector('#unit-relearn');
  let current;
  let parent;
  let deckTitle;
  let selectedDay;
  let presetId;
  let limitSources;
  const presetChoice = () => presetId ? `preset:${presetId}` : 'current';

  function clearValidity(event) { event.currentTarget.setCustomValidity(''); }

  relearn.addEventListener('input', clearValidity);
  relearnUnit.addEventListener('change', () => relearn.setCustomValidity(''));
  for (const [grade, { label }] of Object.entries(grades)) {
    const row = document.createElement('div');
    row.className = 'interval-control';
    const caption = document.createElement('label');
    caption.htmlFor = `interval-${grade}`;
    caption.textContent = { hard: '難しいの間隔', easy: '簡単の間隔' }[grade] ?? label;
    const input = document.createElement('input');
    input.id = caption.htmlFor;
    input.setAttribute('aria-describedby', 'interval-format-help');
    input.addEventListener('input', event => {
      clearValidity(event);
      updateDetailedInterval(grade);
    });
    const units = document.createElement('select');
    units.id = `unit-${grade}`;
    units.setAttribute('aria-label', `${label}の単位`);
    units.add(new Option('分', 'minute'));
    units.add(new Option('時間', 'hour'));
    units.add(new Option('日', 'day'));
    units.addEventListener('change', () => {
      input.setCustomValidity('');
      updateDetailedInterval(grade);
    });
    intervalControls.set(grade, { input, units });
    row.append(caption, input, units);
    const rows = quickGrades.includes(grade) ? '#intervals-basic' : grade === 'easy' ? '#intervals-new' : '#intervals-extra';
    form.querySelector(rows).append(row);
  }

  function updateDetailedInterval(grade) {
    const detailed = detailedIntervals.get(grade);
    if (!detailed) return;
    const { input, units } = intervalControls.get(grade);
    const value = input.value.trim();
    detailed.input.value = /^\d+(?:\.\d+)?$/.test(value) && (grade === 'again' || units.value !== detailed.unit)
      ? value + unitSuffix[units.value] : value;
  }

  for (const [grade, detailed] of detailedIntervals) {
    detailed.input.addEventListener('input', () => {
      const control = intervalControls.get(grade);
      control.input.setCustomValidity('');
      control.input.value = detailed.input.value;
      control.units.value = detailed.unit;
    });
  }

  function fillInterval(grade, { amount, unit }) {
    const { input, units } = intervalControls.get(grade);
    input.setCustomValidity('');
    input.value = String(amount);
    units.value = unit;
    updateDetailedInterval(grade);
  }

  function fillGrades(settings, gradesToFill) {
    for (const grade of gradesToFill) fillInterval(grade, gradeInterval(settings, grade));
    if (settings.learningSteps) {
      const { input, units } = intervalControls.get('again');
      input.value = formatLearningSteps(settings.learningSteps);
      units.value = 'minute';
      updateDetailedInterval('again');
    }
  }

  function fillRelearn(interval, steps) {
    relearn.setCustomValidity('');
    relearn.value = steps ? formatLearningSteps(steps) : interval?.amount ?? '';
    relearnUnit.value = steps ? 'minute' : interval?.unit ?? 'minute';
  }

  function updateReviewOrderLabels() {
    const labels = fsrs.checked
      ? ['難易度が高い順（FSRS）', '難易度が低い順（FSRS）', '目標保持率に比べて思い出しにくい順', '目標保持率に比べて思い出しやすい順']
      : ['容易さが低い順（SM-2）', '容易さが高い順（SM-2）', '思い出しにくい順（SM-2）', '思い出しやすい順（SM-2）'];
    ['ease-low', 'ease-high', 'recall-low', 'recall-high'].forEach((value, index) => {
      reviewOrder.querySelector(`option[value="${value}"]`).textContent = labels[index];
    });
  }
  fsrs.addEventListener('change', () => {
    updateReviewOrderLabels();
    fsrsLoadBalance.disabled = !fsrs.checked;
  });

  function fill(settings) {
    fillGrades(settings, intervalControls.keys());
    limits.fill(settings.dailyLimits, limitSources, settings.dailyLimitsToday, selectedDay);
    applyParentLimits.checked = Boolean(settings.applyParentLimits);
    newCardsIgnoreReviewLimit.checked = settings.newCardsIgnoreReviewLimit !== false;
    fillRelearn(settings.relearnInterval, settings.relearningSteps);
    for (const [queue, input] of Object.entries(siblingControls)) input.checked = settings.burySiblings?.[queue] ?? false;
    order.value = settings.order ?? 'original';
    reviewMix.value = settings.reviewMix ?? 'deck';
    interdayMix.value = settings.interdayMix ?? 'deck';
    reviewOrder.value = settings.reviewOrder ?? 'deck';
    newGather.value = settings.newGather ?? 'simulator';
    newSort.value = settings.newSort ?? 'gather-order';
    name.value = settings.optionLabel ?? '';
    fsrs.checked = Boolean(settings.fsrsEnabled);
    fsrsLoadBalance.checked = Boolean(settings.fsrsLoadBalance);
    fsrsLoadBalance.disabled = !fsrs.checked;
    updateReviewOrderLabels();
    fsrsRetention.value = typeof settings.fsrsRetention === 'number'
      ? Number((settings.fsrsRetention * 100).toFixed(5)) : '';
    for (const [key, input] of Object.entries(timerControls)) {
      const value = settings[key] ?? answerTimerDefaults[key];
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value;
    }
  }

  function fillExamDefaults() {
    for (const grade of quickGrades) fillInterval(grade, grades[grade].interval);
    fillRelearn();
    limits.examDefaults();
  }

  function label(settings) {
    const delays = quickGrades.map(grade => formatInterval(gradeInterval(settings, grade)).replace(/後$/, '')).join('／');
    return settings.optionLabel || `${deckTitle} · ${delays}`;
  }

  choice.addEventListener('change', () => {
    const value = choice.value;
    if (value.startsWith('preset:') || (value === 'current' && presetId)) {
      choice.value = presetChoice();
      void selectPreset(value.startsWith('preset:') ? value.slice('preset:'.length) : undefined);
      return;
    }
    if (choice.value === 'exam') fillExamDefaults();
    else fill(choice.value === 'parent' ? parent : current);
  });
  form.querySelector('#options-exam-defaults').addEventListener('click', fillExamDefaults);

  return {
    show({ active, inherited, title, scoped, day, presets, selectedPreset, dailySources }) {
      current = active;
      parent = inherited;
      deckTitle = title;
      selectedDay = day;
      presetId = selectedPreset;
      limitSources = dailySources;
      limitStatus.textContent = '自動保存';
      const entries = [new Option(presetId ? '個別設定に戻す' : label(active), 'current')];
      for (const [id, preset] of Object.entries(presets ?? {})) entries.push(new Option(preset.optionLabel, `preset:${id}`));
      if (!presetId) {
        if (scoped) entries.push(new Option('上のデッキの設定', 'parent'));
        entries.push(new Option('不正解30分・正解5日・上限9999枚', 'exam'));
      }
      choice.replaceChildren(...entries);
      choice.value = presetChoice();
      fill(active);
      name.placeholder = title;
    },
    updateTitle(title) {
      deckTitle = title;
      name.placeholder = title;
      if (!presetId) choice.options[0].textContent = label(current);
    },
    updateDailyLimits(active, sources, temporary, day) {
      limitSources = sources;
      current = { ...current, dailyLimits: active.dailyLimits, dailyLimitsToday: temporary };
      limits.applySaved(active.dailyLimits, sources, temporary, day);
    },
    updateSaved(active, temporary, day) {
      current = { ...active, dailyLimitsToday: temporary };
      selectedDay = day;
      if (!presetId) choice.options[0].textContent = label(active);
      choice.value = presetChoice();
      fillGrades(active, quickGrades);
      fillRelearn(active.relearnInterval, active.relearningSteps);
    },
    read(previous, action, day) {
      const basicOnly = action === 'intervals' || action === 'exam';
      const intervals = {};
      let learningSteps = previous.learningSteps ? null : previous.learningSteps;
      for (const [grade, { input, units }] of intervalControls) {
        if (basicOnly && !quickGrades.includes(grade)) {
          intervals[grade] = gradeInterval(previous, grade);
          continue;
        }
        const entries = grade === 'again' ? parseLearningSteps(input.value, units.value) : undefined;
        const interval = grade === 'again' ? entries?.interval : parseInterval(input.value, units.value);
        if (!interval) {
          input.setCustomValidity('1分以上の間隔を入力してください。例は30m、4.5h、5dです。');
          input.reportValidity();
          return undefined;
        }
        intervals[grade] = interval;
        if (entries?.steps) learningSteps = entries.steps;
      }
      const daily = action === 'intervals' ? { dailyLimitsToday: previous.dailyLimitsToday } : limits.read(day, action === 'exam');
      if (!daily) return undefined;
      let relearnInterval = action === 'intervals' ? previous.relearnInterval : null;
      let relearningSteps = action === 'intervals' ? previous.relearningSteps : previous.relearningSteps ? null : undefined;
      if (!basicOnly && relearn.value.trim() !== '') {
        const entries = parseLearningSteps(relearn.value, relearnUnit.value);
        if (!entries) {
          relearn.setCustomValidity('30mや3m 30mのように入力してください。共通の不正解の間隔を使う場合は空欄にします。');
          relearn.reportValidity();
          return undefined;
        }
        relearnInterval = entries.interval;
        if (entries.steps) relearningSteps = entries.steps;
      }
      const burySiblings = basicOnly ? previous.burySiblings
        : Object.fromEntries(Object.entries(siblingControls).map(([queue, input]) => [queue, input.checked]));
      const timing = {};
      for (const [key, input] of Object.entries(timerControls)) {
        if (basicOnly) timing[key] = previous[key];
        else if (input.type === 'checkbox') timing[key] = input.checked;
        else {
          if (!input.reportValidity()) return undefined;
          timing[key] = input.valueAsNumber;
        }
      }
      if (!basicOnly && !fsrsRetention.reportValidity()) return undefined;
      return {
        fsrsEnabled: action === 'exam' ? (previous.fsrsEnabled === undefined ? undefined : false) : basicOnly ? previous.fsrsEnabled : fsrs.checked || (previous.fsrsEnabled === undefined ? undefined : false),
        fsrsRetention: basicOnly ? previous.fsrsRetention : fsrsRetention.value === '' ? undefined : fsrsRetention.valueAsNumber / 100,
        fsrsLoadBalance: basicOnly ? previous.fsrsLoadBalance
          : fsrsLoadBalance.checked || (previous.fsrsLoadBalance === undefined ? undefined : false),
        intervals, ...daily, ...timing, learningSteps, relearnInterval, relearningSteps, burySiblings,
        applyParentLimits: basicOnly ? previous.applyParentLimits : applyParentLimits.checked || undefined,
        newCardsIgnoreReviewLimit: basicOnly ? previous.newCardsIgnoreReviewLimit
          : newCardsIgnoreReviewLimit.checked ? undefined : false,
        order: basicOnly ? previous.order ?? 'original' : order.value,
        reviewMix: basicOnly ? previous.reviewMix ?? 'deck' : reviewMix.value,
        interdayMix: basicOnly ? previous.interdayMix : interdayMix.value === 'deck' ? undefined : interdayMix.value,
        reviewOrder: basicOnly ? previous.reviewOrder : reviewOrder.value === 'deck' ? undefined : reviewOrder.value,
        newGather: basicOnly ? previous.newGather : newGather.value === 'simulator' ? undefined : newGather.value,
        newSort: basicOnly ? previous.newSort : newSort.value === 'gather-order' ? undefined : newSort.value,
        orderSeed: previous.orderSeed, optionLabel: basicOnly ? previous.optionLabel : name.value.trim(),
      };
    },
  };
}
