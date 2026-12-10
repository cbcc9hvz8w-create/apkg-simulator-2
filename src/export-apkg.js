export function exportApkg(state, onProgress) {
  if (!state.archive) return Promise.reject(new Error('この端末に元のファイルがありません。同じAPKGをもう一度読み込んでください。'));
  const worker = new Worker(new URL('./apkg-worker.js', import.meta.url), { type: 'module' });
  const addedIds = new Set(state.addedCards.map(card => String(card.id)));
  const originalCardEdits = values => Object.fromEntries(
    Object.entries(values ?? {}).filter(([cardId]) => !addedIds.has(cardId)),
  );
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
      deckNames: state.settings.deckNames,
      replacedMedia: [...(state.mediaEdits?.entries ?? [])].filter(([, file]) => file.replaced).map(([name]) => name),
    });
  }).finally(() => worker.terminate());
}
