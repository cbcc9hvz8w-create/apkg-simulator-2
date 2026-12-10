const images = {
  avif: 'image/avif', gif: 'image/gif', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  png: 'image/png', svg: 'image/svg+xml', webp: 'image/webp',
};

export function imageMime(name) {
  const extension = name.split('.').at(-1).toLowerCase();
  return Object.hasOwn(images, extension) ? images[extension] : undefined;
}

export function decodedMediaName(source) {
  try { return decodeURIComponent(source); }
  catch { return source; }
}

function addReference(names, source) {
  const value = source?.trim();
  if (!value || /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(value)) return;
  names.add(decodedMediaName(value));
}

function addCssReferences(names, css) {
  for (const match of css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)) {
    addReference(names, match[1] ?? match[2] ?? match[3]);
  }
  for (const match of css.matchAll(/@import\s+(?:"([^"]*)"|'([^']*)')/gi)) {
    addReference(names, match[1] ?? match[2]);
  }
}

function addMarkupReferences(names, template, html) {
  if (!html) return;
  for (const match of html.matchAll(/\[sound:([^\]]+)\]/gi)) addReference(names, match[1]);
  if (!html.includes('<')) return;
  template.innerHTML = html;
  for (const element of template.content.querySelectorAll('[src], [poster], link[href], [srcset]')) {
    addReference(names, element.getAttribute('src'));
    addReference(names, element.getAttribute('poster'));
    if (element.localName === 'link') addReference(names, element.getAttribute('href'));
    const candidates = element.getAttribute('srcset');
    if (candidates && !candidates.trimStart().startsWith('data:')) {
      for (const candidate of candidates.split(',')) addReference(names, candidate.trim().split(/\s+/, 1)[0]);
    }
  }
  for (const element of template.content.querySelectorAll('style, [style]')) {
    addCssReferences(names, element.localName === 'style' ? element.textContent : element.getAttribute('style'));
  }
}

export async function collectMediaReferences(cards, faces, namesOnDisk, readCss, active) {
  const references = new Set();
  const styles = new Set();
  const template = document.createElement('template');
  for (const [index, card] of cards.entries()) {
    if (index % 100 === 0) {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (!active()) return;
    }
    if (card.css && !styles.has(card.css)) {
      addCssReferences(references, card.css);
      styles.add(card.css);
    }
    for (const html of faces(card)) addMarkupReferences(references, template, html);
    // Anki can retain references in fields omitted by a particular template.
    for (const html of Object.values(card.fields)) addMarkupReferences(references, template, html);
  }
  // The set iterator sees CSS files discovered by another stylesheet.
  for (const name of references) {
    if (!/\.css$/i.test(name) || !namesOnDisk.has(name)) continue;
    if (!active()) return;
    const css = await readCss(name);
    if (css) addCssReferences(references, css);
  }
  return references;
}
