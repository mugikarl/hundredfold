import type { ShopifyGlobal } from '@shopify/app-bridge-types';

/** Where the UI is running. Decided once at load; none of it changes while the app is open. */

export const isEmbedded = window.top !== window.self;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/**
 * Local dev preview (see server/src/middleware/devPreview.ts): a Vite dev build, started
 * with VITE_DEV_PREVIEW=1, opened directly on localhost. A production build compiles
 * this to `false` (import.meta.env.DEV), so the preview path does not exist there.
 */
export const isDevPreview =
  import.meta.env.DEV &&
  import.meta.env.VITE_DEV_PREVIEW === '1' &&
  !isEmbedded &&
  LOCAL_HOSTS.has(location.hostname);

/** App Bridge, when the page runs inside the Shopify admin; null in the dev preview. */
export function appBridge(): ShopifyGlobal | null {
  return typeof shopify === 'undefined' || isDevPreview ? null : shopify;
}
