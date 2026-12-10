import { BlobReader, BlobWriter, ZipReader, Uint8ArrayWriter } from '@zip.js/zip.js';

export async function openZip(file) {
  const reader = new ZipReader(file instanceof Blob ? new BlobReader(file) : file, { useWebWorkers: false });
  try {
    const entries = new Map();
    for (const entry of await reader.getEntries()) {
      if (entry.directory) continue;
      if (entries.has(entry.filename)) throw new Error('APKG内のファイル名が重複しています。');
      entries.set(entry.filename, entry);
    }
    return {
      names: new Set(entries.keys()),
      read: name => entries.get(name)?.getData(new Uint8ArrayWriter(), { checkSignature: true }),
      readBlob: name => entries.get(name)?.getData(new BlobWriter(), { checkSignature: true }),
      close: () => reader.close(),
    };
  } catch (error) {
    await reader.close();
    throw error;
  }
}

const CACHE_LIMIT = 16 * 1024 * 1024;
const CACHE_ENTRIES = 16;

export function packageMedia(archive, index, legacy, readReplacement) {
  const cache = new Map();
  const pending = new Map();
  let size = 0;
  let opened;
  let closed = false;

  function remember(name, bytes) {
    if (closed || !bytes || bytes.byteLength > CACHE_LIMIT) return;
    while (cache.size >= CACHE_ENTRIES || size + bytes.byteLength > CACHE_LIMIT) {
      const first = cache.keys().next().value;
      size -= cache.get(first).byteLength;
      cache.delete(first);
    }
    cache.set(name, bytes);
    size += bytes.byteLength;
  }

  return {
    async read(name) {
      if (closed) return undefined;
      const replacement = readReplacement?.(name);
      if (replacement) {
        const bytes = await replacement;
        if (closed) return undefined;
        if (bytes) return bytes;
      }
      if (!archive) return legacy?.get(name);
      const entry = index?.get(name);
      if (entry === undefined) return undefined;
      if (cache.has(name)) {
        const bytes = cache.get(name);
        cache.delete(name);
        cache.set(name, bytes);
        return bytes;
      }
      if (pending.has(name)) return pending.get(name);
      opened ??= openZip(archive);
      const read = opened.then(zip => zip.read(entry)).then(bytes => {
        remember(name, bytes);
        return bytes;
      }).finally(() => pending.delete(name));
      pending.set(name, read);
      return read;
    },
    async close() {
      closed = true;
      cache.clear();
      size = 0;
      await Promise.allSettled(pending.values());
      if (opened) {
        const [result] = await Promise.allSettled([opened]);
        if (result.status === 'fulfilled') await result.value.close();
      }
    },
  };
}
