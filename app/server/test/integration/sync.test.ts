import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDb, schema } from '../../src/db/client';
import { ensureWebhooks, WebhookRegistrationError } from '../../src/services/webhookRegistration';
import { syncCatalog } from '../../src/services/syncService';
import { buildTestApp, sessionTokenFor, testConfig } from './helpers/app';
import { createShop, resetData } from './helpers/db';
import { fakeAdmin, loadCsvCatalog } from './helpers/fakeAdmin';
import { deliver } from './helpers/webhooks';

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
      removed: 0,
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

  it('a full sync removes products Shopify no longer has', async () => {
    const { ctx, shop, shopId, admin } = await setup();
    await syncCatalog(ctx, shop, { mode: 'full' });
    admin.products.splice(
      admin.products.findIndex((p) => p.handle === 'golden-stair-pin'),
      1,
    );
    expect((await syncCatalog(ctx, shop, { mode: 'full' })).removed).toBe(1);
    const handles = (
      await getDb().select().from(schema.products).where(eq(schema.products.shopId, shopId))
    ).map((p) => p.handle);
    expect(handles).toHaveLength(28);
    expect(handles).not.toContain('golden-stair-pin');
  });

  it('adopts CSV placeholder rows (seeded before install) instead of duplicating them', async () => {
    const { ctx, shop, shopId } = await setup();
    // db:seed before install: the CSV catalog with placeholder ids.
    await ctx
      .scopeFor(shopId)
      .catalog.upsertProducts(catalog, { inventory: 'replace', at: new Date() });
    const [before] = await getDb()
      .select({ id: schema.variants.id })
      .from(schema.variants)
      .where(eq(schema.variants.sku, 'HF-009-02'));

    // The live store: same products, real (long) ids.
    const live = catalog.map((p, i) => ({
      ...p,
      shopifyProductId: `gid://shopify/Product/${8_000_000_000_000 + i}`,
      variants: p.variants.map((v, j) => ({
        ...v,
        shopifyVariantId: `gid://shopify/ProductVariant/${8_100_000_000_000 + i * 10 + j}`,
      })),
    }));
    const harness = buildTestApp({ adminApi: fakeAdmin(live).factory });
    const result = await syncCatalog(harness.ctx, shop, { mode: 'full' });
    expect(result.removed).toBe(0);

    const rows = await getDb()
      .select()
      .from(schema.products)
      .where(eq(schema.products.shopId, shopId));
    expect(rows).toHaveLength(29);
    expect(rows.every((p) => p.shopifyProductId.startsWith('gid://shopify/Product/8'))).toBe(true);
    const [after] = await getDb()
      .select({ id: schema.variants.id, gid: schema.variants.shopifyVariantId })
      .from(schema.variants)
      .where(eq(schema.variants.sku, 'HF-009-02'));
    // Same row (drop items pointing at it survive), now with the live id.
    expect(after?.id).toBe(before?.id);
    expect(after?.gid.startsWith('gid://shopify/ProductVariant/81')).toBe(true);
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
    expect((await ensureWebhooks(ctx, SHOP)).created).toHaveLength(6);
    expect(await ensureWebhooks(ctx, SHOP)).toMatchObject({ created: [], updated: [] });

    const moved = { ...ctx, config: { ...testConfig(), appUrl: 'https://new-tunnel.test' } };
    expect((await ensureWebhooks(moved, SHOP)).updated).toHaveLength(6);
    expect(admin.subscriptions.get('ORDERS_CREATE')?.uri).toBe(
      'https://new-tunnel.test/api/webhooks/orders-create',
    );
  });

  it('registers every other topic when Shopify refuses one, then reports the refusal', async () => {
    const { ctx, admin } = await setup();
    admin.refusedTopics.add('ORDERS_CREATE');

    const error = await ensureWebhooks(ctx, SHOP).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(WebhookRegistrationError);
    expect((error as WebhookRegistrationError).failures.map((f) => f.topic)).toEqual([
      'ORDERS_CREATE',
    ]);
    expect([...admin.subscriptions.keys()]).toEqual([
      'INVENTORY_LEVELS_UPDATE',
      'PRODUCTS_CREATE',
      'PRODUCTS_UPDATE',
      'PRODUCTS_DELETE',
      'APP_UNINSTALLED',
    ]);
  });
});

describe('recalculation after stock changes', () => {
  /** A live drop holding one variant with 35 sold. */
  async function liveDrop() {
    const harness = await setup();
    const { ctx, shop, shopId } = harness;
    const scope = ctx.scopeFor(shopId);
    await scope.settings.ensureDefaults();
    await syncCatalog(ctx, shop, { mode: 'full' });
    const [row] = await scope.catalog.listClassVariants('vanguard');
    if (!row) throw new Error('no vanguard variant');
    const now = Date.now();
    const dropId = await scope.drops.insert({
      name: 'Forge',
      eventName: 'Forge',
      floor: 'forge',
      launchAt: new Date(now - 86_400_000),
      endAt: new Date(now + 86_400_000),
      notes: '',
      status: 'live',
    });
    await scope.drops.syncItems(dropId, [
      { variantId: row.variant.id, stockCap: 40, preorderEnabled: false, preorderCap: 0 },
    ]);
    await scope.sales.recordMany([
      {
        variantId: row.variant.id,
        orderId: 'gid://shopify/Order/1',
        quantity: 35,
        unitPrice: 10,
        wasSetPurchase: false,
        isPreorder: false,
        occurredAt: new Date(now - 3_600_000),
      },
    ]);
    const sellThrough = async () => {
      const [item] = await scope.drops.listItemsForDrops([dropId]);
      const scores = await scope.scores.latestForItems([item?.item.id ?? 0], new Date(0));
      return scores.get(item?.item.id ?? 0)?.latest.factors.find((f) => f.key === 'sellThrough')
        ?.raw;
    };
    const setStock = (quantity: number) => {
      for (const product of harness.admin.products) {
        for (const variant of product.variants.nodes) {
          if (variant.id === row.variant.shopifyVariantId) variant.inventoryQuantity = quantity;
        }
      }
    };
    const recalculations = async () =>
      (await scope.activity.list({ limit: 50 })).items.filter(
        (e) => e.action === 'scores.recalculated',
      );
    return { ...harness, variant: row.variant, sellThrough, setStock, recalculations };
  }

  it('a catalog resync rescores from the new stock and logs it', async () => {
    const { app, setStock, sellThrough, recalculations } = await liveDrop();
    setStock(24);
    const res = await request(app)
      .post('/api/catalog/resync')
      .set('Authorization', `Bearer ${sessionTokenFor(SHOP)}`);
    expect(res.status).toBe(200);
    expect(await sellThrough()).toBeCloseTo(35 / (35 + 24), 3);
    expect((await recalculations())[0]?.diff?.after).toMatchObject({
      reason: 'After a catalog sync',
    });
    const runs = await getDb().select().from(schema.schedulerRuns);
    expect(runs.map((r) => r.trigger)).toEqual(['sync', 'sync']);
  });

  it('a burst of inventory webhooks for a drop item recalculates once', async () => {
    const { app, ctx, variant, setStock, sellThrough, recalculations } = await liveDrop();
    const before = (await recalculations()).length;
    for (const quantity of [12, 9, 5]) {
      setStock(quantity);
      await deliver(app, {
        topic: 'inventory_levels/update',
        shop: SHOP,
        payload: { inventory_item_id: Number(variant.inventoryItemId?.split('/').pop()) },
      });
    }
    expect(await recalculations()).toHaveLength(before);
    await ctx.recomputeQueue.flush();
    expect(await recalculations()).toHaveLength(before + 1);
    expect(await sellThrough()).toBeCloseTo(35 / (35 + 5), 3);
  });
});
