import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, type ErrorRequestHandler, type Request } from 'express';
import { z } from 'zod';
import type { AppContext } from '../lib/context';
import { AppError } from '../lib/errors';
import { completeInstall } from '../services/installService';

/**
 * OAuth 2.0 authorization code grant, written out step by step.
 *
 *   1. GET /api/auth?shop=…        validate the shop domain; if we are inside the admin
 *                                   iframe, break out to the top window first
 *   2.                              create a random `state`, keep it in a signed,
 *                                   HttpOnly cookie bound to the shop
 *   3.                              302 → https://{shop}/admin/oauth/authorize
 *   4. GET /api/auth/callback       verify Shopify's HMAC over the query, the shop
 *                                   domain, and that `state` matches the cookie
 *   5.                              POST the code to /admin/oauth/access_token for an
 *                                   expiring offline token + refresh token
 *                                   (services/oauthClient.ts; renewed by tokenService.ts)
 *   6.                              persist the install (services/installService.ts)
 *   7.                              302 → the app inside Shopify admin
 */
const STATE_COOKIE = 'dp_oauth_state';
const STATE_TTL_MS = 10 * 60 * 1000;

const callbackQuery = z.object({
  code: z.string().min(1),
  hmac: z.string().min(1),
  shop: z.string().min(1),
  state: z.string().min(1),
  timestamp: z.string().min(1),
  host: z.string().optional(),
});

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** The `host` param is base64("admin.shopify.com/store/<name>"); only trust that shape. */
function embeddedAppUrl(host: string | undefined, shop: string, apiKey: string): string {
  if (host) {
    const decoded = Buffer.from(host, 'base64').toString('utf8');
    if (/^admin\.shopify\.com\/store\/[a-z0-9][a-z0-9-]*$/i.test(decoded)) {
      return `https://${decoded}/apps/${apiKey}`;
    }
  }
  return `https://${shop}/admin/apps/${apiKey}`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Shopify's authorize page refuses to render inside an iframe. When OAuth starts from
 * the embedded app, this page uses App Bridge to reload /api/auth in the top window.
 */
function exitIframePage(apiKey: string, target: string): string {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="shopify-api-key" content="${escapeHtml(apiKey)}">
<script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script></head>
<body><script>open(${JSON.stringify(target).replace(/</g, '\\u003c')}, '_top');</script></body></html>`;
}

function errorPage(message: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Drop Planner</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#303030}</style>
</head><body><h1>Drop Planner could not finish connecting</h1><p>${escapeHtml(message)}</p>
<p>Open the app again from your Shopify admin to retry.</p></body></html>`;
}

function isEmbeddedRequest(req: Request): boolean {
  return req.get('sec-fetch-dest') === 'iframe' || req.query.embedded === '1';
}

export function authRouter(ctx: AppContext): Router {
  const router = Router();
  const secure = new URL(ctx.config.appUrl).protocol === 'https:';

  // Steps 1–3
  router.get('/', (req, res) => {
    const shop = ctx.shopify.utils.sanitizeShop(
      typeof req.query.shop === 'string' ? req.query.shop : '',
    );
    if (!shop) throw new AppError('VALIDATION_FAILED', 'Missing or invalid shop domain.');

    if (isEmbeddedRequest(req)) {
      const target = `${ctx.config.appUrl}/api/auth?shop=${encodeURIComponent(shop)}`;
      res.type('html').send(exitIframePage(ctx.config.apiKey, target));
      return;
    }

    const state = randomBytes(16).toString('hex');
    res.cookie(STATE_COOKIE, `${state}:${shop}`, {
      signed: true,
      httpOnly: true,
      secure,
      // Lax is enough: Shopify returns to the callback with a top-level GET navigation.
      sameSite: 'lax',
      maxAge: STATE_TTL_MS,
      path: '/api/auth',
    });

    const authorize = new URL(`https://${shop}/admin/oauth/authorize`);
    authorize.searchParams.set('client_id', ctx.config.apiKey);
    authorize.searchParams.set('scope', ctx.config.scopes.join(','));
    authorize.searchParams.set('redirect_uri', `${ctx.config.appUrl}/api/auth/callback`);
    authorize.searchParams.set('state', state);
    // No grant_options[]=per-user → an offline token that outlives staff sessions,
    // which the scheduler and webhooks need.
    req.log.info({ shop }, 'oauth: redirecting to authorize');
    res.redirect(authorize.toString());
  });

  // Steps 4–7
  router.get('/callback', async (req, res) => {
    const query = callbackQuery.parse(req.query);

    // 4a. HMAC over every query param except `hmac`, signed with the client secret.
    //     validateHmac also rejects stale timestamps (replay protection).
    const params = new URL(req.originalUrl, ctx.config.appUrl).searchParams;
    const hmacValid = await ctx.shopify.utils.validateHmac(params).catch(() => false);
    if (!hmacValid) throw new AppError('UNAUTHORIZED', 'The request signature did not verify.');

    // 4b. Shop domain shape.
    const shop = ctx.shopify.utils.sanitizeShop(query.shop);
    if (!shop) throw new AppError('VALIDATION_FAILED', 'Invalid shop domain.');

    // 4c. State: must match the signed cookie we set in step 2, for the same shop.
    const cookie = (req.signedCookies as Record<string, unknown>)[STATE_COOKIE];
    res.clearCookie(STATE_COOKIE, { path: '/api/auth' });
    const expected = typeof cookie === 'string' ? cookie : '';
    if (!safeEqual(expected, `${query.state}:${shop}`)) {
      throw new AppError(
        'UNAUTHORIZED',
        'The sign-in link expired or was opened in another browser.',
      );
    }

    // 5. Code → expiring offline access token and its refresh token.
    const tokens = await ctx.oauth.exchangeCode(shop, query.code);
    const granted = new Set(tokens.scope.split(',').map((s) => s.trim()));
    const missing = ctx.config.scopes.filter((s) => !granted.has(s));
    if (missing.length > 0) {
      throw new AppError('FORBIDDEN', `Missing required access: ${missing.join(', ')}.`);
    }

    // 6. Persist.
    const { shop: installed, reinstalled } = await completeInstall(ctx, {
      shopDomain: shop,
      tokens,
    });
    req.log.info({ shop, shopId: installed.id, reinstalled }, 'oauth: installed');

    // 7. Into the admin.
    res.redirect(embeddedAppUrl(query.host, shop, ctx.config.apiKey));
  });

  // The OAuth pages are seen by merchants in the browser, so errors render as HTML.
  const htmlErrors: ErrorRequestHandler = (error: unknown, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const known = error instanceof AppError;
    if (!known) req.log.error({ err: error }, 'oauth: unexpected failure');
    const status = known ? error.status : error instanceof z.ZodError ? 400 : 500;
    res
      .status(status === 422 ? 400 : status)
      .type('html')
      .send(errorPage(known ? error.message : 'An unexpected error occurred.'));
  };
  router.use(htmlErrors);

  return router;
}
