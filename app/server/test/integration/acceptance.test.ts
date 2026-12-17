import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityEntry, ApiSuccess, CursorPage } from '@drop-planner/shared';
import { closeDb, getDb, schema } from '../../src/db/client';
import { createLogger } from '../../src/lib/logger';
import { seedDemoData } from '../../src/seed/demoData';
import { pushDemoStockToStore } from '../../src/seed/syncStore';
import { completeInstall } from '../../src/services/installService';
import { runRecompute } from '../../src/services/recomputeService';
import { syncCatalog } from '../../src/services/syncService';
import { buildTestApp, fakeOAuth, sessionTokenFor, TEST_SCOPES } from './helpers/app';
import { createShop, resetData } from './helpers/db';
import { fakeAdmin, loadCsvCatalog } from './helpers/fakeAdmin';
import { deliver } from './helpers/webhooks';

const SHOP = 'acceptance-shop.myshopify.com';
/** products.csv under real-looking Shopify ids, as a synced store has. */
const catalog = loadCsvCatalog().map((p, i) => ({
  ...p,
  shopifyProductId: `gid://shopify/Product/${8_000_000_000_000 + i}`,
  variants: p.variants.map((v, j) => ({
    ...v,
    shopifyVariantId: `gid://shopify/ProductVariant/${8_100_000_000_000 + i * 10 + j}`,
  })),
}));
const BROKEN_CHAPLAIN = ['chaplain-replica-lantern', 'vigil-cloak', 'candlehood-beanie'];

beforeEach(resetData);
afterAll(closeDb);

async function installed(scopes = `${TEST_SCOPES},write_inventory`) {
  const shopId = await createShop(SHOP, scopes);
  const admin = fakeAdmin(catalog);
  const harness = buildTestApp({ adminApi: admin.factory });
  const scope = harness.ctx.scopeFor(shopId);
  await scope.settings.ensureDefaults();
  await syncCatalog(harness.ctx, { id: shopId, shopDomain: SHOP }, { mode: 'full' });

  const signIn = async (scope_ = scopes) => {
    const oauth = fakeOAuth();
    oauth.scope = scope_;
    return completeInstall(harness.ctx, {
      shopDomain: SHOP,
      tokens: await oauth.exchangeCode(SHOP, 'code'),
    });
  };
  const seed = () =>
    seedDemoData(getDb(), {
      shopDomain: SHOP,
      catalogCsv: () => readFileSync(new URL('../../../../products.csv', import.meta.url), 'utf8'),
      logger: createLogger('silent', false),
    });
  const stock = async () => {
    const rows = await getDb()
      .select({ handle: schema.products.handle, variant: schema.variants })
      .from(schema.variants)
      .innerJoin(schema.products, eq(schema.products.id, schema.variants.productId));
    return rows.map((r) => ({ handle: r.handle, ...r.variant }));
  };
  const health = async () =>
    Object.fromEntries((await scope.setHealth.latest()).map((s) => [s.heroClass, s.status]));
  const actions = async () =>
    (await scope.activity.list({ limit: 100 })).items.map((e) => e.action);
  const count = async (action: string) => (await actions()).filter((a) => a === action).length;
  return { ...harness, admin, shopId, scope, signIn, seed, stock, health, actions, count };
}

describe('reinstall after seeding', () => {
  it('keeps the demo story when --sync-store wrote it to Shopify', async () => {
    const t = await installed();
    await t.seed();
    await pushDemoStockToStore(getDb(), {
      shopDomain: SHOP,
      adminApi: t.admin.factory,
      nodeEnv: 'development',
    });
    await t.ctx.shops.markUninstalled(t.shopId, new Date());
    const syncs = await t.count('catalog.synced');
    const rescored = await t.count('scores.recalculated');

    expect((await t.signIn()).kind).toBe('reinstalled');
    // The set health below is from after the reinstall, not left over from the seed.
    expect(await t.count('scores.recalculated')).toBe(rescored + 1);

    expect(await t.count('catalog.synced')).toBe(syncs + 1);
    expect(await t.health()).toMatchObject({ chaplain: 'broken', warden: 'at_risk' });
  });

  // Documents a known gap, not a goal: without --sync-store a reinstall restores store stock.
  it('replaces the demo stock when it was never written to Shopify', async () => {
    const t = await installed();
    await t.seed();
    expect(await t.health()).toMatchObject({ chaplain: 'broken' });
    await t.ctx.shops.markUninstalled(t.shopId, new Date());
    const before = { re: await t.count('app.reinstalled'), sync: await t.count('catalog.synced') };

    await t.signIn();

    expect(await t.count('app.reinstalled')).toBe(before.re + 1);
    expect(await t.count('catalog.synced')).toBe(before.sync + 1);
    expect(await t.health()).toMatchObject({ chaplain: 'healthy' });
    expect((await t.stock()).filter((v) => v.seedOverride)).toEqual([]);
  });
});

describe('approving a new scope', () => {
  it('signs in again without a sync and leaves stock alone', async () => {
    const t = await installed(TEST_SCOPES);
    await getDb().update(schema.variants).set({ availableQty: 3 });
    const syncs = await t.count('catalog.synced');

    const result = await t.signIn(`${TEST_SCOPES},write_inventory`);

    expect(result.kind).toBe('reauthorized');
    expect(result.shop.scopes).toContain('write_inventory');
    expect(await t.count('catalog.synced')).toBe(syncs);
    expect((await t.stock()).every((v) => v.availableQty === 3)).toBe(true);
  });
});

describe('alert subjects', () => {
  it('names the set on both the opened and the cleared row, through the API', async () => {
    const t = await installed(TEST_SCOPES);
    const ids = (await t.stock()).filter((v) => BROKEN_CHAPLAIN.includes(v.handle));
    const setStock = async (quantity: number) => {
      for (const v of ids) {
        await getDb()
          .update(schema.variants)
          .set({ availableQty: quantity })
          .where(eq(schema.variants.id, v.id));
      }
    };
    await setStock(0);
    await runRecompute(t.ctx, t.shopId, 'manual');
    await setStock(50);
    await runRecompute(t.ctx, t.shopId, 'manual');

    for (const action of ['alert.opened', 'alert.resolved']) {
      const res = await request(t.app)
        .get(`/api/activity?action=${action}&limit=100`)
        .set('Authorization', `Bearer ${sessionTokenFor(SHOP)}`);
      const { items } = (res.body as ApiSuccess<CursorPage<ActivityEntry>>).data;
      expect(items.map((e) => e.subject)).toContain('Chaplain set broken');
    }
  });
});

describe('stock webhook outside a running drop', () => {
  it('updates the stock and requests no recalculation', async () => {
    const t = await installed(TEST_SCOPES);
    const [item] = (await t.stock()).filter((v) => v.handle === 'golden-stair-pin');
    if (!item?.inventoryItemId) throw new Error('no golden-stair-pin');
    // In a draft drop only, which is not scored.
    const dropId = await t.scope.drops.insert({
      name: 'Draft',
      eventName: 'Draft',
      floor: 'summit',
      launchAt: new Date(Date.now() + 86_400_000),
      endAt: new Date(Date.now() + 172_800_000),
      notes: '',
      status: 'draft',
    });
    await t.scope.drops.syncItems(dropId, [
      { variantId: item.id, stockCap: 40, preorderEnabled: false, preorderCap: 0 },
    ]);
    const queued = vi.spyOn(t.ctx.recomputeQueue, 'request');
    t.admin.inventory.set(item.inventoryItemId, 2);

    await deliver(t.app, {
      topic: 'inventory_levels/update',
      shop: SHOP,
      payload: { inventory_item_id: Number(item.inventoryItemId.split('/').pop()) },
    });

    expect((await t.stock()).find((v) => v.id === item.id)?.availableQty).toBe(2);
    expect(queued).not.toHaveBeenCalled();
  });
});
