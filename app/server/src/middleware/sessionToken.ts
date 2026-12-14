import type { RequestHandler } from 'express';
import type { AppContext } from '../lib/context';
import { SessionTokenError, verifySessionToken } from '../lib/sessionToken';

/**
 * Guards every /api route except OAuth and webhooks.
 *
 * - Bad/expired token → 401 + `X-Shopify-Retry-Invalid-Session-Request: 1`, which tells
 *   App Bridge's fetch to fetch a fresh token and retry once.
 * - Valid token for a shop that is not installed (or was uninstalled) → 401 +
 *   `X-Shopify-API-Request-Failure-Reauthorize-Url`, so the frontend can send the
 *   merchant through OAuth again.
 */
export function sessionTokenAuth(ctx: AppContext): RequestHandler {
  return async (req, res, next) => {
    // Already authenticated by the local dev preview (never mounted in production).
    if (res.locals.auth) {
      next();
      return;
    }
    const match = /^Bearer (.+)$/.exec(req.get('authorization') ?? '');
    if (!match?.[1]) {
      res.setHeader('X-Shopify-Retry-Invalid-Session-Request', '1');
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Missing session token.' } });
      return;
    }

    let verified;
    try {
      verified = verifySessionToken(match[1], {
        apiKey: ctx.config.apiKey,
        apiSecret: ctx.config.apiSecret,
        now: ctx.now(),
      });
    } catch (error) {
      if (!(error instanceof SessionTokenError)) throw error;
      req.log.warn({ reason: error.message }, 'session token rejected');
      res.setHeader('X-Shopify-Retry-Invalid-Session-Request', '1');
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid session token.' } });
      return;
    }

    const shop = await ctx.shops.findInstalledByDomain(verified.shopDomain);
    // Not installed, installed before the app asked for more access (a new scope in
    // shopify.app.toml), or Shopify revoked the stored grant (tokenService cleared it):
    // in each case the code grant runs again.
    const granted = new Set((shop?.scopes ?? '').split(',').map((s) => s.trim()));
    const missingScopes = shop ? ctx.config.scopes.filter((s) => !granted.has(s)) : [];
    if (!shop || !shop.accessTokenEnc || missingScopes.length > 0) {
      const url = `${ctx.config.appUrl}/api/auth?shop=${encodeURIComponent(verified.shopDomain)}`;
      res.setHeader('X-Shopify-API-Request-Failure-Reauthorize', '1');
      res.setHeader('X-Shopify-API-Request-Failure-Reauthorize-Url', url);
      const message = !shop
        ? 'App is not installed on this shop.'
        : missingScopes.length > 0
          ? `The app needs updated access (${missingScopes.join(', ')}).`
          : 'The connection to Shopify expired; reconnecting.';
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message } });
      return;
    }

    res.locals.auth = {
      shopId: shop.id,
      shopDomain: shop.shopDomain,
      userId: verified.userId,
      scope: ctx.scopeFor(shop.id),
    };
    req.log = req.log.child({ shop: shop.shopDomain });
    next();
  };
}
