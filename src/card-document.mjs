import { cardStyles } from './card-styles.mjs';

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

export function isExamCard(html) {
  if (EXAM_CARD_MARKER.test(html)) return true;
  const classes = html.match(EXAM_CARD_CLASS) ?? [];
  return new Set(classes.map(name => name.toLowerCase())).size >= 2;
}

const CARD_CSP = "default-src 'none'; img-src blob: data:; media-src blob: data:; font-src blob: data:; style-src 'unsafe-inline';";

export function renderCardDocument({
  html,
  css,
  dark,
  ordinal = 0,
  exam,
  answer,
}) {
  const palette = dark ? THEMES.dark : THEMES.light;
  const cardNumber = Math.max(0, Math.trunc(ordinal)) + 1;
  const classes = ['card', `card${cardNumber}`, 'mobile', 'ipad'];
  if (dark) classes.push('nightMode');
  if (exam) classes.push('apkg-qb-card');
  const face = answer ? 'answer' : 'question';

  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${CARD_CSP}">
<style>${cardStyles(palette, css)}</style></head><body class="${classes.join(' ')}" data-apkg-face="${face}">${html}</body></html>`;
}
