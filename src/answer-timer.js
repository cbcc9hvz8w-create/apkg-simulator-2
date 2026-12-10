export const answerTimerDefaults = {
  showTimer: false,
  stopTimerOnAnswer: false,
  maximumAnswerSeconds: 60,
  secondsToShowQuestion: 0,
};

export function setupAnswerTimer(output, { available, reveal }) {
  let options;
  let answer = false;
  let ready = false;
  let accumulated = 0;
  let resumedAt;
  let questionTime;
  let timer;

  function duration(now) {
    return accumulated + (resumedAt === undefined ? 0 : now - resumedAt);
  }

  function refresh() {
    clearTimeout(timer);
    const now = performance.now();
    const visible = Boolean(ready && options && available());
    if (visible) resumedAt ??= now;
    else if (resumedAt !== undefined) {
      accumulated = duration(now);
      resumedAt = undefined;
    }
    output.hidden = !(options?.showTimer && ready);
    if (!options || !ready) return;
    const value = answer && options.stopTimerOnAnswer ? questionTime : duration(now);
    const seconds = Math.floor(value / 1000);
    if (options.showTimer) output.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (!visible) return;
    const deadline = answer ? 0 : options.secondsToShowQuestion * 1000;
    if (deadline && value >= deadline && reveal()) return;
    if (deadline || (options.showTimer && !(answer && options.stopTimerOnAnswer))) {
      timer = setTimeout(refresh, Math.max(25, Math.min(1000 - value % 1000, deadline ? deadline - value : 1000)));
    }
  }

  return {
    prepare(settings, nextAnswer, reset) {
      const now = performance.now();
      if (nextAnswer && !answer) questionTime = duration(now);
      accumulated = reset ? 0 : duration(now);
      if (reset) questionTime = nextAnswer ? 0 : undefined;
      resumedAt = undefined;
      options = settings && { ...answerTimerDefaults, ...settings };
      answer = nextAnswer;
      ready = false;
      refresh();
    },
    shown() {
      ready = true;
      refresh();
    },
    refresh,
    measuredMilliseconds() {
      const elapsed = answer && options.stopTimerOnAnswer ? questionTime : duration(performance.now());
      return Math.round(Math.min(elapsed, options.maximumAnswerSeconds ? options.maximumAnswerSeconds * 1000 : Infinity));
    },
  };
}
