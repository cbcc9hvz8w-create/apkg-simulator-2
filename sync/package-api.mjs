import { authorizeSync, json, privateHeaders, readBytes, readJson, trustedWriteOrigin } from './http.mjs';
import { partCount, partSize, validPackage } from './package-format.mjs';

const route = /^\/api\/sync\/v1\/files(?:\/([a-f0-9]{64})(?:\/(complete|parts\/(0|[1-9]\d{0,2})))?)?$/;
const createOnly = { onlyIf: { etagDoesNotMatch: '*' } };
const metadataLimit = 2048;

async function missingParts(bucket, base, size) {
  const prefix = base + 'parts/';
  const existing = new Map();
  let cursor;
  do {
    const page = await bucket.list({ prefix, limit: 256, cursor });
    for (const item of page.objects) existing.set(item.key, item.size);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  const missing = [];
  for (let index = 0; index < partCount(size); index++) {
    if (existing.get(prefix + index) !== partSize(size, index)) missing.push(index);
  }
  return missing;
}

export async function syncPackages(request, bucket, permittedOrigin) {
  const url = new URL(request.url);
  const matches = route.exec(url.pathname);
  if (!matches) return json({ code: 'not_found' }, 404);
  const { accountId, error } = await authorizeSync(request);
  if (error) return error;
  const method = request.method;
  if (method !== 'GET' && !trustedWriteOrigin(request, permittedOrigin)) {
    return json({ code: 'origin_mismatch' }, 403);
  }

  const [, id, operation, part] = matches;
  const root = `v1/${accountId}/`;
  const readyPrefix = root + 'ready/';
  if (!id) {
    if (method !== 'GET') return json({ code: 'method_not_allowed' }, 405);
    const cursor = url.searchParams.get('cursor') ?? undefined;
    const listing = await bucket.list({ prefix: readyPrefix, include: ['customMetadata'], limit: 50, cursor });
    const files = listing.objects.map(object => ({
      id: object.key.slice(readyPrefix.length),
      name: object.customMetadata?.name, size: Number(object.customMetadata?.size),
    })).filter(validPackage);
    return json({ files, cursor: listing.truncated ? listing.cursor : null });
  }

  const base = `${root}files/${id}/`;
  const meta = base + 'info.json';
  const marker = readyPrefix + id;
  const ready = await bucket.head(marker);
  if (!operation && method === 'PUT') {
    let input;
    try { input = await readJson(request, metadataLimit); }
    catch { return json({ code: 'invalid_metadata' }, 400); }
    if (!validPackage(input)) return json({ code: 'invalid_metadata' }, 422);
    await bucket.put(meta, JSON.stringify({ name: input.name, size: input.size }), createOnly);
  }
  const info = await bucket.get(meta);
  if (!info) return json({ code: 'not_found' }, 404);
  const metadata = await info.json();
  if (!validPackage(metadata)) return json({ code: 'invalid_metadata' }, 409);

  if (!operation) {
    if (method !== 'GET' && method !== 'PUT') return json({ code: 'method_not_allowed' }, 405);
    return json({ id, ...metadata, ready: Boolean(ready), missing: ready ? [] : await missingParts(bucket, base, metadata.size) });
  }
  if (operation === 'complete') {
    if (method !== 'POST') return json({ code: 'method_not_allowed' }, 405);
    if (!ready) {
      const missing = await missingParts(bucket, base, metadata.size);
      if (missing.length) return json({ code: 'parts_missing', missing }, 409);
      await bucket.put(marker, '', {
        ...createOnly, customMetadata: { name: metadata.name, size: String(metadata.size) },
      });
    }
    return json({ id, ...metadata, ready: true, missing: [] });
  }

  const index = Number(part);
  if (index >= partCount(metadata.size)) return json({ code: 'part_not_found' }, 404);
  const key = base + 'parts/' + index;
  if (method === 'GET') {
    if (!ready) return json({ code: 'file_incomplete' }, 409);
    const object = await bucket.get(key);
    if (!object) return json({ code: 'part_not_found' }, 404);
    return new Response(object.body, {
      headers: { ...privateHeaders, 'Content-Type': 'application/octet-stream', 'Content-Length': String(object.size) },
    });
  }
  if (method !== 'PUT') return json({ code: 'method_not_allowed' }, 405);
  if (ready) return json({ code: 'file_already_complete' }, 409);
  const length = partSize(metadata.size, index);
  const bytes = await readBytes(request, length);
  if (bytes?.byteLength !== length) return json({ code: 'invalid_part_size' }, 422);
  await bucket.put(key, bytes, createOnly);
  return json({ index });
}
