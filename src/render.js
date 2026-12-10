import { renderCardDocument } from './card-document.mjs';
import { renderClozes } from './cloze.mjs';
import { unpackEntry } from './apkg.js';
import { occlusionContainer, prepareOcclusion } from './image-occlusion.js';

const decoder = new TextDecoder();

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

export function showCard(frame, card, media, answer) {
  const links = [];
  const front = fill(card.template.question, card, '', false);
  const html = answer ? fill(card.template.answer, card, front, true) : front;
  const template = parseContent(html);
  const page = template.content;
  let css = card.css;
  for (const link of page.querySelectorAll('link[rel~="stylesheet"][href]')) {
    const bytes = media.get(localName(link.getAttribute('href')));
    if (bytes) css += '\n' + decoder.decode(unpackEntry(bytes));
  }
  for (const element of page.querySelectorAll('script, iframe, object, embed, meta, base, link, form')) element.remove();
  for (const anchor of page.querySelectorAll('a[href]')) anchor.removeAttribute('href');
  for (const image of page.querySelectorAll('img[src]')) {
    const name = localName(image.getAttribute('src'));
    image.removeAttribute('srcset');
    const bytes = media.get(name);
    const type = mime[name.split('.').at(-1).toLowerCase()];
    if (bytes && type) {
      const url = URL.createObjectURL(new Blob([unpackEntry(bytes)], { type }));
      image.src = url;
      links.push(url);
    } else if (!name.startsWith('data:image/')) {
      image.removeAttribute('src');
    }
  }
  let disposed = false;
  const occlusion = occlusionContainer(page);
  const cleanup = () => {
    for (const url of links.splice(0)) URL.revokeObjectURL(url);
  };
  const reveal = () => {
    if (disposed) return;
    delete frame.dataset.preparing;
    frame.hidden = false;
  };
  const show = () => {
    if (disposed) {
      cleanup();
      return;
    }
    if (occlusion) frame.addEventListener('load', reveal, { once: true });
    else reveal();
    frame.srcdoc = renderCardDocument({
      question: template.innerHTML, css: css.replaceAll('<', '\\3c '), ordinal: card.ordinal,
    });
  };
  if (occlusion) {
    frame.dataset.preparing = '';
    frame.hidden = true;
    prepareOcclusion(page, occlusion, answer, links).then(show);
  } else show();
  return () => {
    disposed = true;
    frame.removeEventListener('load', reveal);
    delete frame.dataset.preparing;
    cleanup();
  };
}
