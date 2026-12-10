import { dailyBuckets, defaultDailyLimit, parseDailyLimit } from './practice.js';

const tabs = [['preset', 'プリセット'], ['deck', 'このデッキ'], ['today', '今日だけ']];
const text = {
  new: { title: '新規カード/日', label: '新規カードの上限' },
  review: { title: '復習カード/日', label: '復習カードの上限' },
};

export function setupDailyLimitForm(container) {
  const rows = new Map();
  const edited = new WeakSet();
  for (const bucket of dailyBuckets) {
    const { title, label } = text[bucket];
    const row = document.createElement('div');
    row.className = 'daily-limit-row';
    row.innerHTML = `
      <div class="daily-limit-caption">${title}<small>0は無制限</small></div>
      <div class="daily-limit-editor">
        <div role="tablist" aria-label="${label}の適用範囲">${tabs.map(([key, tab]) =>
          `<button type="button" id="limit-${bucket}-tab-${key}" role="tab" aria-controls="limit-${bucket}-panel-${key}">${tab}</button>`
        ).join('')}</div>
        ${tabs.map(([key]) => {
          const suffix = key === 'deck' ? '' : '-' + key;
          const caption = key === 'preset' ? `プリセットの${label}` : key === 'today' ? `今日だけの${label}` : label;
          return `<div id="limit-${bucket}-panel-${key}" class="daily-limit-value" role="tabpanel" aria-labelledby="limit-${bucket}-tab-${key}" hidden>
            <label><input id="limit-${bucket}${suffix}" inputmode="numeric" aria-label="${caption}"><span>枚</span></label>
          </div>`;
        }).join('')}
        <button type="button" class="daily-limit-reset" aria-label="${label}を元に戻す">↶</button>
      </div>`;
    container.append(row);
    const controls = new Map(tabs.map(([key]) => {
      const panel = row.querySelector(`#limit-${bucket}-panel-${key}`);
      return [key, { panel, tab: row.querySelector(`#limit-${bucket}-tab-${key}`), input: panel.querySelector('input') }];
    }));
    let active;
    function show(key) {
      active = key;
      for (const [id, { panel, tab }] of controls) {
        const selected = id === key;
        panel.hidden = !selected;
        tab.tabIndex = selected ? 0 : -1;
        tab.setAttribute('aria-selected', String(selected));
      }
    }
    for (const [key, { tab, input }] of controls) {
      tab.addEventListener('click', () => show(key));
      tab.addEventListener('keydown', event => {
        const index = tabs.findIndex(([id]) => id === key);
        const destination = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
          ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
        if (destination === undefined) return;
        event.preventDefault();
        const next = tabs[destination][0];
        show(next);
        controls.get(next).tab.focus();
      });
      input.addEventListener('input', () => {
        edited.add(input);
        input.setCustomValidity('');
      });
    }
    row.querySelector('.daily-limit-reset').addEventListener('click', () => {
      const { input } = controls.get(active);
      edited.add(input);
      input.setCustomValidity('');
      input.value = active === 'preset' ? String(defaultDailyLimit) : '';
    });
    rows.set(bucket, { controls, show });
  }

  function fillInput(input, value, placeholder = '') {
    edited.delete(input);
    input.value = value;
    input.defaultValue = value;
    input.placeholder = placeholder;
    input.setCustomValidity('');
  }

  return {
    fill(effective, sources, temporary, day) {
      for (const [bucket, { controls, show }] of rows) {
        const preset = sources.preset?.[bucket] ?? defaultDailyLimit;
        const local = sources.deck?.[bucket];
        const fallback = effective?.[bucket] ?? defaultDailyLimit;
        const today = temporary?.day === day ? temporary.limits[bucket] : undefined;
        fillInput(controls.get('preset').input, String(preset));
        fillInput(controls.get('deck').input, String(local ?? fallback), String(preset));
        fillInput(controls.get('today').input, today === undefined ? '' : String(today), String(fallback));
        show(today !== undefined ? 'today' : local !== undefined ? 'deck' : 'preset');
      }
    },
    examDefaults() {
      for (const { controls, show } of rows.values()) {
        controls.get('deck').input.value = String(defaultDailyLimit);
        controls.get('today').input.value = '';
        for (const { input } of controls.values()) input.setCustomValidity('');
        show('deck');
      }
    },
    read(day, exam) {
      if (exam) return {
        dailyChanges: { preset: {}, deck: { new: defaultDailyLimit, review: defaultDailyLimit } },
        dailyLimitsToday: undefined,
      };
      const dailyChanges = { preset: {}, deck: {} };
      const temporary = {};
      for (const [bucket, { controls, show }] of rows) {
        for (const [key, { input }] of controls) {
          const raw = input.value.trim();
          const limit = !raw && key !== 'preset' ? null : parseDailyLimit(raw);
          if (limit === undefined) {
            show(key);
            input.setCustomValidity(`0〜${defaultDailyLimit}の整数を入力してください。`);
            input.reportValidity();
            return undefined;
          }
          if (key === 'today') {
            if (limit !== null) temporary[bucket] = limit;
          } else if (edited.has(input) || input.value !== input.defaultValue) dailyChanges[key][bucket] = limit;
        }
      }
      return {
        dailyChanges,
        dailyLimitsToday: Object.keys(temporary).length ? { day, limits: temporary } : undefined,
      };
    },
  };
}
