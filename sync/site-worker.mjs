import { syncProgress } from './progress-api.mjs';

const types = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8',
  wasm: 'application/wasm', png: 'image/png', svg: 'image/svg+xml', txt: 'text/plain; charset=utf-8',
  webmanifest: 'application/manifest+json',
};

export function createSyncSite(assets) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/sync/')) {
        if (!env.DB) return Response.json({ code: 'sync_unavailable' }, {
          status: 503, headers: { 'Cache-Control': 'private, no-store' },
        });
        return syncProgress(request, env.DB);
      }

      if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
      const path = url.pathname === '/' ? '/index.html' : url.pathname;
      const asset = assets.get(path);
      if (!asset) return new Response(null, { status: 404 });
      const extension = path.split('.').at(-1);
      return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(asset), char => char.charCodeAt(0)), {
        headers: {
          'Content-Type': types[extension] ?? 'application/octet-stream',
          'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    },
  };
}
