export function plainText(html) {
  const scratch = document.createElement('template');
  scratch.innerHTML = html;
  for (const node of scratch.content.querySelectorAll('script,style,template')) node.remove();
  return scratch.content.textContent.trim().replace(/\s+/g, ' ');
}

export function cardLabel(card, alternatives = []) {
  const header = card.fields.Header ? plainText(card.fields.Header) : '';
  return (header || alternatives.find(Boolean))?.slice(0, 140) || '画像・空欄のカード';
}
