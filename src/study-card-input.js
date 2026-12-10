const cardControls = 'button, input, select, textarea, details, summary, audio, video, [contenteditable]';
const dragThreshold = 10;
const tapDuration = 900;

export function setupStudyCardInput(layer, frame, { reveal, openImage, openLink, enabled }) {
  let pointer;
  let pointerEnded = -Infinity;

  function scroll(distance) {
    const view = frame.contentWindow;
    if (!view) return 0;
    const before = view.scrollY;
    view.scrollBy({ top: distance, behavior: 'instant' });
    return view.scrollY - before;
  }

  function targetAt(x, y) {
    const { left, top } = frame.getBoundingClientRect();
    return frame.contentDocument?.elementFromPoint(x - left - frame.clientLeft, y - top - frame.clientTop);
  }

  function activate(x, y) {
    const target = targetAt(x, y);
    const image = target?.closest('img[src]');
    const link = target?.closest('a[href]');
    if (image) openImage(image);
    else if (link) openLink(link);
    else if (!target?.closest(`${cardControls}, .qb-table-scroll`)) reveal();
  }

  layer.addEventListener('pointerdown', event => {
    pointer = undefined;
    if (!enabled() || !event.isPrimary || event.button !== 0) return;
    const table = targetAt(event.clientX, event.clientY)?.closest('.qb-table-scroll');
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX,
      lastY: event.clientY, time: event.timeStamp, table };
    layer.setPointerCapture(event.pointerId);
  });
  layer.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer?.id) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (!pointer.dragged && Math.hypot(dx, dy) > dragThreshold) {
      pointer.dragged = true;
      pointer.horizontal = pointer.table && Math.abs(dx) > Math.abs(dy);
    }
    if (pointer.dragged && pointer.horizontal) {
      pointer.table.scrollBy({ left: pointer.lastX - event.clientX, behavior: 'instant' });
    } else if (pointer.dragged) {
      const distance = pointer.lastY - event.clientY;
      const leftover = distance - scroll(distance);
      if (leftover) window.scrollBy({ top: leftover, behavior: 'instant' });
    }
    pointer.lastX = event.clientX;
    pointer.lastY = event.clientY;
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
    const table = targetAt(event.clientX, event.clientY)?.closest('.qb-table-scroll');
    if (table && Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      table.scrollBy({ left: event.deltaX * multiplier, behavior: 'instant' });
      event.preventDefault();
    } else if (scroll(event.deltaY * multiplier)) event.preventDefault();
  }, { passive: false });
  layer.addEventListener('click', event => {
    if (!event.detail && performance.now() - pointerEnded > 500 && enabled()) reveal();
  });

  return answer => {
    const doc = frame.contentDocument;
    layer.hidden = !doc?.body?.dataset.apkgFace || Boolean(doc.querySelector(cardControls)) ||
      (answer && !doc.querySelector('a[href], img[src], .qb-table-scroll'));
    layer.tabIndex = answer ? -1 : 0;
    layer.setAttribute('aria-hidden', String(answer));
  };
}
