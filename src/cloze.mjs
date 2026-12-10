function parseClozes(source) {
  const root = [];
  const stack = [];
  let cursor = 0;

  function addText(text) {
    if (!text) return;
    const parent = stack.at(-1);
    const divider = parent && !text.startsWith('image-occlusion:') ? text.indexOf('::') : -1;
    if (divider >= 0) {
      parent.hint = text.slice(divider + 2);
      parent.parts.push(text.slice(0, divider));
    } else {
      (parent?.parts ?? root).push(text);
    }
  }

  for (const match of source.matchAll(/{{c([\d,]+)::|}}/g)) {
    const ordinals = match[1]?.split(',').filter(Boolean).map(Number).filter(number => number <= 65535);
    if (ordinals?.length === 0) continue;
    addText(source.slice(cursor, match.index));
    cursor = match.index + match[0].length;
    if (ordinals) {
      if (stack.length < 10) stack.push({ordinals: [...new Set(ordinals)].sort((a, b) => a - b), parts: []});
    } else {
      const completed = stack.pop();
      (stack.at(-1)?.parts ?? root).push(completed ?? '}}');
    }
  }
  addText(source.slice(cursor));
  return root;
}

export function renderClozes(source, ordinal, answer) {
  let hasActiveCloze = false;
  function render(parts) {
    return parts.map(part => {
      if (typeof part === 'string') return part;
      const active = part.ordinals.includes(ordinal);
      hasActiveCloze ||= active;
      const imageShape = part.parts[0];
      if (typeof imageShape === 'string' && imageShape.startsWith('image-occlusion:')) {
        const mode = part.ordinals.includes(0) ? 'fixed' : !active ? 'inactive' : answer ? 'highlight' : 'active';
        const encoded = imageShape.slice('image-occlusion:'.length).replace(/[&"<>]/g, character => ({
          '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;',
        })[character]);
        return `<span hidden data-apkg-mask="${mode}" data-apkg-shape="${encoded}"></span>`;
      }
      const css = active ? (answer ? 'cloze cloze-answer' : 'cloze cloze-question') : 'cloze-inactive';
      const text = active && !answer ? `[${part.hint ?? '...'}]` : render(part.parts);
      return `<span class="${css}" data-ordinal="${part.ordinals.join(',')}">${text}</span>`;
    }).join('');
  }

  const html = render(parseClozes(source));
  return hasActiveCloze ? html : '';
}

export function clozeNumbers(source) {
  const numbers = new Set();
  function collect(parts) {
    for (const part of parts) {
      if (typeof part === 'string') continue;
      for (const number of part.ordinals) {
        if (number > 0) numbers.add(number);
      }
      collect(part.parts);
    }
  }
  collect(parseClozes(source));
  return [...numbers];
}
