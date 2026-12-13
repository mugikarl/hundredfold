import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { ApiErrorBody, ApiSuccess, SessionInfo } from '@drop-planner/shared';
import { parseConfig } from '../../src/config';
import { closeDb } from '../../src/db/client';
import { buildTestApp, sessionTokenFor, testConfig, TEST_API_KEY } from './helpers/app';
import { createShop, resetData } from './helpers/db';

const SHOP = 'preview-shop.myshopify.com';
const preview = (overrides: Partial<ReturnType<typeof testConfig>> = {}) =>
  buildTestApp({ config: { ...testConfig(), devPreviewShop: SHOP, ...overrides } });

beforeEach(async () => {
  await resetData();
  await createShop(SHOP);
});
afterAll(closeDb);

const session = (app: ReturnType<typeof preview>['app']) =>
  request(app).get('/api/session').set('Host', '127.0.0.1:5173').set('X-Drop-Planner-Preview', '1');

describe('dev preview (local only, never in production)', () => {
  it('acts as the configured shop for a local request with the preview header', async () => {
    const res = await session(preview().app);
    expect(res.status).toBe(200);
    expect((res.body as ApiSuccess<SessionInfo>).data).toMatchObject({
      shopDomain: SHOP,
      staffUserId: 'dev-preview',
      devPreview: true,
    });
  });

  it('is off unless DEV_PREVIEW_SHOP is set', async () => {
    expect((await session(buildTestApp().app)).status).toBe(401);
  });

  it('ignores requests that came through a tunnel or proxy', async () => {
    const { app } = preview();
    expect((await session(app).set('X-Forwarded-For', '203.0.113.9')).status).toBe(401);
    expect((await session(app).set('CF-Connecting-IP', '203.0.113.9')).status).toBe(401);
    expect((await session(app).set('Host', 'abc.trycloudflare.com')).status).toBe(401);
  });

  it('needs the explicit header, and a real session token still takes precedence', async () => {
    const { app } = preview();
    expect((await request(app).get('/api/session').set('Host', 'localhost:5173')).status).toBe(401);
    await createShop('real.myshopify.com');
    const res = await session(app).set(
      'Authorization',
      `Bearer ${sessionTokenFor('real.myshopify.com')}`,
    );
    expect((res.body as ApiSuccess<SessionInfo>).data).toMatchObject({
      shopDomain: 'real.myshopify.com',
      devPreview: false,
    });
  });

  it('explains what to do when the preview shop has not been seeded', async () => {
    const res = await session(
      buildTestApp({ config: { ...testConfig(), devPreviewShop: 'missing.myshopify.com' } }).app,
    );
    expect(res.status).toBe(401);
    expect((res.body as ApiErrorBody).error.message).toContain(
      'npm run db:seed -- --shop missing.myshopify.com',
    );
  });

  it('the server refuses to start with it in production', () => {
    expect(() =>
      parseConfig({
        NODE_ENV: 'production',
        SHOPIFY_API_KEY: 'k',
        SHOPIFY_API_SECRET: 's',
        HOST: 'https://example.com',
        DATABASE_URL: 'mysql://x',
        TOKEN_ENCRYPTION_KEY: 'x',
        COOKIE_SECRET: 'a-long-enough-cookie-secret',
        DEV_PREVIEW_SHOP: SHOP,
      }),
    ).toThrow(/never allowed in production/);
  });
});

describe('serving the built web app', () => {
  function distDir() {
    const dir = mkdtempSync(join(tmpdir(), 'dp-web-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(
      join(dir, 'index.html'),
      '<meta name="shopify-api-key" content="%SHOPIFY_API_KEY%" /><div id="root"></div>',
    );
    writeFileSync(join(dir, 'assets', 'index-abc123.js'), 'console.log(1)');
    return dir;
  }

  it('serves index.html with the API key for any app route, assets with long caching', async () => {
    const { app } = buildTestApp({ config: { ...testConfig(), webDistDir: distDir() } });
    for (const path of ['/', '/drops/12', '/settings?shop=x.myshopify.com']) {
      const res = await request(app).get(path);
      expect(res.status).toBe(200);
      expect(res.text).toContain(`content="${TEST_API_KEY}"`);
      expect(res.headers['cache-control']).toBe('no-store');
    }
    const asset = await request(app).get('/assets/index-abc123.js');
    expect(asset.headers['cache-control']).toContain('immutable');
    expect((await request(app).get('/assets/missing.js')).status).toBe(404);
  });

  it('unknown API routes stay JSON 404s', async () => {
    const { app } = buildTestApp({ config: { ...testConfig(), webDistDir: distDir() } });
    const res = await request(app)
      .get('/api/nope')
      .set('Authorization', `Bearer ${sessionTokenFor(SHOP)}`);
    expect(res.status).toBe(404);
    expect((res.body as ApiErrorBody).error.code).toBe('NOT_FOUND');
  });
});
