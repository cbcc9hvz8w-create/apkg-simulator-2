const keyFormat = /^apkg-[a-f0-9]{64}$/;
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

export function isSyncKey(key) {
  return typeof key === 'string' && keyFormat.test(key);
}

export function createSyncKey() {
  return 'apkg-' + hex(crypto.getRandomValues(new Uint8Array(32)));
}

export async function syncKeyId(key) {
  const bytes = new TextEncoder().encode(key);
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}
