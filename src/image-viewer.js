export function setupImageViewer(dialog) {
  const image = dialog.querySelector('#viewer-image');
  const canvas = dialog.querySelector('#viewer-canvas');
  const close = dialog.querySelector('#close-image');
  let press;

  function dismiss() {
    if (dialog.open) dialog.close();
  }

  close.addEventListener('click', dismiss);
  dialog.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    press = { x: event.clientX, y: event.clientY, onImage: event.target === image };
  });
  dialog.addEventListener('pointercancel', () => { press = undefined; });
  dialog.addEventListener('click', event => {
    const start = press;
    press = undefined;
    if (!start || Math.hypot(start.x - event.clientX, start.y - event.clientY) >= 10) return;
    if (start.onImage && event.target === image) dialog.classList.toggle('zoomed');
    if (!start.onImage && event.target !== image && !close.contains(event.target)) dismiss();
  });
  dialog.addEventListener('close', () => {
    press = undefined;
    dialog.classList.remove('zoomed');
    canvas.scrollTop = 0;
    canvas.scrollLeft = 0;
    image.removeAttribute('src');
  });

  return source => {
    const url = source.currentSrc || source.src;
    if (dialog.open || !url) return;
    image.src = url;
    image.alt = source.alt;
    dialog.showModal();
  };
}
