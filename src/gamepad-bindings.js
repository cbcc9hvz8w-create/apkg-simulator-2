export const gamepadCommands = {
  reveal: { label: '答えを表示', buttons: [0, 1], face: 'question' },
  again: { label: '不正解', buttons: [0], face: 'answer' },
  hard: { label: '難しい', buttons: [2], face: 'answer' },
  good: { label: '正解', buttons: [1], face: 'answer' },
  easy: { label: '簡単', buttons: [3], face: 'answer' },
  undo: { label: '1つ戻す', buttons: [4] },
  sprint: { label: 'Sprintを一時停止・再開', buttons: [9] },
  hideToday: { label: '今日だけ非表示・表示', buttons: [8] },
};

export function commandButtons(command, bindings, standard = true) {
  if (Object.hasOwn(bindings, command)) return [bindings[command]];
  return standard ? gamepadCommands[command].buttons : [];
}

export function commandForButton(button, face, bindings, standard) {
  return Object.keys(gamepadCommands).find(command => {
    const required = gamepadCommands[command].face;
    return (!required || required === face) && commandButtons(command, bindings, standard).includes(button);
  });
}

export function assignButton(bindings, command, button) {
  if (!Object.hasOwn(gamepadCommands, command) || !Number.isSafeInteger(button) || button < 0 || [12, 13].includes(button)) {
    return undefined;
  }
  const old = gamepadCommands[command];
  for (const other of Object.keys(gamepadCommands)) {
    if (other === command) continue;
    const match = gamepadCommands[other];
    if (old.face && match.face && old.face !== match.face) continue;
    if (commandButtons(other, bindings).includes(button)) return undefined;
  }
  return { ...bindings, [command]: button };
}
