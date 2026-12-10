import { appUrl } from './locations.mjs';
import { syncPackages } from './package-api.mjs';
import { json } from './http.mjs';
import { syncProgress } from './progress-api.mjs';

const types = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8',
  wasm: 'application/wasm', png: 'image/png', svg: 'image/svg+xml', txt: 'text/plain; charset=utf-8',
  webmanifest: 'application/manifest+json',
};

const methods = ['GET', 'PUT', 'POST'];
const allowedHeaders = ['authorization', 'content-type', 'x-apkg-sync-account'];

export function createSyncSite(assets, trustedOrigin = new URL(appUrl).origin) {
  async function api(request, env, path) {
    const origin = request.headers.get('Origin');
    const crossOrigin = origin === trustedOrigin && origin !== new URL(request.url).origin;
    const vary = 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers';
    if (request.method === 'OPTIONS') {
      const method = request.headers.get('Access-Control-Request-Method');
      const headers = request.headers.get('Access-Control-Request-Headers')?.toLowerCase().split(',').map(value => value.trim()) ?? [];
      if (!crossOrigin || !methods.includes(method) || !headers.every(header => allowedHeaders.includes(header))) {
        return new Response(null, { status: 403, headers: { Vary: vary } });
      }
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': trustedOrigin,
          'Access-Control-Allow-Methods': methods.join(', '),
          'Access-Control-Allow-Headers': allowedHeaders.join(', '),
          'Access-Control-Max-Age': '600',
          Vary: vary,
        },
      });
    }
    if (origin && origin !== new URL(request.url).origin && !crossOrigin) {
      return new Response(null, { status: 403, headers: { Vary: 'Origin' } });
    }
    const response = path.startsWith('/api/sync/v1/files')
      ? env.APKG_FILES ? await syncPackages(request, env.APKG_FILES, trustedOrigin) : json({ code: 'file_sync_unavailable' }, 503)
      : env.DB ? await syncProgress(request, env.DB, trustedOrigin) : json({ code: 'sync_unavailable' }, 503);
    response.headers.set('Vary', 'Origin');
    if (crossOrigin) response.headers.set('Access-Control-Allow-Origin', trustedOrigin);
    return response;
  }

  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/sync/')) return api(request, env, url.pathname);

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
