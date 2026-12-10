const MINUTE = 60_000;
const DAY = 86_400_000;

export const grades = {
  again: { label: '不正解', delay: 30 * MINUTE },
  hard: { label: '難しい', delay: 45 * MINUTE },
  good: { label: '正解', delay: 5 * DAY },
  easy: { label: '簡単', delay: 7 * DAY },
};

export function orderedCards(collection) {
  return collection.cards.filter(card => card.original.type === 0 && card.original.queue === 0)
    .sort((left, right) => left.original.due - right.original.due || left.id - right.id);
}

export function nextCard(cards, progress, now) {
  const available = cards.filter(card => {
    const answer = progress[card.id];
    return !answer || answer.due <= now;
  });
  if (available.length) return available[0];
  return cards
    .filter(card => progress[card.id]?.grade === 'again')
    .sort((a, b) => progress[a.id].due - progress[b.id].due)[0];
}

export function recordGrade(progress, id, grade, now) {
  return { ...progress, [id]: { grade, answered: now, due: now + grades[grade].delay } };
}

export function formatDelay(delay) {
  if (delay >= DAY) return `${delay / DAY}日後`;
  if (delay >= 60 * MINUTE) return `${Number((delay / (60 * MINUTE)).toFixed(2))}時間後`;
  return `${delay / MINUTE}分後`;
}
