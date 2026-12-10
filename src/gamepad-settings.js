import { assignButton, commandButtons, gamepadCommands } from './gamepad-bindings.js';

const key = 'apkg-next:gamepad-bindings';

function loadBindings() {
  try { return JSON.parse(localStorage.getItem(key)) ?? {}; }
  catch { return {}; }
}

export function setupGamepadSettings(dialog) {
  const list = dialog.querySelector('ul');
  const status = dialog.querySelector('[role="status"]');
  let bindings = loadBindings();
  let pending;

  function draw(focus) {
    list.replaceChildren(...Object.entries(gamepadCommands).map(([command, { label }]) => {
      const item = document.createElement('li');
      const caption = document.createElement('span');
      caption.textContent = label;
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.command = command;
      button.textContent = commandButtons(command, bindings).map(index => index + 1).join(' / ');
      button.setAttribute('aria-label', `${label}のボタン ${button.textContent} を変更`);
      item.append(caption, button);
      return item;
    }));
    if (focus) list.querySelector(`[data-command="${focus}"]`)?.focus();
  }

  function save(next, message, focus) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      bindings = next;
      draw(focus);
      status.textContent = message;
    } catch {
      status.textContent = '設定を保存できませんでした。';
    }
  }

  list.addEventListener('click', event => {
    pending = event.target.closest('button')?.dataset.command;
    if (pending) status.textContent = `${gamepadCommands[pending].label}に使うボタンを、ゲームパッドで押してください。`;
  });
  dialog.querySelector('#gamepad-defaults').addEventListener('click', () => {
    pending = undefined;
    save({}, '初期設定に戻しました。');
  });
  dialog.querySelector('#close-gamepad').addEventListener('click', () => dialog.close());

  return {
    open() {
      pending = undefined;
      status.textContent = '';
      draw();
      dialog.showModal();
    },
    capture(button) {
      if (!dialog.open || !pending) return;
      const next = assignButton(bindings, pending, button);
      if (!next) {
        status.textContent = 'そのボタンは使用中です。別のボタンを押してください。';
        return;
      }
      const command = pending;
      pending = undefined;
      save(next, 'ボタンを保存しました。', command);
    },
    get bindings() { return bindings; },
  };
}
