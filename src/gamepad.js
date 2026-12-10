/** Read standard controllers. A held button never answers a newly shown card. */
export function listenForGamepad({ onPress, onScroll }) {
  if (!navigator.getGamepads) return;
  let buttonsByPad = new Map();
  let previousTime;
  const scrolls = new Map();

  function poll(now) {
    const currentPads = new Map();
    const elapsed = Math.min(now - (previousTime ?? now), 32);
    previousTime = now;
    if (document.hidden) {
      buttonsByPad = currentPads;
      scrolls.clear();
      requestAnimationFrame(poll);
      return;
    }

    let handledPress = false;
    for (const pad of Array.from(navigator.getGamepads()).filter(Boolean)) {
      const standard = pad.mapping === 'standard';
      const buttons = Array.from(pad.buttons, button => button.pressed || button.value >= 0.6);
      const previous = buttonsByPad.get(pad.index);
      currentPads.set(pad.index, buttons);
      if (!previous) continue;

      const button = buttons.findIndex((down, index) => down && !previous[index] && ![12, 13].includes(index));
      if (!handledPress && button >= 0) {
        onPress(button, standard);
        handledPress = true;
      }
      if (!standard) continue;

      const tilt = pad.axes[1] ?? 0;
      const digital = Number(Boolean(buttons[13])) - Number(Boolean(buttons[12]));
      const prior = scrolls.get(pad.index);
      const minimumTilt = prior?.direction === Math.sign(tilt) ? 0.38 : 0.55;
      const direction = digital || (Math.abs(tilt) >= minimumTilt ? Math.sign(tilt) : 0);
      if (!direction) {
        scrolls.delete(pad.index);
        continue;
      }
      const speed = digital ? 540 : 210 + Math.min(1, Math.max(0, (Math.abs(tilt) - 0.38) / 0.62)) * 330;
      const distance = speed * elapsed / 1000 + (prior?.direction === direction ? prior.fraction : 0);
      const pixels = Math.floor(distance);
      scrolls.set(pad.index, { direction, fraction: distance - pixels });
      if (pixels) onScroll(direction * pixels);
    }
    for (const index of scrolls.keys()) if (!currentPads.has(index)) scrolls.delete(index);
    buttonsByPad = currentPads;
    requestAnimationFrame(poll);
  }

  requestAnimationFrame(poll);
}
