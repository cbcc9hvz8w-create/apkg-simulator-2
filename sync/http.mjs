import { isSyncKey, syncKeyId } from './access-key.mjs';

export const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

export function json(body, status = 200) {
  return Response.json(body, { status, headers: privateHeaders });
}

export function trustedWriteOrigin(request, permittedOrigin) {
  const origin = request.headers.get('Origin');
  return origin !== null && (origin === new URL(request.url).origin || origin === permittedOrigin);
}

export async function authorizeSync(request, { requireId = true } = {}) {
  const credential = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!isSyncKey(credential)) return { error: json({ code: 'sync_key_required' }, 401) };
  const accountId = await syncKeyId(credential);
  if (requireId && request.headers.get('x-apkg-sync-account') !== accountId) {
    return { error: json({ code: 'account_changed' }, 409) };
  }
  return { accountId };
}

// Check the actual stream length so a missing or inaccurate Content-Length
// cannot cause a Worker to buffer an unbounded upload.
export async function readBytes(request, maximum) {
  const length = request.headers.get('content-length');
  if (length !== null && Number(length) > maximum) return undefined;
  const reader = request.body?.getReader();
  if (!reader) return undefined;

  let size = 0;
  const parts = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maximum) {
      await reader.cancel();
      return undefined;
    }
    parts.push(value);
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
}

export async function readJson(request, maximum) {
  const bytes = await readBytes(request, maximum);
  if (bytes) return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}
