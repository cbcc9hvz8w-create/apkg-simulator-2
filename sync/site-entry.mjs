import assets from 'virtual:apkg-static-assets';
import { createSyncSite } from './site-worker.mjs';

export default createSyncSite(new Map(assets));
