import { Reader } from '@zip.js/zip.js';
import { ARCHIVE_CHUNK_SIZE, loadArchiveChunk } from './storage.js';

export class ArchiveReader extends Reader {
  constructor(archive) {
    super();
    this.archive = archive;
    this.size = archive.size;
  }

  async readUint8Array(offset, length) {
    const output = new Uint8Array(Math.max(0, Math.min(length, this.size - offset)));
    let written = 0;
    while (written < output.length) {
      const index = Math.floor(offset / ARCHIVE_CHUNK_SIZE);
      const shift = offset % ARCHIVE_CHUNK_SIZE;
      if (this.last?.index !== index) {
        this.last = {
          index,
          promise: loadArchiveChunk(this.archive, index).then(bytes => new Uint8Array(bytes)),
        };
      }
      const chunk = await this.last.promise;
      const next = chunk.subarray(shift, shift + output.length - written);
      if (!next.byteLength) throw new Error('端末に保存されたAPKGの一部が見つかりません。');
      output.set(next, written);
      offset += next.byteLength;
      written += next.byteLength;
    }
    return output;
  }
}
