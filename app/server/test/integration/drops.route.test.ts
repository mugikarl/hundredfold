import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  ApiErrorBody,
  ApiSuccess,
  DropDetail,
  DropInputDraft,
  DropSummary,
  ItemHistory,
  Page,
  VariantRef,
} from '@drop-planner/shared';
import { closeDb, getDb, schema } from '../../src/db/client';
import { syncCatalog } from '../../src/services/syncService';
import { buildTestApp, sessionTokenFor } from './helpers/app';
import { createShop, resetData } from './helpers/db';
import { fakeAdmin, loadCsvCatalog } from './helpers/fakeAdmin';

const SHOP = 'drops-shop.myshopify.com';
const DAY = 86_400_000;
const catalog = loadCsvCatalog();
const gid = (handle: string, title = 'Default Title') => {
  const v = catalog.find((p) => p.handle === handle)?.variants.find((x) => x.title === title);
  if (!v) throw new Error(`${handle}/${title}`);
  return v.shopifyVariantId;
};
// One fixed "now" per run, so repeated saves submit identical dates.
const NOW = Date.now();
const at = (days: number) => new Date(NOW + days * DAY).toISOString();

let harness: ReturnType<typeof buildTestApp>;
let shopId: number;
let token: string;

const data = <T>(res: request.Response) => (res.body as ApiSuccess<T>).data;
const error = (res: request.Response) => (res.body as ApiErrorBody).error;

function api(method: 'get' | 'post' | 'patch', path: string, body?: unknown, bearer = token) {
  const req = request(harness.app)[method](`/api${path}`).set('Authorization', `Bearer ${bearer}`);
  return body === undefined ? req : req.send(body as object);
}

function dropInput(overrides: Partial<DropInputDraft> = {}): DropInputDraft {
  return {
    name: 'The Ashen Forge Update',
    eventName: 'The Ashen Forge update',
    floor: 'forge',
    launchAt: at(2),
    endAt: at(9),
    notes: '',
    items: [
      {
        shopifyVariantId: gid('vanguard-guild-hoodie', 'M'),
        stockCap: 40,
        preorderEnabled: false,
        preorderCap: 0,
      },
      {
        shopifyVariantId: gid('ironjaw-plush'),
        stockCap: 20,
        preorderEnabled: true,
        preorderCap: 15,
      },
    ],
    ...overrides,
  };
}

async function createDrop(overrides: Partial<DropInputDraft> = {}) {
  const res = await api('post', '/drops', dropInput(overrides));
  expect(res.status).toBe(201);
  return data<DropDetail>(res);
}

beforeEach(async () => {
  await resetData();
  const admin = fakeAdmin(catalog);
  harness = buildTestApp({ adminApi: admin.factory });
  shopId = await createShop(SHOP);
  await harness.ctx.scopeFor(shopId).settings.ensureDefaults();
  await syncCatalog(harness.ctx, { id: shopId, shopDomain: SHOP }, { mode: 'full' });
  token = sessionTokenFor(SHOP);
});
afterAll(closeDb);

describe('POST /api/drops', () => {
  it('creates a draft drop with its items and logs who did it', async () => {
    const drop = await createDrop();
    expect(drop).toMatchObject({
      status: 'draft',
      itemCount: 2,
      allowedTransitions: ['scheduled', 'cancelled'],
    });
    expect(
      drop.items.map((i) => [
        i.variant.product.handle,
        i.stockCap,
        i.preorderEnabled,
        i.preorderCap,
      ]),
    ).toEqual([
      ['ironjaw-plush', 20, true, 15],
      ['vanguard-guild-hoodie', 40, false, 0],
    ]);
    expect(drop.activity[0]).toMatchObject({
      action: 'drop.created',
      actorType: 'staff',
      actorId: '7001',
    });
  });

  it('422s with field errors from the shared schema', async () => {
    const res = await api('post', '/drops', {
      ...dropInput({ endAt: at(1) }),
      items: [
        {
          shopifyVariantId: gid('ironjaw-plush'),
          stockCap: -5,
          preorderEnabled: false,
          preorderCap: 0,
        },
      ],
    });
    expect(res.status).toBe(422);
    expect(error(res).code).toBe('VALIDATION_FAILED');
    expect(Object.keys(error(res).fields ?? {}).sort()).toEqual(['endAt', 'items.0.stockCap']);
  });

  it('rejects a variant already in an overlapping drop, on that exact row', async () => {
    await createDrop({ name: 'Forge Week' });
    const res = await api(
      'post',
      '/drops',
      dropInput({
        name: 'Anniversary',
        launchAt: at(5),
        endAt: at(12),
        items: [
          {
            shopifyVariantId: gid('pip-plush', 'Pocket (12 cm)'),
            stockCap: 5,
            preorderEnabled: false,
            preorderCap: 0,
          },
          {
            shopifyVariantId: gid('vanguard-guild-hoodie', 'M'),
            stockCap: 5,
            preorderEnabled: false,
            preorderCap: 0,
          },
        ],
      }),
    );
    expect(res.status).toBe(422);
    expect(error(res).code).toBe('VARIANT_OVERLAP');
    expect(error(res).fields).toEqual({
      'items.1.shopifyVariantId': ['Already in “Forge Week”, whose dates overlap this drop.'],
    });
  });

  it('back-to-back windows do not overlap, and cancelled drops never block', async () => {
    const first = await createDrop({ launchAt: at(2), endAt: at(9) });
    await createDrop({ name: 'Next week', launchAt: at(9), endAt: at(16) });

    await api('post', `/drops/${first.id}/transition`, { to: 'cancelled' });
    await createDrop({ name: 'Replacement', launchAt: at(3), endAt: at(8) });
  });

  it('resolves a variant the app has not synced yet by fetching its product', async () => {
    const cloak = catalog.find((p) => p.handle === 'vigil-cloak');
    await getDb().delete(schema.products); // forget the catalog locally
    const drop = await createDrop({
      items: [
        {
          shopifyVariantId: cloak?.variants[0]?.shopifyVariantId ?? '',
          stockCap: 8,
          preorderEnabled: false,
          preorderCap: 0,
        },
      ],
    });
    expect(drop.items[0]?.variant.product).toMatchObject({
      handle: 'vigil-cloak',
      heroClass: 'chaplain',
      slot: 'cloak',
    });
  });

  it('a variant that does not exist in Shopify is a field error', async () => {
    const res = await api(
      'post',
      '/drops',
      dropInput({
        items: [
          {
            shopifyVariantId: 'gid://shopify/ProductVariant/1',
            stockCap: 1,
            preorderEnabled: false,
            preorderCap: 0,
          },
        ],
      }),
    );
    expect(res.status).toBe(422);
    expect(error(res).fields?.['items.0.shopifyVariantId']).toEqual([
      'This variant no longer exists in Shopify.',
    ]);
  });
});

describe('status machine (server-enforced)', () => {
  it('walks draft → scheduled → live → ended and logs each step', async () => {
    const drop = await createDrop();
    for (const to of ['scheduled', 'live', 'ended'] as const) {
      const res = await api('post', `/drops/${drop.id}/transition`, { to });
      expect(res.status).toBe(200);
      expect(data<DropDetail>(res).status).toBe(to);
    }
    const final = data<DropDetail>(await api('get', `/drops/${drop.id}`));
    expect(final.allowedTransitions).toEqual([]);
    expect(
      final.activity.filter((a) => a.action === 'drop.status_changed').map((a) => a.diff?.after),
    ).toEqual([{ status: 'ended' }, { status: 'live' }, { status: 'scheduled' }]);
  });

  it('rejects an invalid transition with 409 and a clear message', async () => {
    const drop = await createDrop();
    for (const to of ['scheduled', 'live', 'ended'] as const)
      await api('post', `/drops/${drop.id}/transition`, { to });

    const res = await api('post', `/drops/${drop.id}/transition`, { to: 'live' });
    expect(res.status).toBe(409);
    expect(error(res)).toMatchObject({
      code: 'INVALID_TRANSITION',
      message: 'Cannot move an ended drop to live. An ended drop is final.',
    });
  });

  it('cannot skip a step', async () => {
    const drop = await createDrop();
    const res = await api('post', `/drops/${drop.id}/transition`, { to: 'live' });
    expect(res.status).toBe(409);
    expect(error(res).message).toContain('Allowed next: scheduled, cancelled');
  });

  it('cannot schedule a drop with no products', async () => {
    const drop = await createDrop({ items: [] });
    const res = await api('post', `/drops/${drop.id}/transition`, { to: 'scheduled' });
    expect(res.status).toBe(409);
    expect(error(res).message).toBe('Add at least one product before scheduling this drop.');
  });

  it('rejects an unknown status value as a validation error', async () => {
    const drop = await createDrop();
    expect((await api('post', `/drops/${drop.id}/transition`, { to: 'archived' })).status).toBe(
      422,
    );
  });
});

describe('PATCH /api/drops/:id', () => {
  it('updates fields and items, keeps kept items (and their history), and logs a diff', async () => {
    const drop = await createDrop();
    const hoodieItem = drop.items.find((i) => i.variant.product.handle === 'vanguard-guild-hoodie');

    const res = await api(
      'patch',
      `/drops/${drop.id}`,
      dropInput({
        name: 'The Ashen Forge Update (extended)',
        items: [
          {
            shopifyVariantId: gid('vanguard-guild-hoodie', 'M'),
            stockCap: 60,
            preorderEnabled: false,
            preorderCap: 0,
          },
          {
            shopifyVariantId: gid('forgeguard-cape', 'S/M'),
            stockCap: 10,
            preorderEnabled: false,
            preorderCap: 0,
          },
        ],
      }),
    );
    expect(res.status).toBe(200);
    const updated = data<DropDetail>(res);
    expect(
      updated.items.find((i) => i.variant.product.handle === 'vanguard-guild-hoodie')?.id,
    ).toBe(hoodieItem?.id);
    expect(updated.items.map((i) => i.variant.product.handle).sort()).toEqual([
      'forgeguard-cape',
      'vanguard-guild-hoodie',
    ]);

    const entry = updated.activity.find((a) => a.action === 'drop.updated');
    expect(entry?.diff).toEqual({
      before: { name: 'The Ashen Forge Update' },
      after: {
        name: 'The Ashen Forge Update (extended)',
        items: {
          added: ['Forgeguard Cape / S/M'],
          removed: ['Ironjaw Plush'],
          changed: [
            {
              label: 'Vanguard Guild Hoodie / M',
              before: { stockCap: 40 },
              after: { stockCap: 60 },
            },
          ],
        },
      },
    });
  });

  it('a save without changes logs nothing', async () => {
    const drop = await createDrop();
    await api('patch', `/drops/${drop.id}`, dropInput());
    const detail = data<DropDetail>(await api('get', `/drops/${drop.id}`));
    expect(detail.activity.map((a) => a.action)).toEqual(['drop.created']);
  });

  it('a drop does not overlap with itself when its dates move', async () => {
    const drop = await createDrop();
    expect((await api('patch', `/drops/${drop.id}`, dropInput({ endAt: at(10) }))).status).toBe(
      200,
    );
  });

  it('ended and cancelled drops are locked', async () => {
    const drop = await createDrop();
    await api('post', `/drops/${drop.id}/transition`, { to: 'cancelled' });
    const res = await api('patch', `/drops/${drop.id}`, dropInput());
    expect(res.status).toBe(409);
    expect(error(res).code).toBe('DROP_LOCKED');
  });
});

describe('GET /api/drops', () => {
  it('filters by status, floor and text, and paginates', async () => {
    await createDrop({ name: 'Forge Week', floor: 'forge' });
    const archive = await createDrop({
      name: 'Sunken Archive Reprint',
      eventName: 'Archive reprint',
      floor: 'archive',
      items: [
        {
          shopifyVariantId: gid('arcanist-sigil-tee', 'M'),
          stockCap: 10,
          preorderEnabled: false,
          preorderCap: 0,
        },
      ],
    });
    await api('post', `/drops/${archive.id}/transition`, { to: 'scheduled' });

    const list = (qs: string) => api('get', `/drops?${qs}`).then((r) => data<Page<DropSummary>>(r));
    expect((await list('status=scheduled')).items.map((d) => d.name)).toEqual([
      'Sunken Archive Reprint',
    ]);
    expect((await list('floor=forge')).items.map((d) => d.name)).toEqual(['Forge Week']);
    expect((await list('q=reprint')).items.map((d) => d.name)).toEqual(['Sunken Archive Reprint']);
    const page = await list('pageSize=1&page=2');
    expect(page).toMatchObject({ total: 2, page: 2, pageSize: 1 });
    expect(page.items).toHaveLength(1);
  });

  it('LIKE wildcards in search are literal', async () => {
    await createDrop({ name: 'Forge Week' });
    expect((await api('get', '/drops?q=%25').then((r) => data<Page<DropSummary>>(r))).total).toBe(
      0,
    );
  });
});

describe('tenant isolation', () => {
  it('another shop cannot read or edit this shop’s drop', async () => {
    const drop = await createDrop();
    await createShop('other.myshopify.com');
    const other = sessionTokenFor('other.myshopify.com');
    expect((await api('get', `/drops/${drop.id}`, undefined, other)).status).toBe(404);
    expect((await api('patch', `/drops/${drop.id}`, dropInput(), other)).status).toBe(404);
    expect(
      (await api('post', `/drops/${drop.id}/transition`, { to: 'cancelled' }, other)).status,
    ).toBe(404);
    expect(data<Page<DropSummary>>(await api('get', '/drops', undefined, other)).total).toBe(0);
  });
});

describe('GET /api/catalog/class/:class', () => {
  it('returns the class’s variants in Armory slot order', async () => {
    const res = await api('get', '/catalog/class/vanguard');
    const variants = data<VariantRef[]>(res);
    const slots = [...new Set(variants.map((v) => v.product.slot))];
    expect(slots).toEqual(['head', 'body', 'cloak', 'weapon', 'trinket', 'companion']);
    expect(variants.every((v) => v.product.heroClass === 'vanguard')).toBe(true);
  });

  it('rejects an unknown class', async () => {
    expect((await api('get', '/catalog/class/paladin')).status).toBe(422);
  });
});

describe('sales attribution and history', () => {
  it('counts in-window sales plus preorders, ignoring sales outside the drop', async () => {
    const drop = await createDrop({ launchAt: at(-2), endAt: at(5) });
    const hoodie = drop.items.find((i) => i.variant.product.handle === 'vanguard-guild-hoodie');
    const variantId = hoodie?.variant.id ?? 0;
    const sale = (orderId: string, daysFromNow: number, quantity: number, isPreorder = false) => ({
      shopId,
      variantId,
      orderId,
      quantity,
      isPreorder,
      occurredAt: new Date(Date.now() + daysFromNow * DAY),
    });
    await getDb()
      .insert(schema.salesEvents)
      .values([sale('o1', -1, 3), sale('o2', -0.5, 2), sale('o3', -30, 9), sale('o4', 10, 9)]);

    const detail = data<DropDetail>(await api('get', `/drops/${drop.id}`));
    expect(detail.items.find((i) => i.id === hoodie?.id)?.unitsSold).toBe(5);
    expect(detail.unitsSold).toBe(5);

    const history = data<ItemHistory>(
      await api('get', `/drops/${drop.id}/items/${hoodie?.id ?? 0}/history`),
    );
    expect(history.bucketHours).toBe(1);
    expect(history.velocity.reduce((n, b) => n + b.units, 0)).toBe(5);
  });

  it('the chart total matches units sold: pre-launch sales count only as preorders', async () => {
    const drop = await createDrop({ launchAt: at(2), endAt: at(5) });
    const hoodie = drop.items.find((i) => i.variant.product.handle === 'vanguard-guild-hoodie');
    const sale = (orderId: string, quantity: number, isPreorder: boolean) => ({
      shopId,
      variantId: hoodie?.variant.id ?? 0,
      orderId,
      quantity,
      isPreorder,
      occurredAt: new Date(),
    });
    await getDb()
      .insert(schema.salesEvents)
      .values([sale('p1', 2, true), sale('p2', 7, false)]);

    const detail = data<DropDetail>(await api('get', `/drops/${drop.id}`));
    const history = data<ItemHistory>(
      await api('get', `/drops/${drop.id}/items/${hoodie?.id ?? 0}/history`),
    );
    expect(detail.items.find((i) => i.id === hoodie?.id)?.unitsSold).toBe(2);
    expect(history.velocity.reduce((n, b) => n + b.units, 0)).toBe(2);
  });

  it('404s for an item from another drop', async () => {
    const a = await createDrop();
    const b = await createDrop({
      name: 'Other',
      items: [
        {
          shopifyVariantId: gid('pip-plush', 'Pocket (12 cm)'),
          stockCap: 1,
          preorderEnabled: false,
          preorderCap: 0,
        },
      ],
    });
    const res = await api('get', `/drops/${a.id}/items/${b.items[0]?.id ?? 0}/history`);
    expect(res.status).toBe(404);
  });
});
