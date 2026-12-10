import { readdir, readFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const home = fileURLToPath(new URL('../', import.meta.url));
export const siteEntry = resolve(home, 'sync/site-entry.mjs');

export async function loadSiteAssets() {
  const buildDirectory = resolve(home, 'dist');
  const assets = new Map();
  const entries = await readdir(buildDirectory, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const absolute = resolve(entry.parentPath, entry.name);
    const path = '/' + relative(buildDirectory, absolute).split(sep).join('/');
    let bytes = await readFile(absolute);
    if (path === '/index.html') {
      bytes = Buffer.from(bytes.toString().replace('<head>', '<head><meta name="apkg-cloud-sync" content="enabled">'));
    }
    assets.set(path, bytes.toString('base64'));
  }
  if (!assets.has('/index.html')) throw new Error('Build the browser app before packaging the Worker.');
  return assets;
}
