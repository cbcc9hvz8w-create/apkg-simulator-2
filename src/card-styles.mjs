// Style rules recovered from the pinned v3.4.135 distribution.
export function cardStyles(palette, cardCss) {
  return `
:root{color-scheme:${palette.scheme};background:${palette.background};color:${palette.foreground}}
*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:${palette.background};color:${palette.foreground}}
body{padding:clamp(20px,3.2vw,46px) clamp(24px,5vw,64px);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Hiragino Sans",sans-serif;font-size:clamp(22px,3.2vw,38px);line-height:1.6;text-align:center;overflow-wrap:anywhere}
.card{min-height:calc(100vh - clamp(40px,6.4vw,92px));display:block}
img,svg,video{display:block;max-width:100%;height:auto;max-height:62vh;object-fit:contain;margin:18px auto;border-radius:12px}audio{width:min(100%,560px);margin:20px auto}
.cloze{color:#e15d3f;font-weight:750}.cloze-question{display:inline-block;background:color-mix(in srgb,#e15d3f 12%,transparent);padding:.05em .35em;border-radius:.35em}
  .card ruby{ruby-position:over}.card rt{font-size:.55em}
  .anki-hint{width:fit-content;max-width:100%;margin:1em auto;text-align:left}.anki-hint>summary{cursor:pointer;color:${palette.link};font-size:.82em;font-weight:650}.anki-hint>.hint{margin-top:.5em;color:${palette.secondaryText};font-size:.86em}.type-answer-placeholder{color:#8b8c86;font-size:.82em}hr#answer{border:0;border-top:1px solid ${palette.divider};margin:36px 0}
  a{text-decoration:underline;text-decoration-style:dotted}table{max-width:100%;margin:auto;border-collapse:collapse}td,th{padding:.35em;border:1px solid #9995}
  .qb-section{max-width:100%;margin:0 auto 1.1em;text-align:left;overflow-wrap:normal}.qb-section :is(h1,h2,h3,h4,h5,h6),.qb-section [class*="heading" i],.qb-section [class*="header" i]{margin:1em 0 .6em;padding:.48em .72em;border-radius:.22em;background:#e6e6e6;color:#222;font-size:1em;line-height:1.45}.qb-section p{margin:.7em 0}.qb-section hr{margin:1.25em 0}.qb-table-scroll{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}.qb-table{width:100%;margin:.8em 0;text-align:left}.qb-table th{background:#eeeeee;font-weight:700}.qb-table td,.qb-table th{vertical-align:top;white-space:normal}.qb-option{display:block;margin:.65em 0;padding:.7em .85em;border:1px solid #c7c7c7;border-radius:.35em;background:#fafafa}
  /* QB current exports use these class names directly, without qb-* wrappers. */
  .question-main,.answer_wrapper{width:min(100%,1100px);margin:0 auto;text-align:left}.question-content,.question-main .body{max-width:100%}.question-main .images,.question-main .figure{text-align:center}.question-main .figure{margin:1em auto}.question-main .figure img{margin:.4em auto;max-height:none;border-radius:0}.multiple-answer-options{margin:1.15em 0 0;padding:0;list-style:none;display:grid;gap:.55em}.multiple-answer-options>li{margin:0;padding:0}.multiple-answer-options .ans{padding:.65em .8em;border:1px solid #c8c8c8;border-radius:.35em;background:#fafafa;line-height:1.45}.answer_wrapper{display:flex;align-items:baseline;gap:.7em;margin-top:1em;padding:.75em .9em;border-left:.28em solid #d9811e;background:#fff7ed}.answer_number{font-weight:700}.correct_answer{font-weight:800;color:#b14d17}.correct_rate_info,.selection_rates_info{width:min(100%,1100px);margin:.45em auto 0;text-align:left;font-size:.82em;color:#5d5d5d}
  ${cardCss}
  /* Imported QB CSS is loaded first. These iPad corrections must override its
     fixed desktop width and oversized answer divider. */
  body.apkg-qb-card{width:100%!important;max-width:none!important;margin:0!important;padding:clamp(14px,2vw,28px) clamp(16px,3vw,40px)!important;font-size:clamp(17px,1.65vw,22px)!important;line-height:1.65!important;text-align:left!important}
  body.apkg-qb-card>:first-child{width:100%!important;max-width:none!important;margin-left:auto!important;margin-right:auto!important}
  body.apkg-qb-card :is(#apkg-card-question,#apkg-card-answer){display:block;width:100%!important;max-width:none!important;margin:0!important;padding:0!important}
  body.apkg-qb-card :is(#apkg-card-question,#apkg-card-answer)>:first-child{width:100%!important;max-width:none!important;margin-left:auto!important;margin-right:auto!important}
  body.apkg-qb-card :is(.qb-card,.qb-answer,.qb-section){width:100%!important;max-width:none!important;margin-left:auto!important;margin-right:auto!important}
  body.apkg-qb-card :is(.qb-question-header,.qb-question-body,.qb-question,.qb-options){width:100%!important;max-width:none!important;margin-left:0!important;margin-right:0!important}
  body.apkg-qb-card :is(.question-main,.answer_wrapper,.correct_rate_info,.selection_rates_info,.desc,.basic){width:min(100%,1100px)!important;max-width:1100px!important;margin-left:auto!important;margin-right:auto!important}
  body.apkg-qb-card .question-main{display:block!important}body.apkg-qb-card .question-main :is(.question-content,.body){width:100%!important;max-width:none!important}
  body.apkg-qb-card .multiple-answer-options{display:grid!important;width:100%!important;max-width:none!important;margin:1.15em 0 0!important;padding:0!important;gap:.55em!important}
  body.apkg-qb-card .multiple-answer-options>li{display:block!important;width:100%!important;margin:0!important;padding:0!important}
  body.apkg-qb-card .multiple-answer-options .ans{display:block!important;width:100%!important;white-space:normal!important}
  body.apkg-qb-card .multiple-answer-options.qb-answer-choice-results{gap:.25em!important}
  body.apkg-qb-card .multiple-answer-options .ans.qb-option-result{display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;align-items:center!important;gap:.65em!important;min-height:2.05em!important;padding:0 0 0 .7em!important;overflow:hidden!important}
  body.apkg-qb-card .qb-option-result::before{content:"";position:absolute}
  body.apkg-qb-card .qb-option-result{position:relative!important;box-shadow:inset 3px 0 0 #49a9e8!important}
  body.apkg-qb-card .qb-option-result--correct{border-color:#49a9e8!important;background:#eef8ff!important;box-shadow:inset 4px 0 0 #32a2e8!important}
  body.apkg-qb-card .qb-option-result>:not(.qb-option-rate){min-width:0}
  body.apkg-qb-card .qb-option-rate{display:grid!important;align-self:stretch!important;min-width:4.5em!important;padding:.42em .6em!important;place-items:center end!important;border-left:3px solid #49a9e8!important;background:#e7edf4!important;color:#28313a!important;font-size:.88em!important;font-weight:700!important;font-variant-numeric:tabular-nums!important;white-space:nowrap!important}
  body.apkg-qb-card .qb-option-result--correct .qb-option-rate{color:#df2525!important;font-weight:850!important}
  body.apkg-qb-card .answer_wrapper{display:flex!important;margin-top:1em!important}
  body.apkg-qb-card hr#answer{display:block!important;width:100%!important;max-width:none!important;height:0!important;min-height:0!important;margin:24px auto!important;padding:0!important;border:0!important;border-top:1px solid ${palette.examDivider}!important;background:transparent!important;box-shadow:none!important}
  /* Keep both faces preloaded for lag-free reveal, without allowing card CSS
     to expose the answer before the user requests it. */
  body[data-apkg-face="answer"] #apkg-card-question{display:none!important}
  body[data-apkg-face="question"] #apkg-card-question .answer_wrapper,
  body[data-apkg-face="question"] #apkg-card-question .correct_rate_info,
  body[data-apkg-face="question"] #apkg-card-question .selection_rates_info,
  body[data-apkg-face="question"] #apkg-card-question .qb-option-rate{display:none!important}
  body[data-apkg-scale-pending="true"]{visibility:hidden!important}
  `;
}

// Constrain the card content while leaving the outer study viewport full-width.
export const examColumnStyles = `
  body.apkg-qb-card {
    --apkg-exam-column-width: 880px;
  }

  body.apkg-qb-card :is(#apkg-card-question, #apkg-card-answer) {
    max-width: var(--apkg-exam-column-width) !important;
    margin-inline: auto !important;
  }

  body.apkg-qb-card:not([data-apkg-face]) {
    padding-inline: max(clamp(16px, 3vw, 40px), calc((100% - var(--apkg-exam-column-width)) / 2)) !important;
  }

  body.apkg-qb-card :is(.question-main, .answer_wrapper, .correct_rate_info, .selection_rates_info, .desc, .basic) {
    width: 100% !important;
    max-width: 100% !important;
    margin-inline: auto !important;
  }
`;
