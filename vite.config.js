import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { defineConfig } from 'vite';

function offlineShell() {
  return {
    name: 'offline-shell',
    async writeBundle(options) {
      const output = resolve(options.dir);
      const files = (await readdir(output, { recursive: true, withFileTypes: true }))
        .filter(entry => entry.isFile())
        .map(entry => join(entry.parentPath, entry.name).slice(output.length + 1).replaceAll('\\', '/'))
        .filter(name => name !== 'service-worker.js')
        .sort();
      const hash = createHash('sha256');
      for (const name of files) {
        hash.update(name).update(await readFile(join(output, name)));
      }
      const source = await readFile(new URL('./src/offline-worker.js', import.meta.url), 'utf8');
      hash.update(source);
      const worker = `const BUILD_HASH = "${hash.digest('hex').slice(0, 16)}";\nconst BUILD_FILES = ${JSON.stringify(files)};\n${source}`;
      await writeFile(join(output, 'service-worker.js'), worker);
    },
  };
}

export default defineConfig({ plugins: [offlineShell()] });
