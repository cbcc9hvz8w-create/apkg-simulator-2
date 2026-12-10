import { appUrl, syncOrigin } from '../sync/locations.mjs';

export const canonicalAppUrl = import.meta.env.VITE_APKG_APP_URL || appUrl;
const backend = import.meta.env.VITE_APKG_SYNC_ORIGIN || syncOrigin;
const canonical = new URL(canonicalAppUrl);
const atCanonicalApp = location.origin === canonical.origin && location.pathname.startsWith(canonical.pathname);
const siteShell = document.querySelector('meta[name="apkg-cloud-sync"][content="enabled"]');

export const apiBase = atCanonicalApp ? backend + '/api/sync/v1' : siteShell ? '/api/sync/v1' : undefined;
export const isFormerSyncApp = Boolean(siteShell && location.origin === backend && !atCanonicalApp);
