import type { Request, RequestHandler } from 'express';
import type { AppContext } from '../lib/context';

/**
 * DEV PREVIEW: lets the UI run in a local browser tab against seeded data, before the
 * app exists in the Dev Dashboard (and for auditing screens without the admin around
 * them). It stands in for the session token, so it is fenced in on every side:
 *
 *   - config: only with DEV_PREVIEW_SHOP set, and refused when NODE_ENV=production;
 *   - mounting: app.ts adds this middleware only when that setting is present;
 *   - request: an explicit header, no Authorization header, a loopback socket, a
 *     localhost Host header, and none of the headers a tunnel or proxy adds. Traffic
 *     through the `shopify app dev` tunnel therefore never qualifies, even though Vite
 *     forwards it from 127.0.0.1;
 *   - shop: only the configured shop, and only if it exists locally.
 *
 * Anything that does not qualify falls through to normal session-token auth.
 */
export const PREVIEW_HEADER = 'x-drop-planner-preview';
export const PREVIEW_USER_ID = 'dev-preview';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const PROXY_HEADERS = [
  'x-forwarded-for',
  'x-forwarded-host',
  'forwarded',
  'cf-connecting-ip',
  'x-real-ip',
];

export function isLocalPreviewRequest(req: Request): boolean {
  if (req.get(PREVIEW_HEADER) !== '1' || req.get('authorization')) return false;
  if (!LOOPBACK.has(req.socket.remoteAddress ?? '')) return false;
  const hostname = (req.get('host') ?? '').replace(/:\d+$/, '');
  if (!LOCAL_HOSTNAMES.has(hostname)) return false;
  return PROXY_HEADERS.every((h) => req.get(h) === undefined);
}

export function devPreviewAuth(ctx: AppContext): RequestHandler {
  const shopDomain = ctx.config.devPreviewShop;
  return async (req, res, next) => {
    if (!shopDomain || !isLocalPreviewRequest(req)) {
      next();
      return;
    }
    const shop = await ctx.shops.findInstalledByDomain(shopDomain);
    if (!shop) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: `Dev preview shop ${shopDomain} is not in the database. Run npm run db:seed -- --shop ${shopDomain}.`,
        },
      });
      return;
    }
    res.locals.auth = {
      shopId: shop.id,
      shopDomain: shop.shopDomain,
      userId: PREVIEW_USER_ID,
      scope: ctx.scopeFor(shop.id),
    };
    req.log = req.log.child({ shop: shop.shopDomain, devPreview: true });
    next();
  };
}
