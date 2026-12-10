import { cardStyles, examColumnStyles } from './card-styles.mjs';

const THEMES = {
  light: {
    scheme: 'light',
    background: '#ffffff',
    foreground: '#171816',
    link: '#2367d1',
    secondaryText: '#686963',
    divider: '#e0dfda',
    examDivider: '#dedede',
  },
  dark: {
    scheme: 'dark',
    background: '#141515',
    foreground: '#f4f2ed',
    link: '#a8c7ff',
    secondaryText: '#d0cec8',
    divider: '#393b38',
    examDivider: '#393b38',
  },
};

const EXAM_CARD_MARKER = /(?:\bclass\s*=\s*["'][^"']*\bqb-[\w-]+\b|\bdata-qb[sc]\s*=|\bid\s*=\s*["'](?:qb-html-style-map|__src_problem_html|__stem|__blocks)["'])/i;
const EXAM_CARD_CLASS = /\b(?:question-main|question-content|multiple-answer-options|answer_wrapper|correct_rate_info|selection_rates_info|correct_answer)\b/gi;

function isExamCard(html) {
  if (EXAM_CARD_MARKER.test(html)) return true;
  const classes = html.match(EXAM_CARD_CLASS) ?? [];
  return new Set(classes.map(name => name.toLowerCase())).size >= 2;
}

const CARD_CSP = "default-src 'none'; img-src blob: data:; media-src blob: data:; font-src blob: data:; style-src 'unsafe-inline';";

/**
 * Build the isolated iframe document from HTML and CSS already prepared by
 * the app's card renderer. An omitted answer is used for single-face previews.
 */
export function renderCardDocument({
  question,
  css,
  dark,
  ordinal = 0,
  scale = 1,
  answer,
  answerVisible = false,
}) {
  const palette = dark ? THEMES.dark : THEMES.light;
  const cardNumber = Math.max(0, Math.trunc(ordinal)) + 1;
  const displayScale = Number.isFinite(scale) ? Math.min(2, Math.max(0.5, scale)) : 1;
  const classes = ['card', `card${cardNumber}`, 'mobile', 'ipad'];
  if (dark) classes.push('nightMode');
  const exam = isExamCard(`${question}${answer ?? ''}`);
  if (exam) classes.push('apkg-qb-card');

  const hasAnswer = answer !== undefined;
  const body = hasAnswer
    ? `<section id="apkg-card-question">${question}</section><template id="apkg-card-answer-template">${answer}</template><section id="apkg-card-answer"></section>`
    : question;
  const face = hasAnswer ? ` data-apkg-face="${answerVisible ? 'answer' : 'question'}"` : '';
  const pendingScale = displayScale === 1 ? '' : ' data-apkg-scale-pending="true"';

  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${CARD_CSP}">
<style>${cardStyles(palette, css)}${exam ? examColumnStyles : ''}</style></head><body class="${classes.join(' ')}" data-apkg-scale="${displayScale}"${face}${pendingScale}>${body}</body></html>`;
}

export function revealCardAnswer(frame) {
  const body = frame.contentDocument?.body;
  if (!body) return false;
  const answer = body.querySelector('#apkg-card-answer');
  const template = body.querySelector('#apkg-card-answer-template');
  if (!answer || !template) return false;

  if (answer.childNodes.length === 0) {
    answer.append(template.content.cloneNode(true));
  }
  body.dataset.apkgFace = 'answer';
  return true;
}
