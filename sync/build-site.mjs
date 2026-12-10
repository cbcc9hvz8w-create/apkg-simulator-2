import { resolve } from 'node:path';
import { build } from 'vite';
import { loadSiteAssets, siteEntry } from './site-assets.mjs';

const output = resolve(process.argv[2] ?? 'sync-dist', 'server');
const id = 'virtual:apkg-static-assets';
const assets = await loadSiteAssets();
await build({
  configFile: false,
  publicDir: false,
  plugins: [{
    name: 'apkg-sync-site',
    resolveId(source) {
      if (source === id) return '\0' + id;
    },
    load(source) {
      if (source !== '\0' + id) return;
      return `export default ${JSON.stringify([...assets])};`;
    },
  }],
  build: {
    outDir: output,
    emptyOutDir: false,
    lib: { entry: siteEntry, formats: ['es'], fileName: () => 'index.js' },
    minify: false,
  },
});
