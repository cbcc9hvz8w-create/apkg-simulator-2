import { sha256 } from '@noble/hashes/sha2.js';

export async function packageId(file) {
  const hash = sha256.create();
  const reader = file.stream().getReader();
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      hash.update(chunk.value);
    }
    return Array.from(hash.digest(), byte => byte.toString(16).padStart(2, '0')).join('');
  } finally {
    reader.releaseLock();
  }
}
