/**
 * Theme ↔ app, end to end against MySQL: the committed theme settings and product export
 * go through sync, webhooks, recompute and the API.
 */
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CLASS_LABELS,
  HERO_CLASSES,
  SLOTS,
  type ApiSuccess,
  type HeroClass,
  type SetBonusCheck,
  type SetHealthView,
} from '@drop-planner/shared';
import { closeDb, getDb, schema } from '../../src/db/client';
import { runRecompute } from '../../src/services/recomputeService';
import type { SetBonusQueryResult } from '../../src/services/setBonusService';
import { syncCatalog } from '../../src/services/syncService';
import { buildTestApp, sessionTokenFor } from './helpers/app';
import { createShop, resetData } from './helpers/db';
import { fakeAdmin, loadCsvCatalog, type FakeAdmin } from './helpers/fakeAdmin';
import { deliver } from './helpers/webhooks';

const SHOP = 'theme-contract-shop.myshopify.com';
const themeFile = (path: string) =>
  readFileSync(new URL(`../../../../theme/${path}`, import.meta.url), 'utf8');
const SETTINGS_DATA = themeFile('config/settings_data.json');
const SETTINGS_SCHEMA = themeFile('config/settings_schema.json');
const catalog = loadCsvCatalog();
const numericId = (gid: string) => Number(gid.split('/').pop());
const product = (handle: string) => {
  const found = catalog.find((p) => p.handle === handle);
  if (!found) throw new Error(`no product ${handle}`);
  return found;
};

/** settings_data.json as Shopify would save it after a change in the theme editor. */
function savedSettings(changes: Record<string, unknown>): string {
  const json = JSON.parse(SETTINGS_DATA.slice(SETTINGS_DATA.indexOf('{'))) as {
    current: Record<string, unknown>;
  };
  Object.assign(json.current, changes);
  return JSON.stringify(json);
}

/** The published theme plus the store's four class discounts. */
function storeSetup(
  settingsData = SETTINGS_DATA,
  handleFor: (c: HeroClass) => string = (c) => `class-${c}`,
): SetBonusQueryResult {
  const files = [
    { filename: 'config/settings_data.json', body: { content: settingsData } },
    { filename: 'config/settings_schema.json', body: { content: SETTINGS_SCHEMA } },
  ];
  return {
    themes: { nodes: [{ name: 'Hundredfold', files: { nodes: files } }] },
    discountNodes: {
      nodes: HERO_CLASSES.map((c) => ({
        discount: {
          __typename: 'DiscountAutomaticBasic',
          title: `${CLASS_LABELS[c]} set bonus`,
          minimumRequirement: {
            __typename: 'DiscountMinimumQuantity',
            greaterThanOrEqualToQuantity: '4',
          },
          customerGets: {
            value: { __typename: 'DiscountPercentage', percentage: 0.15 },
            items: {
              __typename: 'DiscountCollections',
              collections: { nodes: [{ title: CLASS_LABELS[c], handle: handleFor(c) }] },
            },
          },
        },
      })),
    },
  };
}

let admin: FakeAdmin;
let harness: ReturnType<typeof buildTestApp>;
let shopId: number;

async function get<T>(path: string): Promise<T> {
  const res = await request(harness.app)
    .get(`/api${path}`)
    .set('Authorization', `Bearer ${sessionTokenFor(SHOP)}`);
  expect(res.status).toBe(200);
  return (res.body as ApiSuccess<T>).data;
}
const recompute = () => runRecompute(harness.ctx, shopId, 'manual');
const driftAlerts = async () =>
  (await getDb().select().from(schema.alerts).where(eq(schema.alerts.shopId, shopId))).filter(
    (a) => a.type === 'SET_BONUS_DRIFT',
  );
const setOf = async (heroClass: HeroClass) =>
  (await get<SetHealthView[]>('/dashboard/sets')).find((s) => s.heroClass === heroClass);
const variantsOf = async (handle: string) =>
  getDb()
    .select({ gid: schema.variants.shopifyVariantId, available: schema.variants.availableQty })
    .from(schema.variants)
    .innerJoin(schema.products, eq(schema.products.id, schema.variants.productId))
    .where(eq(schema.products.handle, handle));

async function send(topic: string, payload: unknown): Promise<void> {
  const res = await deliver(harness.app, { topic, shop: SHOP, payload });
  expect(res.body).toEqual({ data: { outcome: 'processed' } });
}

/** A products/* webhook body for a catalog product. */
const productPayload = (handle: string) => {
  const p = product(handle);
  return {
    id: numericId(p.shopifyProductId),
    title: p.title,
    handle: p.handle,
    tags: p.tags.join(', '),
    status: 'active',
    variants: p.variants.map((v) => ({
      id: numericId(v.shopifyVariantId),
      title: v.title,
      sku: v.sku,
      price: v.price.toFixed(2),
      inventory_item_id: numericId(v.inventoryItemId ?? ''),
      inventory_quantity: v.available,
    })),
  };
};

beforeEach(async () => {
  await resetData();
  admin = fakeAdmin(catalog);
  admin.setBonus = storeSetup();
  harness = buildTestApp({ adminApi: admin.factory });
  shopId = await createShop(SHOP);
  await harness.ctx.scopeFor(shopId).settings.ensureDefaults();
  await syncCatalog(harness.ctx, { id: shopId, shopDomain: SHOP }, { mode: 'full' });
});
afterAll(closeDb);

describe('set bonus: committed theme ↔ discounts ↔ app', () => {
  it('is in step as committed, and raises no alert', async () => {
    const check = await get<SetBonusCheck>('/settings/set-bonus');
    expect(check.state).toBe('in_sync');
    expect(check.issues).toEqual([]);
    expect(check.theme).toMatchObject({ pieces: 4, percent: 15, collectionPrefix: 'class-' });
    await recompute();
    expect(await driftAlerts()).toEqual([]);
  });

  it('alerts when the theme editor changes the piece count, and resolves when undone', async () => {
    admin.setBonus = storeSetup(savedSettings({ set_bonus_threshold: 5 }));
    await recompute();
    const [opened] = await driftAlerts();
    expect(opened).toMatchObject({ status: 'open', severity: 'critical' });
    expect(opened?.message).toContain('promises the bonus at 5');

    admin.setBonus = storeSetup();
    await recompute();
    const [resolved] = await driftAlerts();
    expect(resolved).toMatchObject({ status: 'resolved', resolvedBy: 'system' });
  });

  it('flags a discount aimed at a different collection than the theme’s set', async () => {
    admin.setBonus = storeSetup(SETTINGS_DATA, (c) => (c === 'warden' ? 'hoodies' : `class-${c}`));
    const check = await get<SetBonusCheck>('/settings/set-bonus');
    expect(check.state).toBe('drift');
    expect(check.issues).toHaveLength(1);
    expect(check.issues[0]?.message).toContain('class-warden');
  });

  it('follows the theme’s collection prefix', async () => {
    admin.setBonus = storeSetup(savedSettings({ class_collection_prefix: 'set-' }));
    const check = await get<SetBonusCheck>('/settings/set-bonus');
    expect(check.issues).toHaveLength(4);
    expect(check.issues[0]?.message).toContain('set-vanguard');
  });
});

describe('catalog: what the theme shows ↔ what the app measures', () => {
  it('every class has a product in all six Armory slots', async () => {
    const setHealth = await get<SetHealthView[]>('/dashboard/sets');
    expect(setHealth.map((s) => s.heroClass)).toEqual([...HERO_CLASSES]);
    for (const set of setHealth) {
      expect(set.slots.map((s) => s.slot)).toEqual([...SLOTS]);
      expect(set.slots.filter((s) => s.state === 'missing')).toEqual([]);
    }
  });

  it('deleting products in admin breaks the set', async () => {
    expect((await setOf('chaplain'))?.anyStockSlots).toBe(6);
    const doomed = ['chaplain-replica-lantern', 'vigil-cloak', 'candlehood-beanie'];
    for (const handle of doomed) {
      await send('products/delete', { id: numericId(product(handle).shopifyProductId) });
    }
    await recompute();
    expect(await setOf('chaplain')).toMatchObject({ status: 'broken', anyStockSlots: 3 });
    // The rows stay: drops and sales history point at their variants.
    expect(await variantsOf('vigil-cloak')).not.toEqual([]);
    const log = await harness.ctx.scopeFor(shopId).activity.list({ limit: 20 });
    expect(log.items.filter((e) => e.action === 'product.deleted')).toHaveLength(3);
  });

  it('a product created in admin is tracked, with its stock', async () => {
    const payload = {
      id: 8_000_000_000_001,
      title: 'Vanguard Tower Shield Pin',
      handle: 'vanguard-tower-shield-pin',
      tags: 'class:vanguard, slot:trinket, rarity:rare, floor:forge',
      status: 'active',
      variants: [
        {
          id: 8_000_000_000_002,
          title: 'Default Title',
          sku: 'VG-PIN',
          price: '450.00',
          inventory_item_id: 8_000_000_000_003,
          inventory_quantity: 7,
        },
      ],
    };
    await send('products/create', payload);
    expect(await variantsOf(payload.handle)).toMatchObject([{ available: 7 }]);

    admin.inventory.set('gid://shopify/InventoryItem/8000000000003', 3);
    admin.products.push({
      id: 'gid://shopify/Product/8000000000001',
      title: payload.title,
      handle: payload.handle,
      tags: payload.tags.split(', '),
      status: 'ACTIVE',
      featuredMedia: null,
      variants: {
        nodes: [
          {
            id: 'gid://shopify/ProductVariant/8000000000002',
            title: 'Default Title',
            sku: 'VG-PIN',
            price: '450.00',
            inventoryQuantity: 3,
            inventoryItem: { id: 'gid://shopify/InventoryItem/8000000000003' },
          },
        ],
      },
    });
    await send('inventory_levels/update', { inventory_item_id: 8_000_000_000_003, available: 3 });
    expect(await variantsOf(payload.handle)).toMatchObject([{ available: 3 }]);
  });

  it('a variant removed in admin no longer holds stock', async () => {
    const payload = productPayload('vanguard-guild-hoodie');
    expect(payload.variants.length).toBeGreaterThan(1);
    const [removed, ...kept] = payload.variants;
    const removedGid = `gid://shopify/ProductVariant/${removed!.id}`;
    const before = await variantsOf('vanguard-guild-hoodie');
    expect(before.find((v) => v.gid === removedGid)?.available).toBeGreaterThan(0);

    await send('products/update', { ...payload, variants: kept });

    const after = await variantsOf('vanguard-guild-hoodie');
    expect(after).toHaveLength(before.length);
    for (const v of after) {
      const was = before.find((b) => b.gid === v.gid)?.available;
      expect(v.available).toBe(v.gid === removedGid ? 0 : was);
    }
  });
});
