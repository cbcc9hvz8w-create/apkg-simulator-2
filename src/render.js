import { isExamCard, renderCardDocument } from './card-document.mjs';
import { examColumnBlocks } from './card-styles.mjs';
import { renderClozes } from './cloze.mjs';
import { unpackEntry } from './apkg.js';
import { occlusionContainer, prepareOcclusion } from './image-occlusion.js';

const decoder = new TextDecoder();
const examAnswerOnly = '.qb-answer, .answer_wrapper, .correct_answer, .correct_rate_info, .selection_rates_info, .qb-option-rate';
const examColumnDimensions = ['width', 'min-width', 'max-width', 'inline-size', 'min-inline-size', 'max-inline-size', 'box-sizing'];

function parseContent(html) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element;
}
const mime = {
  avif: 'image/avif', gif: 'image/gif', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  png: 'image/png', svg: 'image/svg+xml', webp: 'image/webp',
};

function localName(source) {
  try { return decodeURIComponent(source); }
  catch { return source; }
}

function fill(template, card, front, answer) {
  const fields = { ...card.fields, FrontSide: front };
  let result = template;
  while (true) {
    const next = result.replace(/\{\{([#^])([^{}]+)\}\}((?:(?!\{\{[#^/]).)*)\{\{\/\2\}\}/gs,
      (_, condition, name, content) => Boolean(fields[name.trim()]) === (condition === '#') ? content : '');
    if (result === next) break;
    result = next;
  }
  return result.replace(/\{\{([^{}]+)\}\}/g, (_, token) => {
    const parts = token.trim().split(':');
    const value = Object.hasOwn(fields, parts.at(-1)) ? fields[parts.at(-1)] : '';
    if (parts.includes('type')) return '';
    if (parts.includes('cloze') && card.cloze) return renderClozes(value, card.ordinal + 1, answer);
    if (!parts.includes('text')) return value;
    return parseContent(value).content.textContent
      .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  });
}

function linkDestination(href) {
  if (href.startsWith('#') && href.length > 1) return href;
  try {
    const url = new URL(href);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* Relative links have no source address in an APKG. */ }
  return undefined;
}

export function openCardLink(anchor) {
  const destination = linkDestination(anchor.getAttribute('href'));
  if (!destination) return;
  if (!destination.startsWith('#')) {
    window.open(destination, '_blank', 'noopener,noreferrer');
    return;
  }
  const doc = anchor.ownerDocument;
  const fragment = localName(destination.slice(1));
  const target = doc.getElementById(fragment) ??
    [...doc.getElementsByName(fragment)].find(node => node.localName === 'a');
  target?.scrollIntoView({ block: 'start' });
}

export function followCardLinks(frame) {
  frame.addEventListener('load', () => {
    frame.contentDocument?.addEventListener('click', event => {
      const anchor = event.target.closest?.('a[href]');
      if (!anchor || event.defaultPrevented) return;
      event.preventDefault();
      openCardLink(anchor);
    });
  });
}

export function showCard(frame, card, media, answer) {
  const links = [];
  const front = fill(card.template.question, card, '', false);
  const html = answer ? fill(card.template.answer, card, front, true) : front;
  const exam = isExamCard(front) || isExamCard(answer ? html : fill(card.template.answer, card, '', true));
  const template = parseContent(html);
  const page = template.content;
  if (exam && !answer) {
    for (const element of page.querySelectorAll(examAnswerOnly)) element.remove();
    for (const element of page.querySelectorAll('.qb-option-result--correct')) {
      element.classList.remove('qb-option-result--correct');
    }
  }
  if (exam) {
    // Important inline widths otherwise take precedence over the responsive column rules.
    for (const block of page.querySelectorAll(examColumnBlocks)) {
      for (const property of examColumnDimensions) {
        if (block.style?.getPropertyPriority(property) === 'important') block.style.removeProperty(property);
      }
    }
    for (const table of page.querySelectorAll('table')) {
      if (table.parentElement?.closest('.qb-table-scroll')) continue;
      const scroll = document.createElement('div');
      scroll.className = 'qb-table-scroll';
      scroll.tabIndex = 0;
      scroll.setAttribute('role', 'region');
      scroll.setAttribute('aria-label', 'カード内の表');
      table.before(scroll);
      scroll.append(table);
    }
  }
  const stylesheets = [...page.querySelectorAll('link[rel~="stylesheet"][href]')];
  const images = [...page.querySelectorAll('img[src]')];
  for (const element of page.querySelectorAll('script, iframe, object, embed, meta, base, link, form')) element.remove();
  for (const anchor of page.querySelectorAll('a[href]')) {
    const destination = linkDestination(anchor.getAttribute('href'));
    if (destination) {
      anchor.setAttribute('href', destination);
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer');
    } else anchor.removeAttribute('href');
    for (const attribute of ['ping', 'attributionsrc', 'download']) anchor.removeAttribute(attribute);
  }
  const occlusion = occlusionContainer(page);
  const needsMedia = Boolean(occlusion || stylesheets.length || images.length);
  let css = card.css;
  let disposed = false;

  function cleanup() {
    for (const url of links.splice(0)) URL.revokeObjectURL(url);
  }
  function reveal() {
    if (disposed) return;
    delete frame.dataset.preparing;
    frame.hidden = false;
  }
  function show() {
    if (disposed) return cleanup();
    if (needsMedia) frame.addEventListener('load', reveal, { once: true });
    else reveal();
    frame.srcdoc = renderCardDocument({
      html: template.innerHTML, css: css.replaceAll('<', '\\3c '), ordinal: card.ordinal, exam, answer,
    });
  }
  async function stylesheet(link) {
    try {
      const bytes = await media.read(localName(link.getAttribute('href')));
      return bytes ? decoder.decode(unpackEntry(bytes)) : '';
    } catch {
      return '';
    }
  }
  async function loadImage(image) {
    const name = localName(image.getAttribute('src'));
    const type = mime[name.split('.').at(-1).toLowerCase()];
    image.removeAttribute('srcset');
    if (name.startsWith('data:image/')) return;
    image.removeAttribute('src');
    if (!type) return;
    try {
      const bytes = await media.read(name);
      if (!bytes || disposed) return;
      const url = URL.createObjectURL(new Blob([unpackEntry(bytes)], { type }));
      image.src = url;
      links.push(url);
    } catch {
      image.alt = image.alt || '画像を読み込めませんでした。';
    }
  }

  if (needsMedia) {
    frame.dataset.preparing = '';
    frame.hidden = true;
    const prepare = async () => {
      const [styles] = await Promise.all([
        Promise.all(stylesheets.map(stylesheet)),
        Promise.all(images.map(loadImage)),
      ]);
      if (disposed) return cleanup();
      css += '\n' + styles.join('\n');
      if (occlusion) await prepareOcclusion(page, occlusion, answer, links);
      show();
    };
    prepare().catch(() => {
      if (disposed) return cleanup();
      template.innerHTML = '<p>カードの画像を準備できませんでした。</p>';
      show();
    });
  } else show();

  return () => {
    disposed = true;
    frame.removeEventListener('load', reveal);
    delete frame.dataset.preparing;
    cleanup();
  };
}
