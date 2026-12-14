import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { ApiErrorBody, ApiSuccess, SessionInfo } from '@drop-planner/shared';
import { closeDb } from '../../src/db/client';
import { buildTestApp, sessionTokenFor } from './helpers/app';
import { createShop, resetData } from './helpers/db';

beforeEach(resetData);
afterAll(closeDb);

describe('session-token guard on /api', () => {
  it('returns the session for an installed shop', async () => {
    const { app } = buildTestApp();
    await createShop('guarded.myshopify.com');
    const res = await request(app)
      .get('/api/session')
      .set('Authorization', `Bearer ${sessionTokenFor('guarded.myshopify.com')}`);
    expect(res.status).toBe(200);
    expect((res.body as ApiSuccess<SessionInfo>).data).toMatchObject({
      shopDomain: 'guarded.myshopify.com',
      staffUserId: '7001',
    });
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('401s without a token and asks App Bridge to retry', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/session');
    expect(res.status).toBe(401);
    expect(res.headers['x-shopify-retry-invalid-session-request']).toBe('1');
    expect((res.body as ApiErrorBody).error.code).toBe('UNAUTHORIZED');
  });

  it('401s for a token signed with another secret', async () => {
    const { app } = buildTestApp();
    await createShop('guarded.myshopify.com');
    const token = sessionTokenFor('guarded.myshopify.com', { secret: 'wrong' });
    const res = await request(app).get('/api/session').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it('asks for reauthorization when the shop is not installed', async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .get('/api/session')
      .set('Authorization', `Bearer ${sessionTokenFor('stranger.myshopify.com')}`);
    expect(res.status).toBe(401);
    expect(res.headers['x-shopify-api-request-failure-reauthorize']).toBe('1');
    expect(res.headers['x-shopify-api-request-failure-reauthorize-url']).toBe(
      'https://drop-planner.test/api/auth?shop=stranger.myshopify.com',
    );
  });

  it('asks for reauthorization when the app now needs a scope the shop never granted', async () => {
    const { app } = buildTestApp();
    // Installed before read_orders was added to the app's scopes.
    await createShop('older.myshopify.com', 'read_products,read_inventory');
    const res = await request(app)
      .get('/api/session')
      .set('Authorization', `Bearer ${sessionTokenFor('older.myshopify.com')}`);
    expect(res.status).toBe(401);
    expect(res.headers['x-shopify-api-request-failure-reauthorize-url']).toBe(
      'https://drop-planner.test/api/auth?shop=older.myshopify.com',
    );
    expect((res.body as ApiErrorBody).error.message).toContain('read_orders');
  });

  it('unknown API routes are JSON 404s (after auth)', async () => {
    const { app } = buildTestApp();
    await createShop('guarded.myshopify.com');
    const res = await request(app)
      .get('/api/nope')
      .set('Authorization', `Bearer ${sessionTokenFor('guarded.myshopify.com')}`);
    expect(res.status).toBe(404);
    expect((res.body as ApiErrorBody).error.code).toBe('NOT_FOUND');
  });

  it('health check needs no token', async () => {
    const { app } = buildTestApp();
    expect((await request(app).get('/api/health')).body).toEqual({ data: { ok: true } });
  });

  it('sets a frame-ancestors CSP limited to Shopify admin and the shop', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/health?shop=hundredfold-yzyjaqrc.myshopify.com');
    expect(res.headers['content-security-policy']).toBe(
      'frame-ancestors https://admin.shopify.com https://hundredfold-yzyjaqrc.myshopify.com;',
    );
  });
});
