import { readFileSync } from 'node:fs';
import { and, eq, like, not } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDb, schema } from '../../src/db/client';
import { forShop } from '../../src/db/scoped';
import { createLogger } from '../../src/lib/logger';
import { SEED_ORDER_PREFIX, seedDemoData } from '../../src/seed/demoData';
import { pushDemoStockToStore } from '../../src/seed/syncStore';
import { syncCatalog } from '../../src/services/syncService';
import { buildTestApp } from './helpers/app';
import { createShop, resetData } from './helpers/db';
import { fakeAdmin, loadCsvCatalog, type FakeAdmin } from './helpers/fakeAdmin';

const SHOP = 'seed-shop.myshopify.com';
const csv = () => readFileSync(new URL('../../../../products.csv', import.meta.url), 'utf8');
const NOW = new Date('2026-12-14T06:00:00Z');
const seed = (shopDomain = SHOP) =>
  seedDemoData(getDb(), {
    shopDomain,
    catalogCsv: csv,
    logger: createLogger('silent', false),
    now: NOW,
  });

const db = () => getDb();
const { drops, alerts, salesEvents, demandScores } = schema;

beforeEach(resetData);
afterAll(closeDb);

async function shopIdOf(domain = SHOP) {
  const [row] = await db().select().from(schema.shops).where(eq(schema.shops.shopDomain, domain));
  return row?.id ?? 0;
}

describe('db:seed (synthetic demo data)', () => {
  it('creates a placeholder shop from products.csv and the five-drop story', async () => {
    const summary = await seed();
    expect(summary).toMatchObject({ createdShop: true, usedCsvCatalog: true, shopDomain: SHOP });
    expect(summary.drops.map((d) => [d.name, d.status])).toEqual([
      ['The Ashen Forge Update', 'live'],
      ['Sunken Archive Reprint', 'live'],
      ['Frostcrown Preorder', 'scheduled'],
      ['Verdant Anniversary', 'ended'],
      ['Summit Mystery Cache', 'draft'],
    ]);
    // The recompute after seeding moves nothing: the statuses already match the dates.
    expect(summary.recompute.transitions).toBe(0);
    expect(summary.scoreSnapshots).toBeGreaterThan(100);

    const shopId = await shopIdOf();
    const sales = await db().select().from(salesEvents).where(eq(salesEvents.shopId, shopId));
    expect(sales.every((s) => s.orderId.startsWith(SEED_ORDER_PREFIX))).toBe(true);
    expect(sales.some((s) => s.wasSetPurchase)).toBe(true);
    expect(sales.some((s) => s.isPreorder)).toBe(true);
    expect(sales.every((s) => s.occurredAt <= NOW)).toBe(true);
  });

  it('every screen has something to show: broken and at-risk sets, and each alert kind', async () => {
    await seed();
    const scope = forShop(await shopIdOf());
    const sets = await scope.setHealth.latest();
    expect(Object.fromEntries(sets.map((s) => [s.heroClass, s.status]))).toEqual({
      vanguard: 'healthy',
      arcanist: 'healthy',
      warden: 'at_risk',
      chaplain: 'broken',
    });

    const open = await scope.alerts.listActive();
    const kinds = new Set(open.map((a) => `${a.type}:${a.severity}`));
    for (const kind of [
      'SET_BROKEN:critical',
      'SET_AT_RISK:warning',
      'SELLOUT_RISK:critical',
      'LOW_STOCK:warning',
      'PREORDER_CAP_NEAR:warning',
      'UNDERPERFORMING:info',
    ]) {
      expect(kinds, kind).toContain(kind);
    }
    // The critical sellout is the Ashen Forge hoodie, with 6 left.
    expect(
      open.find((a) => a.type === 'SELLOUT_RISK' && a.severity === 'critical')?.message,
    ).toMatch(/^Vanguard Guild Hoodie \/ M is projected to sell out/);

    // Activity names each alert's subject.
    const opened = await scope.activity.list({ action: 'alert.opened', limit: 100 });
    expect(opened.items.map((e) => e.subject)).toEqual(
      expect.arrayContaining(['Chaplain set broken', 'Warden set at risk']),
    );
  });

  it('builds score history for the trend charts', async () => {
    await seed();
    const shopId = await shopIdOf();
    const [ashen] = await db()
      .select()
      .from(drops)
      .where(and(eq(drops.shopId, shopId), eq(drops.name, 'The Ashen Forge Update')));
    const detail = (await forShop(shopId).drops.listItems(ashen?.id ?? 0))[0];
    const history = await forShop(shopId).scores.history(detail?.item.id ?? 0);
    // Every 6 h from creation (10 days ago) until now, plus the live run.
    expect(history.length).toBeGreaterThanOrEqual(38);
    expect(new Set(history.map((h) => h.score)).size).toBeGreaterThan(3);
  });

  it('is idempotent and never touches the merchant’s own drops and orders', async () => {
    const shopId = await createShop(SHOP);
    const first = await seed();
    const ownDrop = await forShop(shopId).drops.insert({
      name: 'My own drop',
      eventName: 'Mine',
      floor: 'summit',
      launchAt: new Date(NOW.getTime() + 40 * 86_400_000),
      endAt: new Date(NOW.getTime() + 47 * 86_400_000),
      notes: '',
    });
    const [variant] = await db()
      .select()
      .from(schema.variants)
      .where(eq(schema.variants.shopId, shopId))
      .limit(1);
    await db()
      .insert(salesEvents)
      .values({
        shopId,
        variantId: variant?.id ?? 0,
        orderId: 'gid://shopify/Order/123',
        quantity: 1,
        occurredAt: NOW,
      });

    const second = await seed();
    expect(second.createdShop).toBe(false);
    expect(second.salesEvents).toBe(first.salesEvents);
    expect(
      await db()
        .select()
        .from(drops)
        .where(and(eq(drops.shopId, shopId), eq(drops.isSeed, true))),
    ).toHaveLength(5);
    expect(await forShop(shopId).drops.findById(ownDrop)).not.toBeNull();
    expect(
      await db()
        .select()
        .from(salesEvents)
        .where(
          and(
            eq(salesEvents.shopId, shopId),
            not(like(salesEvents.orderId, `${SEED_ORDER_PREFIX}%`)),
          ),
        ),
    ).toHaveLength(1);
    // No duplicate open alerts after a second run.
    const keys = (await db().select().from(alerts).where(eq(alerts.shopId, shopId)))
      .filter((a) => a.status !== 'resolved')
      .map((a) => a.dedupeKey);
    expect(new Set(keys).size).toBe(keys.length);
    // Old score history went with the old drops.
    const scores = await db().select().from(demandScores).where(eq(demandScores.shopId, shopId));
    expect(scores).toHaveLength(second.scoreSnapshots + second.recompute.scoredItems);
  });

  it('seeded before install, the drops survive the first real sync; a full resync heals the Chaplain set', async () => {
    await seed();
    const shopId = await shopIdOf();
    const live = loadCsvCatalog().map((p, i) => ({
      ...p,
      shopifyProductId: `gid://shopify/Product/${8_000_000_000_000 + i}`,
      variants: p.variants.map((v, j) => ({
        ...v,
        shopifyVariantId: `gid://shopify/ProductVariant/${8_100_000_000_000 + i * 10 + j}`,
      })),
    }));
    const harness = buildTestApp({ adminApi: fakeAdmin(live).factory });
    await syncCatalog(harness.ctx, { id: shopId, shopDomain: SHOP }, { mode: 'full' });

    const items = await forShop(shopId).drops.listItemsForDrops(
      (await db().select({ id: drops.id }).from(drops).where(eq(drops.shopId, shopId))).map(
        (d) => d.id,
      ),
    );
    // Placeholder adoption kept every drop item (7 + 5 + 3 + 4 + 2).
    expect(items).toHaveLength(21);

    const sets = await forShop(shopId).metrics.setProducts();
    expect(sets.filter((p) => p.heroClass === 'chaplain').every((p) => p.available > 0)).toBe(true);
  });

  describe('--sync-store', () => {
    /** An installed, synced shop with write access, then seeded. */
    async function installed(scopes = 'read_products,write_inventory') {
      const shopId = await createShop(SHOP, scopes);
      const admin = fakeAdmin(
        loadCsvCatalog().map((p, i) => ({
          ...p,
          shopifyProductId: `gid://shopify/Product/${8_000_000_000_000 + i}`,
          variants: p.variants.map((v, j) => ({
            ...v,
            shopifyVariantId: `gid://shopify/ProductVariant/${8_100_000_000_000 + i * 10 + j}`,
          })),
        })),
      );
      const { ctx } = buildTestApp({ adminApi: admin.factory });
      await forShop(shopId).settings.ensureDefaults();
      await syncCatalog(ctx, { id: shopId, shopDomain: SHOP }, { mode: 'full' });
      await seed();
      admin.calls.length = 0;
      return { shopId, admin };
    }
    const push = (admin: FakeAdmin, nodeEnv = 'development') =>
      pushDemoStockToStore(getDb(), { shopDomain: SHOP, adminApi: admin.factory, nodeEnv });
    const wrote = (admin: FakeAdmin) => admin.calls.some((c) => c.operation === 'SeedSetStock');
    const overridden = async (shopId: number) =>
      (await db().select().from(schema.variants).where(eq(schema.variants.shopId, shopId))).filter(
        (v) => v.seedOverride,
      );

    it('sets the demo levels in Shopify and can be re-run', async () => {
      const { shopId, admin } = await installed();
      admin.locations = ['gid://shopify/Location/1', 'gid://shopify/Location/2'];
      const expected = await overridden(shopId);

      expect(await push(admin)).toBe(expected.length);

      const call = admin.calls.find((c) => c.operation === 'SeedSetStock');
      const input = call?.variables.input as {
        name: string;
        quantities: { inventoryItemId: string; quantity: number; changeFromQuantity: null }[];
      };
      expect(input.name).toBe('available');
      expect(input.quantities).toHaveLength(expected.length * 2);
      for (const variant of expected) {
        const set = input.quantities.filter((q) => q.inventoryItemId === variant.inventoryItemId);
        expect(set.map((q) => [q.quantity, q.changeFromQuantity])).toEqual([
          [variant.availableQty, null],
          [0, null],
        ]);
      }
      expect(await overridden(shopId)).toHaveLength(0);

      await seed();
      expect(await push(admin)).toBe(expected.length);
    });

    it('refuses production, a live store and a missing scope', async () => {
      const { shopId, admin } = await installed();
      await expect(push(admin, 'production')).rejects.toThrow(/production/);
      admin.developmentStore = false;
      await expect(push(admin)).rejects.toThrow(/not a development store/);
      admin.developmentStore = true;
      await db()
        .update(schema.shops)
        .set({ scopes: 'read_products,read_inventory' })
        .where(eq(schema.shops.id, shopId));
      await expect(push(admin)).rejects.toThrow(/write_inventory/);
      expect(wrote(admin)).toBe(false);
    });

    it('refuses placeholder products, and keeps the overrides when Shopify says no', async () => {
      const { shopId, admin } = await installed();
      admin.stockErrors = [{ message: 'nope' }];
      await expect(push(admin)).rejects.toThrow(/nope/);
      expect((await overridden(shopId)).length).toBeGreaterThan(0);

      await db()
        .update(schema.variants)
        .set({ shopifyVariantId: 'gid://shopify/ProductVariant/9200001' })
        .where(eq(schema.variants.id, (await overridden(shopId))[0]?.id ?? 0));
      await expect(push(admin)).rejects.toThrow(/placeholders/);
    });
  });

  it('refuses an ambiguous target', async () => {
    await createShop('a.myshopify.com');
    await createShop('b.myshopify.com');
    await expect(
      seedDemoData(getDb(), { catalogCsv: csv, logger: createLogger('silent', false), now: NOW }),
    ).rejects.toThrow(/Several installed shops/);
    await expect(seed('not a domain')).rejects.toThrow(/myshopify\.com/);
  });
});
