export function localBucket() {
  const entries = new Map();
  return {
    async put(key, value, options) {
      if (options?.onlyIf?.etagDoesNotMatch === '*' && entries.has(key)) return null;
      const blob = new Blob([value]);
      const object = { key, size: blob.size, customMetadata: options?.customMetadata };
      entries.set(key, { ...object, blob });
      return object;
    },
    async head(key) {
      return entries.get(key) ?? null;
    },
    async get(key) {
      const entry = entries.get(key);
      return entry ? { ...entry, body: entry.blob.stream(), json: async () => JSON.parse(await entry.blob.text()) } : null;
    },
    async list({ prefix, limit, cursor }) {
      const matches = [...entries.values()].filter(entry => entry.key.startsWith(prefix)).sort((a, b) => a.key.localeCompare(b.key));
      const offset = Number(cursor ?? 0);
      const truncated = offset + limit < matches.length;
      return { objects: matches.slice(offset, offset + limit), truncated, cursor: truncated ? String(offset + limit) : undefined };
    },
  };
}
