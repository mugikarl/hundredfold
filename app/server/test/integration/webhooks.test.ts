import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDb, schema } from '../../src/db/client';
import { syncCatalog } from '../../src/services/syncService';
import { buildTestApp } from './helpers/app';
import { countRows, createShop, resetData } from './helpers/db';
import { fakeAdmin, loadCsvCatalog, type FakeAdmin } from './helpers/fakeAdmin';
import { deliver, signWebhook } from './helpers/webhooks';

const SHOP = 'webhook-shop.myshopify.com';
const numericId = (gid: string) => Number(gid.split('/').pop());

let admin: FakeAdmin;
let harness: ReturnType<typeof buildTestApp>;
let shopId: number;
const catalog = loadCsvCatalog();
const variantGid = (handle: string, title = 'Default Title') => {
  const variant = catalog.find((p) => p.handle === handle)?.variants.find((v) => v.title === title);
  if (!variant) throw new Error(`no variant ${handle}/${title}`);
  return variant;
};

function order(
  id: number,
  lines: [handle: string, title: string, quantity: number][],
  createdAt = new Date(),
) {
  return {
    id,
    admin_graphql_api_id: `gid://shopify/Order/${id}`,
    created_at: createdAt.toISOString(),
    // Fields Shopify sends that the app must ignore (never stored).
    email: 'climber@example.com',
    customer: { first_name: 'Test', last_name: 'Climber' },
    line_items: lines.map(([handle, title, quantity]) => ({
      variant_id: numericId(variantGid(handle, title).shopifyVariantId),
      quantity,
      price: '100.00',
    })),
  };
}

async function salesRows() {
  return getDb().select().from(schema.salesEvents).where(eq(schema.salesEvents.shopId, shopId));
}

beforeEach(async () => {
  await resetData();
  admin = fakeAdmin(catalog);
  harness = buildTestApp({ adminApi: admin.factory });
  shopId = await createShop(SHOP);
  await harness.ctx.scopeFor(shopId).settings.ensureDefaults();
  await syncCatalog(harness.ctx, { id: shopId, shopDomain: SHOP }, { mode: 'full' });
});
afterAll(closeDb);

describe('webhook signature and envelope', () => {
  it('rejects a bad signature and records nothing', async () => {
    const res = await deliver(harness.app, {
      topic: 'orders/create',
      shop: SHOP,
      payload: order(1, [['ironjaw-plush', 'Default Title', 1]]),
      secret: 'not-the-app-secret',
    });
    expect(res.status).toBe(401);
    expect(await salesRows()).toEqual([]);
    expect(await getDb().select().from(schema.processedWebhooks)).toEqual([]);
  });

  it('acknowledges unknown topics and unknown shops without doing anything', async () => {
    const unknownTopic = await deliver(harness.app, {
      topic: 'carts/update',
      shop: SHOP,
      payload: {},
    });
    expect(unknownTopic.body).toEqual({ data: { outcome: 'ignored' } });
    const unknownShop = await deliver(harness.app, {
      topic: 'orders/create',
      shop: 'stranger.myshopify.com',
      payload: order(2, []),
    });
    expect(unknownShop.body).toEqual({ data: { outcome: 'ignored' } });
  });

  it('acknowledges a signed payload of an unexpected shape as ignored and records nothing', async () => {
    const res = await deliver(harness.app, {
      topic: 'orders/create',
      shop: SHOP,
      payload: { ...order(4, [['ironjaw-plush', 'Default Title', 1]]), line_items: 'not-a-list' },
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { outcome: 'ignored' } });
    expect(await salesRows()).toEqual([]);
    expect(await getDb().select().from(schema.processedWebhooks)).toEqual([]);
  });

  it('acknowledges a signed body that is not JSON as ignored and records nothing', async () => {
    const res = await deliver(harness.app, {
      topic: 'orders/create',
      shop: SHOP,
      payload: undefined,
      body: '{not json',
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { outcome: 'ignored' } });
    expect(await salesRows()).toEqual([]);
    expect(await getDb().select().from(schema.processedWebhooks)).toEqual([]);
  });

  it('400s when Shopify headers are missing', async () => {
    const res = await deliver(harness.app, {
      topic: 'orders/create',
      shop: '',
      payload: order(3, []),
    });
    expect(res.status).toBe(400);
  });
});

describe('orders/create', () => {
  it('is idempotent per webhook id: a redelivery is a no-op', async () => {
    const payload = order(100, [
      ['vanguard-guild-hoodie', 'M', 2],
      ['ironjaw-plush', 'Default Title', 1],
    ]);
    const first = await deliver(harness.app, {
      topic: 'orders/create',
      shop: SHOP,
      payload,
      webhookId: 'wh-1',
    });
    const second = await deliver(harness.app, {
      topic: 'orders/create',
      shop: SHOP,
      payload,
      webhookId: 'wh-1',
    });

    expect(first.body).toEqual({ data: { outcome: 'processed' } });
    expect(second.body).toEqual({ data: { outcome: 'duplicate' } });
    expect(await salesRows()).toHaveLength(2);
    const log = await harness.ctx.scopeFor(shopId).activity.list({ limit: 50, actor: 'webhook' });
    expect(log.items.map((e) => e.action)).toEqual(['order.recorded']);
    expect(log.items[0]?.subject).toBeNull();
  });

  it('names the order by its number', async () => {
    const payload = { ...order(103, [['ironjaw-plush', 'Default Title', 1]]), name: '#1003' };
    await deliver(harness.app, { topic: 'orders/create', shop: SHOP, payload });
    const [entry] = (await harness.ctx.scopeFor(shopId).activity.list({ limit: 1 })).items;
    expect(entry).toMatchObject({ action: 'order.recorded', subject: '#1003' });
  });

  it('concurrent duplicate deliveries record the order once', async () => {
    const payload = order(101, [['pip-plush', 'Pocket (12 cm)', 1]]);
    const results = await Promise.all(
      [1, 2, 3].map(() =>
        deliver(harness.app, { topic: 'orders/create', shop: SHOP, payload, webhookId: 'wh-race' }),
      ),
    );
    const outcomes = results
      .map((r) => (r.body as { data: { outcome: string } }).data.outcome)
      .sort();
    expect(outcomes).toEqual(['duplicate', 'duplicate', 'processed']);
    expect(await salesRows()).toHaveLength(1);
  });

  it('the same order under a new webhook id still cannot double-count', async () => {
    const payload = order(102, [['ironjaw-plush', 'Default Title', 1]]);
    await deliver(harness.app, { topic: 'orders/create', shop: SHOP, payload, webhookId: 'wh-a' });
    const again = await deliver(harness.app, {
      topic: 'orders/create',
      shop: SHOP,
      payload,
      webhookId: 'wh-b',
    });
    expect(again.body).toEqual({ data: { outcome: 'processed' } });
    expect(await salesRows()).toHaveLength(1);
    const log = await harness.ctx.scopeFor(shopId).activity.list({ limit: 50, actor: 'webhook' });
    expect(log.items.map((e) => e.action)).toEqual(['order.already_recorded', 'order.recorded']);
  });

  it('flags set purchases by units of one class, like the theme', async () => {
    await deliver(harness.app, {
      topic: 'orders/create',
      shop: SHOP,
      payload: order(200, [
        ['vanguard-guild-hoodie', 'M', 3],
        ['vanguard-bulwark-beanie', 'Default Title', 1],
      ]),
    });
    await deliver(harness.app, {
      topic: 'orders/create',
      shop: SHOP,
      payload: order(201, [
        ['warden-fletcher-cap', 'Default Title', 3],
        ['spire-ascendant-art-book', 'Default Title', 1],
      ]),
    });
    const rows = await salesRows();
    const byOrder = (id: number) =>
      rows.filter((r) => r.orderId === `gid://shopify/Order/${id}`).map((r) => r.wasSetPurchase);
    expect(byOrder(200)).toEqual([true, true]);
    expect(byOrder(201)).toEqual([false, false]);
  });

  it('marks preorders for variants in a scheduled preorder drop', async () => {
    const lantern = variantGid('chaplain-replica-lantern');
    const [variant] = await harness.ctx
      .scopeFor(shopId)
      .catalog.findVariantsByShopifyIds([lantern.shopifyVariantId]);
    const [drop] = await getDb()
      .insert(schema.drops)
      .values({
        shopId,
        name: 'Frostcrown Preorder',
        eventName: 'Frostcrown opens',
        status: 'scheduled',
        launchAt: new Date(Date.now() + 9 * 86_400_000),
        endAt: new Date(Date.now() + 16 * 86_400_000),
        notes: '',
      })
      .$returningId();
    await getDb()
      .insert(schema.dropItems)
      .values({
        shopId,
        dropId: drop?.id ?? 0,
        variantId: variant?.id ?? 0,
        stockCap: 10,
        preorderEnabled: true,
        preorderCap: 20,
      });

    await deliver(harness.app, {
      topic: 'orders/create',
      shop: SHOP,
      payload: order(300, [
        ['chaplain-replica-lantern', 'Default Title', 1],
        ['pip-plush', 'Pocket (12 cm)', 1],
      ]),
    });
    const flags = Object.fromEntries((await salesRows()).map((r) => [r.variantId, r.isPreorder]));
    expect(flags[variant?.id ?? 0]).toBe(true);
    expect(Object.values(flags).filter(Boolean)).toHaveLength(1);
  });

  it('stores no customer data', async () => {
    await deliver(harness.app, {
      topic: 'orders/create',
      shop: SHOP,
      payload: order(400, [['ironjaw-plush', 'Default Title', 1]]),
    });
    const dump = JSON.stringify([
      await salesRows(),
      await harness.ctx.scopeFor(shopId).activity.list({ limit: 50 }),
    ]);
    expect(dump).not.toContain('climber@example.com');
    expect(dump).not.toContain('Climber');
  });
});

describe('inventory_levels/update', () => {
  it('stores the total across locations and logs the change', async () => {
    const cap = variantGid('warden-fletcher-cap');
    admin.inventory.set(cap.inventoryItemId ?? '', 3);
    const res = await deliver(harness.app, {
      topic: 'inventory_levels/update',
      shop: SHOP,
      payload: {
        inventory_item_id: numericId(cap.inventoryItemId ?? ''),
        location_id: 1,
        available: 1,
      },
    });
    expect(res.body).toEqual({ data: { outcome: 'processed' } });
    const [variant] = await harness.ctx
      .scopeFor(shopId)
      .catalog.findVariantsByShopifyIds([cap.shopifyVariantId]);
    expect(variant?.availableQty).toBe(3);
    const [entry] = (await harness.ctx.scopeFor(shopId).activity.list({ limit: 1 })).items;
    expect(entry).toMatchObject({
      action: 'inventory.updated',
      subject: 'Warden Fletcher Cap',
      diff: { before: { available: 25 }, after: { available: 3 } },
    });
    expect((await harness.ctx.shops.findById(shopId))?.catalogUpdatedAt).toBeInstanceOf(Date);
  });

  it('a Shopify outage is not marked processed, so the retry works', async () => {
    const cap = variantGid('warden-fletcher-cap');
    admin.inventory.set(cap.inventoryItemId ?? '', 7);
    admin.failWith = new Error('503');
    const payload = { inventory_item_id: numericId(cap.inventoryItemId ?? ''), available: 7 };
    const failed = await deliver(harness.app, {
      topic: 'inventory_levels/update',
      shop: SHOP,
      payload,
      webhookId: 'inv-1',
    });
    expect(failed.status).toBeGreaterThanOrEqual(500);

    admin.failWith = undefined;
    const retried = await deliver(harness.app, {
      topic: 'inventory_levels/update',
      shop: SHOP,
      payload,
      webhookId: 'inv-1',
    });
    expect(retried.body).toEqual({ data: { outcome: 'processed' } });
  });
});

describe('products/update', () => {
  it('refreshes the tag snapshot and re-derives class and slot', async () => {
    const book = catalog.find((p) => p.handle === 'spire-ascendant-art-book');
    const payload = {
      id: numericId(book?.shopifyProductId ?? ''),
      title: 'Spire Ascendant Art Book',
      handle: 'spire-ascendant-art-book',
      tags: 'class:arcanist, slot:trinket, rarity:rare, floor:frost',
      status: 'active',
      variants: book?.variants.map((v) => ({
        id: numericId(v.shopifyVariantId),
        title: v.title,
        sku: v.sku,
        price: '2800.00',
        inventory_item_id: numericId(v.inventoryItemId ?? ''),
      })),
    };
    await deliver(harness.app, { topic: 'products/update', shop: SHOP, payload });
    const product = await harness.ctx
      .scopeFor(shopId)
      .catalog.findProductByShopifyId(book?.shopifyProductId ?? '');
    expect(product).toMatchObject({ heroClass: 'arcanist', slot: 'trinket' });
    const [entry] = (await harness.ctx.scopeFor(shopId).activity.list({ limit: 1 })).items;
    expect(entry?.action).toBe('product.updated');
    expect(entry?.diff?.before).toMatchObject({ class: null });
  });
});

describe('products/create and products/delete', () => {
  const id = () =>
    numericId(catalog.find((p) => p.handle === 'ironjaw-plush')?.shopifyProductId ?? '');

  it('a delete keeps the name it had and moves "catalog updated", not the resync time', async () => {
    const before = await harness.ctx.shops.findById(shopId);
    const later = new Date(Date.now() + 60_000);
    harness = buildTestApp({ adminApi: admin.factory, now: () => later });
    await deliver(harness.app, { topic: 'products/delete', shop: SHOP, payload: { id: id() } });

    const [entry] = (await harness.ctx.scopeFor(shopId).activity.list({ limit: 1 })).items;
    expect(entry).toMatchObject({ action: 'product.deleted', subject: 'Ironjaw Plush' });
    const after = await harness.ctx.shops.findById(shopId);
    expect(after?.catalogUpdatedAt).toEqual(later);
    expect(after?.lastSyncedAt).toEqual(before?.lastSyncedAt);
  });

  it('a replayed delete is applied and logged once; an unknown product is a no-op', async () => {
    const options = { topic: 'products/delete', shop: SHOP, payload: { id: id() } };
    const first = await deliver(harness.app, { ...options, webhookId: 'del-1' });
    const replay = await deliver(harness.app, { ...options, webhookId: 'del-1' });
    expect([first.body, replay.body]).toEqual([
      { data: { outcome: 'processed' } },
      { data: { outcome: 'duplicate' } },
    ]);
    await deliver(harness.app, { topic: 'products/delete', shop: SHOP, payload: { id: 1 } });
    const log = await harness.ctx.scopeFor(shopId).activity.list({ limit: 20 });
    expect(log.items.filter((e) => e.action === 'product.deleted')).toHaveLength(1);
  });

  it('a create names the product and moves "catalog updated"', async () => {
    const before = await harness.ctx.shops.findById(shopId);
    const later = new Date(Date.now() + 60_000);
    harness = buildTestApp({ adminApi: admin.factory, now: () => later });
    const payload = {
      id: 999001,
      title: 'ZZ Test Pin',
      handle: 'zz-test-pin',
      tags: '',
      status: 'active',
      variants: [{ id: 999002, title: 'Default Title', price: '100.00' }],
    };
    await deliver(harness.app, { topic: 'products/create', shop: SHOP, payload });

    const [entry] = (await harness.ctx.scopeFor(shopId).activity.list({ limit: 1 })).items;
    expect(entry).toMatchObject({ action: 'product.added', subject: 'ZZ Test Pin' });
    const after = await harness.ctx.shops.findById(shopId);
    expect(after?.catalogUpdatedAt).toEqual(later);
    expect(after?.lastSyncedAt).toEqual(before?.lastSyncedAt);
  });

  it('ignores a malformed payload on either topic', async () => {
    for (const topic of ['products/create', 'products/delete']) {
      const res = await deliver(harness.app, { topic, shop: SHOP, payload: { nope: true } });
      expect(res.body).toEqual({ data: { outcome: 'ignored' } });
    }
  });
});

describe('app lifecycle and compliance', () => {
  it('ignores the CLI’s simulated uninstall, posted to the bare webhooks path', async () => {
    const body = '{}';
    const res = await request(harness.app)
      .post('/api/webhooks')
      .set('Content-Type', 'application/json')
      .set('X-Shopify-Topic', 'app/uninstalled')
      .set('X-Shopify-Shop-Domain', SHOP)
      .set('X-Shopify-Webhook-Id', 'cli-sample')
      .set('X-Shopify-Hmac-Sha256', signWebhook(body))
      .send(body);
    expect(res.status).toBe(401);
    expect((await harness.ctx.shops.findById(shopId))?.uninstalledAt).toBeNull();
  });

  it('app/uninstalled clears the token and sessions; later order webhooks are ignored', async () => {
    await deliver(harness.app, { topic: 'app/uninstalled', shop: SHOP, payload: { domain: SHOP } });
    const shop = await harness.ctx.shops.findByDomain(SHOP);
    expect(shop?.uninstalledAt).toBeInstanceOf(Date);
    expect(shop?.accessTokenEnc).toBeNull();

    const late = await deliver(harness.app, {
      topic: 'orders/create',
      shop: SHOP,
      payload: order(500, [['ironjaw-plush', 'Default Title', 1]]),
    });
    expect(late.body).toEqual({ data: { outcome: 'ignored' } });
  });

  it('customers/data_request and customers/redact are acknowledged and logged', async () => {
    for (const topic of ['customers/data_request', 'customers/redact']) {
      const res = await deliver(harness.app, {
        topic,
        shop: SHOP,
        payload: { shop_domain: SHOP, customer: { id: 1 } },
      });
      expect(res.body).toEqual({ data: { outcome: 'processed' } });
    }
    const actions = (await harness.ctx.scopeFor(shopId).activity.list({ limit: 2 })).items.map(
      (e) => e.action,
    );
    expect(actions).toEqual(['compliance.customer_redact', 'compliance.data_request']);
  });

  it('shop/redact deletes everything the shop owns', async () => {
    await deliver(harness.app, {
      topic: 'orders/create',
      shop: SHOP,
      payload: order(600, [['ironjaw-plush', 'Default Title', 1]]),
    });
    await deliver(harness.app, { topic: 'app/uninstalled', shop: SHOP, payload: {} });
    const res = await deliver(harness.app, {
      topic: 'shop/redact',
      shop: SHOP,
      payload: { shop_domain: SHOP },
    });
    expect(res.body).toEqual({ data: { outcome: 'processed' } });
    expect(await harness.ctx.shops.findByDomain(SHOP)).toBeNull();
    expect(await countRows('products')).toBe(0);
    expect(await countRows('sales')).toBe(0);
    expect(await countRows('activity')).toBe(0);
  });
});
