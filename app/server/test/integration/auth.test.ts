import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDb, schema } from '../../src/db/client';
import { offlineSessionId } from '../../src/db/sessionStorage';
import { buildTestApp, fakeOAuth, signedCallbackQuery, TEST_API_KEY } from './helpers/app';
import { fakeAdmin, loadCsvCatalog } from './helpers/fakeAdmin';
import { resetData } from './helpers/db';

const SHOP = 'hundredfold-yzyjaqrc.myshopify.com';
const HOST = Buffer.from('admin.shopify.com/store/hundredfold-yzyjaqrc').toString('base64');

beforeEach(resetData);
afterAll(closeDb);

/** Runs step 1–3 and returns the state + cookie the callback needs. */
async function beginAuth(app: ReturnType<typeof buildTestApp>['app']) {
  const res = await request(app).get(`/api/auth?shop=${SHOP}`);
  expect(res.status).toBe(302);
  const location = new URL(res.headers.location ?? '');
  const cookies = res.headers['set-cookie'] as unknown as string[];
  return {
    location,
    state: location.searchParams.get('state') ?? '',
    cookie: cookies[0]?.split(';')[0] ?? '',
  };
}

function callback(state: string, overrides: Record<string, string> = {}) {
  return signedCallbackQuery({
    code: 'abc123',
    host: HOST,
    shop: SHOP,
    state,
    timestamp: String(Math.floor(Date.now() / 1000)),
    ...overrides,
  });
}

describe('GET /api/auth', () => {
  it('redirects to the shop’s authorize page with scopes, callback and state', async () => {
    const { app } = buildTestApp();
    const { location, cookie } = await beginAuth(app);
    expect(location.origin + location.pathname).toBe(`https://${SHOP}/admin/oauth/authorize`);
    expect(location.searchParams.get('client_id')).toBe(TEST_API_KEY);
    expect(location.searchParams.get('scope')).toBe('read_products,read_inventory,read_orders');
    expect(location.searchParams.get('redirect_uri')).toBe(
      'https://drop-planner.test/api/auth/callback',
    );
    expect(location.searchParams.get('state')).toMatch(/^[a-f0-9]{32}$/);
    expect(location.searchParams.has('grant_options[]')).toBe(false); // offline token
    expect(cookie).toMatch(/^dp_oauth_state=/);
  });

  it('rejects a shop that is not a myshopify domain', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/auth?shop=evil.example.com');
    expect(res.status).toBe(400);
    expect(res.type).toBe('text/html');
  });

  it('breaks out of the admin iframe before redirecting', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get(`/api/auth?shop=${SHOP}`).set('Sec-Fetch-Dest', 'iframe');
    expect(res.status).toBe(200);
    expect(res.text).toContain('app-bridge.js');
    expect(res.text).toContain(`open("https://drop-planner.test/api/auth?shop=${SHOP}", '_top')`);
  });
});

describe('GET /api/auth/callback', () => {
  it('verifies, exchanges the code, stores the encrypted token and lands in the admin', async () => {
    const oauth = fakeOAuth();
    const admin = fakeAdmin(loadCsvCatalog());
    const { app, ctx } = buildTestApp({ oauth, adminApi: admin.factory });
    const { state, cookie } = await beginAuth(app);

    const res = await request(app)
      .get(`/api/auth/callback?${callback(state)}`)
      .set('Cookie', cookie);

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(
      `https://admin.shopify.com/store/hundredfold-yzyjaqrc/apps/${TEST_API_KEY}`,
    );
    expect(oauth.calls).toEqual([{ shop: SHOP, code: 'abc123' }]);

    const shop = await ctx.shops.findInstalledByDomain(SHOP);
    expect(shop?.accessTokenEnc).toMatch(/^v1:/);
    expect(shop?.accessTokenEnc).not.toContain('shpat_test_abc123');
    expect(ctx.cipher.decrypt(shop?.accessTokenEnc ?? '')).toBe('shpat_test_abc123');
    // An expiring token: its expiry and the encrypted refresh token are stored with it.
    expect(shop?.accessTokenExpiresAt).toBeInstanceOf(Date);
    expect(shop?.refreshTokenEnc).toMatch(/^v1:/);
    expect(ctx.cipher.decrypt(shop?.refreshTokenEnc ?? '')).toMatch(/^shprt_/);

    const session = await ctx.sessionStorage.loadSession(offlineSessionId(SHOP));
    expect(session?.accessToken).toBe('shpat_test_abc123');
    expect(session?.isOnline).toBe(false);

    const scope = ctx.scopeFor(shop?.id ?? 0);
    expect(await scope.settings.find()).not.toBeNull();
    const log = await scope.activity.list({ limit: 10 });
    expect(log.items.map((e) => e.action)).toEqual([
      'scores.recalculated',
      'catalog.synced',
      'app.installed',
    ]);

    // Post-install: the operational webhooks point at this app, and the catalog is in.
    expect([...admin.subscriptions.entries()].map(([topic, s]) => [topic, s.uri])).toEqual([
      ['ORDERS_CREATE', 'https://drop-planner.test/api/webhooks/orders-create'],
      ['INVENTORY_LEVELS_UPDATE', 'https://drop-planner.test/api/webhooks/inventory-levels-update'],
      ['PRODUCTS_CREATE', 'https://drop-planner.test/api/webhooks/products-create'],
      ['PRODUCTS_UPDATE', 'https://drop-planner.test/api/webhooks/products-update'],
      ['PRODUCTS_DELETE', 'https://drop-planner.test/api/webhooks/products-delete'],
      ['APP_UNINSTALLED', 'https://drop-planner.test/api/webhooks/app-uninstalled'],
    ]);
    expect(await scope.catalog.countProducts()).toBe(29);
    expect((await ctx.shops.findByDomain(SHOP))?.lastSyncedAt).toBeInstanceOf(Date);
  });

  it('a failing post-install step is logged but does not undo the install', async () => {
    const admin = fakeAdmin();
    admin.failWith = new Error('Shopify is down');
    const { app, ctx } = buildTestApp({ oauth: fakeOAuth(), adminApi: admin.factory });
    const { state, cookie } = await beginAuth(app);
    const res = await request(app)
      .get(`/api/auth/callback?${callback(state)}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(302);
    const shop = await ctx.shops.findInstalledByDomain(SHOP);
    const actions = (await ctx.scopeFor(shop?.id ?? 0).activity.list({ limit: 10 })).items.map(
      (e) => e.action,
    );
    expect(actions).toEqual(['catalog.sync.failed', 'webhooks.register.failed', 'app.installed']);
  });

  it('rejects a bad HMAC without calling Shopify', async () => {
    const oauth = fakeOAuth();
    const { app } = buildTestApp({ oauth });
    const { state, cookie } = await beginAuth(app);
    const tampered = callback(state).replace('code=abc123', 'code=evil');
    const res = await request(app).get(`/api/auth/callback?${tampered}`).set('Cookie', cookie);
    expect(res.status).toBe(401);
    expect(oauth.calls).toEqual([]);
  });

  it('rejects a stale timestamp (replay)', async () => {
    const oauth = fakeOAuth();
    const { app } = buildTestApp({ oauth });
    const { state, cookie } = await beginAuth(app);
    const stale = callback(state, { timestamp: String(Math.floor(Date.now() / 1000) - 3600) });
    expect(
      (await request(app).get(`/api/auth/callback?${stale}`).set('Cookie', cookie)).status,
    ).toBe(401);
    expect(oauth.calls).toEqual([]);
  });

  it('rejects a state that does not match the cookie (CSRF)', async () => {
    const oauth = fakeOAuth();
    const { app } = buildTestApp({ oauth });
    const { cookie } = await beginAuth(app);
    const res = await request(app)
      .get(`/api/auth/callback?${callback('f'.repeat(32))}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(401);
    expect(oauth.calls).toEqual([]);
  });

  it('rejects a callback with no state cookie at all', async () => {
    const oauth = fakeOAuth();
    const { app } = buildTestApp({ oauth });
    const { state } = await beginAuth(app);
    expect((await request(app).get(`/api/auth/callback?${callback(state)}`)).status).toBe(401);
  });

  it('rejects a state cookie issued for another shop', async () => {
    const { app } = buildTestApp({ oauth: fakeOAuth() });
    const { state, cookie } = await beginAuth(app);
    const other = callback(state, { shop: 'other-shop.myshopify.com' });
    expect(
      (await request(app).get(`/api/auth/callback?${other}`).set('Cookie', cookie)).status,
    ).toBe(401);
  });

  it('refuses an install that did not grant every required scope', async () => {
    const oauth = fakeOAuth();
    oauth.scope = 'read_products';
    const { app, ctx } = buildTestApp({ oauth });
    const { state, cookie } = await beginAuth(app);
    const res = await request(app)
      .get(`/api/auth/callback?${callback(state)}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(403);
    expect(res.text).toContain('read_inventory, read_orders');
    expect(await ctx.shops.findByDomain(SHOP)).toBeNull();
  });

  it('ignores a host param that is not a Shopify admin URL (no open redirect)', async () => {
    const { app } = buildTestApp({ oauth: fakeOAuth() });
    const { state, cookie } = await beginAuth(app);
    const evilHost = Buffer.from('evil.example.com/phish').toString('base64');
    const res = await request(app)
      .get(`/api/auth/callback?${callback(state, { host: evilHost })}`)
      .set('Cookie', cookie);
    expect(res.headers.location).toBe(`https://${SHOP}/admin/apps/${TEST_API_KEY}`);
  });

  it('a reinstall reuses the shop row, swaps the token and keeps settings', async () => {
    const { app, ctx } = buildTestApp({ oauth: fakeOAuth() });
    const first = await beginAuth(app);
    await request(app)
      .get(`/api/auth/callback?${callback(first.state)}`)
      .set('Cookie', first.cookie);
    const shop = await ctx.shops.findByDomain(SHOP);
    await ctx.shops.markUninstalled(shop?.id ?? 0, new Date());
    expect(await ctx.sessionStorage.loadSession(offlineSessionId(SHOP))).toBeUndefined();

    const second = await beginAuth(app);
    await request(app)
      .get(`/api/auth/callback?${callback(second.state, { code: 'second' })}`)
      .set('Cookie', second.cookie);

    const again = await ctx.shops.findInstalledByDomain(SHOP);
    expect(again?.id).toBe(shop?.id);
    expect((await ctx.sessionStorage.loadSession(offlineSessionId(SHOP)))?.accessToken).toBe(
      'shpat_test_second',
    );
    const actions = (await ctx.scopeFor(again?.id ?? 0).activity.list({ limit: 10 })).items.map(
      (e) => e.action,
    );
    expect(actions.filter((a) => /^(app|catalog)\./.test(a))).toEqual([
      'catalog.synced',
      'app.reinstalled',
      'catalog.synced',
      'app.installed',
    ]);
    expect(await getDb().select().from(schema.shopSettings)).toHaveLength(1);
  });

  it('signing in again is not a reinstall: no sync, stock and install date kept', async () => {
    const admin = fakeAdmin(loadCsvCatalog());
    const { app, ctx } = buildTestApp({ oauth: fakeOAuth(), adminApi: admin.factory });
    const signIn = async (code: string) => {
      const { state, cookie } = await beginAuth(app);
      await request(app)
        .get(`/api/auth/callback?${callback(state, { code })}`)
        .set('Cookie', cookie);
    };
    await signIn('first');
    const before = await ctx.shops.findByDomain(SHOP);
    const shopId = before?.id ?? 0;
    await getDb().update(schema.variants).set({ availableQty: 3, seedOverride: true });
    // A refused refresh token clears the grant but leaves the shop installed.
    await ctx.shops.clearTokens(shopId);
    admin.calls.length = 0;

    await signIn('second');

    expect(admin.calls.map((c) => c.operation)).not.toContain('SyncProducts');
    expect(admin.calls.map((c) => c.operation)).toContain('WebhookSubscriptions');
    const [latest] = (await ctx.scopeFor(shopId).activity.list({ limit: 1 })).items;
    expect(latest?.action).toBe('app.reauthorized');
    const stock = await getDb().select().from(schema.variants);
    expect(stock.every((v) => v.availableQty === 3)).toBe(true);
    const after = await ctx.shops.findByDomain(SHOP);
    expect(after?.installedAt).toEqual(before?.installedAt);
    expect(ctx.cipher.decrypt(after?.accessTokenEnc ?? '')).toBe('shpat_test_second');
  });

  it('accepts a grant where write access stands in for read access', async () => {
    const oauth = fakeOAuth();
    oauth.scope = 'read_products,write_inventory,read_orders';
    const { app } = buildTestApp({ oauth });
    const { state, cookie } = await beginAuth(app);
    const res = await request(app)
      .get(`/api/auth/callback?${callback(state)}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(302);
  });
});
