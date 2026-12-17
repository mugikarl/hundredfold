import { createHmac } from 'node:crypto';
import { parseConfig } from '../../../src/config';
import { createApp } from '../../../src/app';
import { createContext, type AppContext } from '../../../src/lib/context';
import { createLogger } from '../../../src/lib/logger';
import { signSessionToken } from '../../../src/lib/sessionToken';
import {
  TokenRevokedError,
  type OAuthClient,
  type TokenSet,
} from '../../../src/services/oauthClient';
import { createRecomputeQueue } from '../../../src/services/recomputeQueue';
import { fakeAdmin } from './fakeAdmin';

export const TEST_API_KEY = 'test-client-id';
export const TEST_API_SECRET = 'test-client-secret';
export const TEST_APP_URL = 'https://drop-planner.test';
/** What the test app requires, and what test shops are granted unless a test says otherwise. */
export const TEST_SCOPES = 'read_products,read_inventory,read_orders';

export const testConfig = () =>
  parseConfig({
    NODE_ENV: 'test',
    SHOPIFY_API_KEY: TEST_API_KEY,
    SHOPIFY_API_SECRET: TEST_API_SECRET,
    SCOPES: TEST_SCOPES,
    HOST: TEST_APP_URL,
    DATABASE_URL: process.env.DATABASE_URL,
    TOKEN_ENCRYPTION_KEY: process.env.TOKEN_ENCRYPTION_KEY,
    COOKIE_SECRET: 'integration-test-cookie-secret',
    LOG_LEVEL: 'silent',
    SCHEDULER_ENABLED: 'false',
  });

export interface FakeOAuth extends OAuthClient {
  calls: { shop: string; code: string }[];
  refreshCalls: { shop: string; refreshToken: string }[];
  migrateCalls: { shop: string; legacyToken: string }[];
  scope: string;
  /** Set to make refresh/migration fail the way Shopify does for a revoked grant. */
  revoked: boolean;
}

const HOUR_MS = 60 * 60 * 1000;

export function fakeOAuth(now: () => Date = () => new Date()): FakeOAuth {
  let issued = 0;
  const tokenSet = (prefix: string): TokenSet => {
    issued += 1;
    return {
      accessToken: `shpat_${prefix}_${issued}`,
      scope: fake.scope,
      expiresAt: new Date(now().getTime() + HOUR_MS),
      refreshToken: `shprt_${prefix}_${issued}`,
      refreshTokenExpiresAt: new Date(now().getTime() + 90 * 24 * HOUR_MS),
    };
  };
  const fake: FakeOAuth = {
    calls: [],
    refreshCalls: [],
    migrateCalls: [],
    scope: TEST_SCOPES,
    revoked: false,
    exchangeCode(shop, code) {
      fake.calls.push({ shop, code });
      return Promise.resolve({ ...tokenSet('test'), accessToken: `shpat_test_${code}` });
    },
    refresh(shop, refreshToken) {
      fake.refreshCalls.push({ shop, refreshToken });
      if (fake.revoked) return Promise.reject(new TokenRevokedError('revoked'));
      return Promise.resolve(tokenSet('refreshed'));
    },
    migrateLegacyToken(shop, legacyToken) {
      fake.migrateCalls.push({ shop, legacyToken });
      if (fake.revoked) return Promise.reject(new TokenRevokedError('revoked'));
      return Promise.resolve(tokenSet('migrated'));
    },
  };
  return fake;
}

export function buildTestApp(overrides: Partial<AppContext> = {}) {
  const config = testConfig();
  const ctx = createContext(config, {
    logger: createLogger('silent', false),
    // Never reach the real Admin API from tests.
    adminApi: fakeAdmin().factory,
    ...overrides,
  });
  // Long enough that a queued recalculation only runs when a test flushes it.
  ctx.recomputeQueue = createRecomputeQueue(ctx, { delayMs: 60_000 });
  return { ctx, app: createApp(ctx) };
}

/** A session token as App Bridge would mint it for `shopDomain`. */
export function sessionTokenFor(
  shopDomain: string,
  overrides: { sub?: string; secret?: string } = {},
): string {
  const now = Math.floor(Date.now() / 1000);
  return signSessionToken(
    {
      iss: `https://${shopDomain}/admin`,
      dest: `https://${shopDomain}`,
      aud: TEST_API_KEY,
      sub: overrides.sub ?? '7001',
      exp: now + 60,
      nbf: now - 1,
      iat: now - 1,
    },
    overrides.secret ?? TEST_API_SECRET,
  );
}

/**
 * Signs an OAuth callback query the way Shopify does: HMAC-SHA256 (hex) over the
 * URL-encoded query string with keys sorted and `hmac` removed.
 */
export function signedCallbackQuery(params: Record<string, string>): string {
  const sorted = new URLSearchParams();
  for (const key of Object.keys(params).sort()) sorted.append(key, params[key] ?? '');
  const message = sorted.toString().replace(/\+/g, '%20');
  const hmac = createHmac('sha256', TEST_API_SECRET).update(message).digest('hex');
  return new URLSearchParams({ ...params, hmac }).toString();
}
