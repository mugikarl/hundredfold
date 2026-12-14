import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { ApiErrorBody } from '@drop-planner/shared';
import { closeDb, getDb, schema } from '../../src/db/client';
import { createTokenCipher } from '../../src/lib/crypto';
import { createLogger } from '../../src/lib/logger';
import { shopsRepository } from '../../src/db/shops';
import { createAccessTokenProvider, REFRESH_MARGIN_MS } from '../../src/services/tokenService';
import { TokenRevokedError } from '../../src/services/oauthClient';
import { buildTestApp, fakeOAuth, sessionTokenFor } from './helpers/app';
import { resetData } from './helpers/db';
import { eq } from 'drizzle-orm';

beforeEach(resetData);
afterAll(closeDb);

const SHOP = 'tokens.myshopify.com';
const NOW = new Date('2026-12-14T09:00:00Z');
const HOUR_MS = 60 * 60 * 1000;

const cipher = createTokenCipher(process.env.TOKEN_ENCRYPTION_KEY ?? '');

/** An installed shop whose access token expires at `expiresAt` (null = legacy token). */
async function installShop(expiresAt: Date | null) {
  const shops = shopsRepository(getDb());
  await getDb()
    .insert(schema.shops)
    .values({
      shopDomain: SHOP,
      accessTokenEnc: cipher.encrypt('shpat_current'),
      accessTokenExpiresAt: expiresAt,
      refreshTokenEnc: expiresAt ? cipher.encrypt('shprt_current') : null,
      refreshTokenExpiresAt: expiresAt ? new Date(NOW.getTime() + 90 * 24 * HOUR_MS) : null,
      scopes: 'read_products,read_inventory,read_orders',
      installedAt: NOW,
    });
  return shops;
}

function provider(oauth = fakeOAuth(() => NOW)) {
  const shops = shopsRepository(getDb());
  const accessToken = createAccessTokenProvider({
    shops,
    cipher,
    oauth,
    logger: createLogger('silent', false),
    now: () => NOW,
  });
  return { accessToken, oauth, shops };
}

describe('access token provider', () => {
  it('uses a token that is still comfortably valid', async () => {
    await installShop(new Date(NOW.getTime() + HOUR_MS));
    const { accessToken, oauth } = provider();
    expect(await accessToken(SHOP)).toBe('shpat_current');
    expect(oauth.refreshCalls).toEqual([]);
  });

  it('refreshes a token about to expire and stores the rotated pair', async () => {
    await installShop(new Date(NOW.getTime() + REFRESH_MARGIN_MS - 1000));
    const { accessToken, oauth, shops } = provider();

    const token = await accessToken(SHOP);

    expect(oauth.refreshCalls).toEqual([{ shop: SHOP, refreshToken: 'shprt_current' }]);
    expect(token).toBe('shpat_refreshed_1');
    const row = await shops.findByDomain(SHOP);
    expect(cipher.decrypt(row?.accessTokenEnc ?? '')).toBe('shpat_refreshed_1');
    expect(cipher.decrypt(row?.refreshTokenEnc ?? '')).toBe('shprt_refreshed_1');
    expect(row?.accessTokenExpiresAt?.getTime()).toBe(NOW.getTime() + HOUR_MS);
  });

  it('migrates a legacy non-expiring token once, without a reinstall', async () => {
    await installShop(null);
    const { accessToken, oauth } = provider();

    expect(await accessToken(SHOP)).toBe('shpat_migrated_1');
    expect(oauth.migrateCalls).toEqual([{ shop: SHOP, legacyToken: 'shpat_current' }]);
    // The migrated token is good for an hour: the next call uses it as is.
    expect(await accessToken(SHOP)).toBe('shpat_migrated_1');
    expect(oauth.migrateCalls).toHaveLength(1);
  });

  it('runs one refresh for concurrent callers (a second would retire the first pair)', async () => {
    await installShop(new Date(NOW.getTime() - 1000));
    const { accessToken, oauth } = provider();

    const tokens = await Promise.all([accessToken(SHOP), accessToken(SHOP), accessToken(SHOP)]);

    expect(new Set(tokens)).toEqual(new Set(['shpat_refreshed_1']));
    expect(oauth.refreshCalls).toHaveLength(1);
  });

  it('clears a revoked grant so the next admin request reconnects through OAuth', async () => {
    await installShop(new Date(NOW.getTime() - 1000));
    const oauth = fakeOAuth(() => NOW);
    oauth.revoked = true;
    const { accessToken, shops } = provider(oauth);

    await expect(accessToken(SHOP)).rejects.toBeInstanceOf(TokenRevokedError);
    const row = await shops.findByDomain(SHOP);
    expect(row).toMatchObject({ accessTokenEnc: null, refreshTokenEnc: null });

    const { app } = buildTestApp();
    const res = await request(app)
      .get('/api/session')
      .set('Authorization', `Bearer ${sessionTokenFor(SHOP)}`);
    expect(res.status).toBe(401);
    expect(res.headers['x-shopify-api-request-failure-reauthorize-url']).toBe(
      `https://drop-planner.test/api/auth?shop=${SHOP}`,
    );
    expect((res.body as ApiErrorBody).error.message).toMatch(/reconnecting/);
  });

  it('keeps the stored pair when Shopify fails for a transient reason', async () => {
    await installShop(new Date(NOW.getTime() - 1000));
    const oauth = fakeOAuth(() => NOW);
    oauth.refresh = () => Promise.reject(new Error('socket hang up'));
    const { accessToken } = provider(oauth);

    await expect(accessToken(SHOP)).rejects.toThrow('socket hang up');
    const [row] = await getDb()
      .select()
      .from(schema.shops)
      .where(eq(schema.shops.shopDomain, SHOP));
    expect(cipher.decrypt(row?.refreshTokenEnc ?? '')).toBe('shprt_current');
  });
});
