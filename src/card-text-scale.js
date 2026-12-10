const settingKey = 'apkg-next:card-text-scale';

export function setupCardTextScale(frame, controls) {
  const smaller = controls.querySelector('#text-smaller');
  const larger = controls.querySelector('#text-larger');
  const value = controls.querySelector('output');
  let level = 10;
  try {
    const saved = Number(localStorage.getItem(settingKey));
    if (Number.isInteger(saved) && saved >= 5 && saved <= 20) level = saved;
  } catch { /* The scale can still be used until this tab closes. */ }

  const originals = new WeakMap();
  function apply() {
    const doc = frame.contentDocument;
    if (!doc?.body?.dataset.apkgFace || frame.hidden || !frame.offsetWidth) return;
    let styles = originals.get(doc);
    if (!styles && level === 10) return;
    const view = doc.defaultView;
    const scrollTop = view.scrollY;
    if (styles) {
      for (const [node, inline, priority] of styles) {
        if (inline) node.style.setProperty('font-size', inline, priority);
        else node.style.removeProperty('font-size');
      }
    }
    if (level !== 10) {
      const nodes = [doc.body, ...doc.body.querySelectorAll('*')].filter(node => node.style);
      styles = nodes.map(node => [node, node.style.getPropertyValue('font-size'), node.style.getPropertyPriority('font-size')]);
      const sizes = nodes.map(node => Number.parseFloat(view.getComputedStyle(node).fontSize));
      nodes.forEach((node, index) => {
        if (Number.isFinite(sizes[index])) node.style.setProperty('font-size', `${sizes[index] * level / 10}px`, 'important');
      });
      originals.set(doc, styles);
    } else {
      originals.delete(doc);
    }
    view.scrollTo({ top: scrollTop, behavior: 'instant' });
  }

  function updateButtons() {
    value.textContent = (level / 10).toFixed(1);
    smaller.disabled = level === 5;
    larger.disabled = level === 20;
  }

  function setLevel(next) {
    if (!Number.isInteger(next) || next < 5 || next > 20 || next === level) return;
    level = next;
    try { localStorage.setItem(settingKey, String(level)); } catch { /* The scale can still be used until this tab closes. */ }
    updateButtons();
    apply();
  }

  for (const [button, step] of [[smaller, -1], [larger, 1]]) {
    button.addEventListener('click', () => setLevel(level + step));
  }
  const resize = new ResizeObserver(() => { if (level !== 10) apply(); });
  resize.observe(frame);
  updateButtons();
  return { apply, getLevel: () => level, setLevel };
}
