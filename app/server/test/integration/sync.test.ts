import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDb, schema } from '../../src/db/client';
import { ensureWebhooks } from '../../src/services/webhookRegistration';
import { syncCatalog } from '../../src/services/syncService';
import { buildTestApp, testConfig } from './helpers/app';
import { createShop, resetData } from './helpers/db';
import { fakeAdmin, loadCsvCatalog } from './helpers/fakeAdmin';

const SHOP = 'sync-shop.myshopify.com';
const catalog = loadCsvCatalog();
const totalVariants = catalog.reduce((n, p) => n + p.variants.length, 0);

beforeEach(resetData);
afterAll(closeDb);

async function setup() {
  const admin = fakeAdmin(catalog);
  const harness = buildTestApp({ adminApi: admin.factory });
  const shopId = await createShop(SHOP);
  return { admin, ...harness, shopId, shop: { id: shopId, shopDomain: SHOP } };
}

describe('syncCatalog', () => {
  it('pulls every product page with tags parsed into class/slot/rarity/floor', async () => {
    const { ctx, shop, shopId, admin } = await setup();
    const result = await syncCatalog(ctx, shop, { mode: 'full' });
    expect(result).toEqual({
      products: 29,
      variants: totalVariants,
      inventoryChanges: totalVariants,
    });
    expect(admin.calls.filter((c) => c.operation === 'SyncProducts')).toHaveLength(1); // 29 < page size

    const rows = await getDb()
      .select()
      .from(schema.products)
      .where(eq(schema.products.shopId, shopId));
    expect(rows.find((p) => p.handle === 'chaplain-replica-lantern')).toMatchObject({
      heroClass: 'chaplain',
      slot: 'weapon',
      rarity: 'legendary',
      floor: 'frost',
    });
    expect(rows.filter((p) => p.heroClass === null)).toHaveLength(5);
    expect((await ctx.shops.findByDomain(SHOP))?.lastSyncedAt).toBeInstanceOf(Date);
  });

  it('a second sync with unchanged stock records no inventory changes', async () => {
    const { ctx, shop } = await setup();
    await syncCatalog(ctx, shop, { mode: 'full' });
    expect((await syncCatalog(ctx, shop, { mode: 'full' })).inventoryChanges).toBe(0);
  });

  it('drop-create sync keeps seeded stock; a full resync restores real stock', async () => {
    const { ctx, shop, shopId } = await setup();
    await syncCatalog(ctx, shop, { mode: 'full' });
    const lantern = catalog.find((p) => p.handle === 'chaplain-replica-lantern');
    const gid = lantern?.variants[0]?.shopifyVariantId ?? '';
    await getDb()
      .update(schema.variants)
      .set({ availableQty: 0, seedOverride: true })
      .where(eq(schema.variants.shopifyVariantId, gid));

    await syncCatalog(ctx, shop, {
      mode: 'products',
      productIds: [lantern?.shopifyProductId ?? ''],
    });
    let [variant] = await ctx.scopeFor(shopId).catalog.findVariantsByShopifyIds([gid]);
    expect(variant?.availableQty).toBe(0);

    await syncCatalog(ctx, shop, { mode: 'full' });
    [variant] = await ctx.scopeFor(shopId).catalog.findVariantsByShopifyIds([gid]);
    expect(variant?.availableQty).toBe(25);
  });

  it('product-subset sync only asks for those products', async () => {
    const { ctx, shop, admin } = await setup();
    const ids = catalog.slice(0, 2).map((p) => p.shopifyProductId);
    const result = await syncCatalog(ctx, shop, { mode: 'products', productIds: ids });
    expect(result.products).toBe(2);
    expect(admin.calls[0]?.variables.query).toBe(
      ids.map((id) => `id:${id.split('/').pop() ?? ''}`).join(' OR '),
    );
  });
});

describe('ensureWebhooks', () => {
  it('creates missing subscriptions, then is a no-op, then repoints after a URL change', async () => {
    const { ctx, admin } = await setup();
    expect((await ensureWebhooks(ctx, SHOP)).created).toHaveLength(4);
    expect(await ensureWebhooks(ctx, SHOP)).toMatchObject({ created: [], updated: [] });

    const moved = { ...ctx, config: { ...testConfig(), appUrl: 'https://new-tunnel.test' } };
    expect((await ensureWebhooks(moved, SHOP)).updated).toHaveLength(4);
    expect(admin.subscriptions.get('ORDERS_CREATE')?.uri).toBe(
      'https://new-tunnel.test/api/webhooks/orders-create',
    );
  });
});
