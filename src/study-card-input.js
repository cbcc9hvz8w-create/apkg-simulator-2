const cardControls = 'a[href], button, input, select, textarea, details, summary, audio, video, [contenteditable]';
const dragThreshold = 10;
const tapDuration = 900;

export function setupStudyCardInput(layer, frame, { reveal, openImage, enabled }) {
  let pointer;
  let pointerEnded = -Infinity;

  function scroll(distance) {
    const view = frame.contentWindow;
    if (!view) return 0;
    const before = view.scrollY;
    view.scrollBy({ top: distance, behavior: 'instant' });
    return view.scrollY - before;
  }

  function activate(x, y) {
    const { left, top } = frame.getBoundingClientRect();
    const target = frame.contentDocument?.elementFromPoint(x - left - frame.clientLeft, y - top - frame.clientTop);
    const image = target?.closest('img[src]');
    if (image) openImage(image);
    else if (!target?.closest(cardControls)) reveal();
  }

  layer.addEventListener('pointerdown', event => {
    pointer = undefined;
    if (!enabled() || !event.isPrimary || event.button !== 0) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, lastY: event.clientY, time: event.timeStamp };
    layer.setPointerCapture(event.pointerId);
  });
  layer.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer?.id) return;
    if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > dragThreshold) pointer.dragged = true;
    if (pointer.dragged) {
      const distance = pointer.lastY - event.clientY;
      const leftover = distance - scroll(distance);
      if (leftover) window.scrollBy({ top: leftover, behavior: 'instant' });
      pointer.lastY = event.clientY;
    }
  });
  layer.addEventListener('pointerup', event => {
    if (event.pointerId !== pointer?.id) return;
    const tap = !pointer.dragged && event.timeStamp - pointer.time < tapDuration &&
      Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) <= dragThreshold;
    pointer = undefined;
    pointerEnded = performance.now();
    if (tap && enabled()) activate(event.clientX, event.clientY);
  });
  layer.addEventListener('pointercancel', () => { pointer = undefined; });
  layer.addEventListener('lostpointercapture', () => { pointer = undefined; });
  layer.addEventListener('wheel', event => {
    if (!enabled()) return;
    const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? frame.clientHeight : 1;
    if (scroll(event.deltaY * multiplier)) event.preventDefault();
  }, { passive: false });
  layer.addEventListener('click', event => {
    if (!event.detail && performance.now() - pointerEnded > 500 && enabled()) reveal();
  });

  return answer => {
    const doc = frame.contentDocument;
    layer.hidden = !doc?.body?.dataset.apkgFace || Boolean(doc.querySelector(cardControls)) ||
      (answer && !doc.querySelector('img[src]'));
    layer.tabIndex = answer ? -1 : 0;
    layer.setAttribute('aria-hidden', String(answer));
  };
}
