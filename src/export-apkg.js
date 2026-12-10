import { deckStudyOptions } from './deck-study-options.js';
import { apkgDeckSettings } from './apkg-export-settings.js';

function exportAttempts(state, decks) {
  return [...state.collection.cards, ...state.addedCards].flatMap(card => {
    const latest = state.progress[card.id];
    if (!latest) return [];
    const current = decks.forDeck(card.deckId);
    const imported = state.collection.originalDeckSettings?.get(card.deckId);
    return [{
      id: card.id, latest,
      config: {
        learningSteps: current.learningSteps ?? (current.intervals?.again ? [current.intervals.again] : imported?.learn),
        relearningSteps: current.relearningSteps ?? (current.relearnInterval ? [current.relearnInterval] : imported?.relearn),
      },
    }];
  });
}

function exportDeckSettings(state, decks) {
  const ids = new Set([...state.collection.cards, ...state.addedCards].map(card => card.deckId));
  const byName = new Map([...state.collection.decks].map(([id, name]) => [name, id]));
  for (const id of [...ids]) {
    let name = state.collection.decks.get(id);
    for (let end = name?.lastIndexOf('::'); end >= 0; end = name.lastIndexOf('::')) {
      name = name.slice(0, end);
      if (byName.has(name)) ids.add(byName.get(name));
    }
  }
  return apkgDeckSettings(state.settings, decks, ids);
}

export function exportApkg(state, { includeSchedule, includeSettings }, onProgress) {
  if (!state.archive) return Promise.reject(new Error('この端末に元のファイルがありません。同じAPKGをもう一度読み込んでください。'));
  const worker = new Worker(new URL('./apkg-worker.js', import.meta.url), { type: 'module' });
  const addedIds = new Set(state.addedCards.map(card => String(card.id)));
  const originalCardEdits = values => Object.fromEntries(
    Object.entries(values ?? {}).filter(([cardId]) => !addedIds.has(cardId)),
  );
  const decks = includeSchedule || includeSettings ? deckStudyOptions(state.collection.decks, state.settings) : undefined;
  return new Promise((resolve, reject) => {
    worker.addEventListener('message', ({ data }) => {
      if (data.progress !== undefined) onProgress(data.progress);
      else if (data.error) reject(new Error(data.error));
      else resolve(data.blob);
    });
    worker.addEventListener('error', () => reject(new Error('APKGの書き出しを開始できませんでした。')), { once: true });
    worker.addEventListener('messageerror', () => reject(new Error('書き出したAPKGを受け取れませんでした。')), { once: true });
    worker.postMessage({
      id: state.id,
      archive: state.archive,
      mediaIndex: state.collection.mediaIndex,
      edits: originalCardEdits(state.edits),
      tagEdits: originalCardEdits(state.settings.tagEdits),
      addedCards: state.addedCards.map(card => ({
        ...card, fields: state.edits?.[card.id] ?? card.fields,
        tags: state.settings.tagEdits?.[card.id] ?? card.tags ?? [],
      })),
      attempts: includeSchedule ? exportAttempts(state, decks) : [],
      deckSettings: includeSettings ? exportDeckSettings(state, decks) : [],
      deckNames: state.settings.deckNames,
      replacedMedia: [...(state.mediaEdits?.entries ?? [])].filter(([, file]) => file.replaced).map(([name]) => name),
    });
  }).finally(() => worker.terminate());
}
