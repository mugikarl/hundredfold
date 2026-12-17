import { and, eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  ActivityEntry,
  AlertView,
  ApiErrorBody,
  ApiSuccess,
  CursorPage,
  DashboardDemand,
  DashboardOverview,
  SetHealthView,
  DropDetail,
  DropInputDraft,
  RecomputeResult,
  SetBonusCheck,
  SettingsView,
} from '@drop-planner/shared';
import { DEFAULT_SETTINGS } from '@drop-planner/shared';
import { closeDb, getDb, schema } from '../../src/db/client';
import { forShop } from '../../src/db/scoped';
import { recomputeAllShops } from '../../src/jobs/scheduler';
import { runRecompute } from '../../src/services/recomputeService';
import { syncCatalog } from '../../src/services/syncService';
import { buildTestApp, sessionTokenFor } from './helpers/app';
import { createShop, resetData } from './helpers/db';
import { fakeAdmin, loadCsvCatalog } from './helpers/fakeAdmin';

const SHOP = 'recompute-shop.myshopify.com';
const DAY = 86_400_000;
const HOUR = 3_600_000;
const NOW = Date.now();
const at = (days: number) => new Date(NOW + days * DAY).toISOString();
const catalog = loadCsvCatalog();
const gid = (handle: string, title = 'Default Title') => {
  const v = catalog.find((p) => p.handle === handle)?.variants.find((x) => x.title === title);
  if (!v) throw new Error(`${handle}/${title}`);
  return v.shopifyVariantId;
};

let harness: ReturnType<typeof buildTestApp>;
let fake: ReturnType<typeof fakeAdmin>;
let shopId: number;
let token: string;

const data = <T>(res: request.Response) => (res.body as ApiSuccess<T>).data;
const error = (res: request.Response) => (res.body as ApiErrorBody).error;
function api(
  method: 'get' | 'post' | 'put' | 'patch',
  path: string,
  body?: unknown,
  bearer = token,
) {
  const req = request(harness.app)[method](`/api${path}`).set('Authorization', `Bearer ${bearer}`);
  return body === undefined ? req : req.send(body as object);
}

const db = () => getDb();
const { products, variants, alerts, schedulerRuns, salesEvents, demandScores } = schema;

async function variantIds(handles: string[]): Promise<number[]> {
  const rows = await db()
    .select({ id: variants.id })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.shopId, shopId), inArray(products.handle, handles)));
  return rows.map((r) => r.id);
}

async function setStock(handles: string[], qty: number): Promise<void> {
  await db()
    .update(variants)
    .set({ availableQty: qty })
    .where(inArray(variants.id, await variantIds(handles)));
}

/** Every class product comfortably stocked, so only the conditions a test sets up alert. */
async function stockEverything(): Promise<void> {
  await db().update(variants).set({ availableQty: 50 }).where(eq(variants.shopId, shopId));
}

const BROKEN_CHAPLAIN = ['chaplain-replica-lantern', 'vigil-cloak', 'candlehood-beanie'];

async function liveDrop(overrides: Partial<DropInputDraft> = {}): Promise<DropDetail> {
  const input: DropInputDraft = {
    name: 'The Ashen Forge Update',
    eventName: 'The Ashen Forge update',
    floor: 'forge',
    launchAt: at(-1),
    endAt: at(6),
    notes: '',
    items: [
      {
        shopifyVariantId: gid('vanguard-guild-hoodie', 'M'),
        stockCap: 60,
        preorderEnabled: false,
        preorderCap: 0,
      },
      {
        shopifyVariantId: gid('ironjaw-plush'),
        stockCap: 60,
        preorderEnabled: false,
        preorderCap: 0,
      },
    ],
    ...overrides,
  };
  const created = data<DropDetail>(await api('post', '/drops', input));
  await api('post', `/drops/${created.id}/transition`, { to: 'scheduled' });
  return created;
}

async function sell(
  handle: string,
  title: string,
  quantity: number,
  hoursAgo: number,
  setPurchase = false,
) {
  const [variantId] = await variantIds([handle]).then(async () => {
    const rows = await db()
      .select({ id: variants.id })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(
        and(eq(products.shopId, shopId), eq(products.handle, handle), eq(variants.title, title)),
      );
    return rows.map((r) => r.id);
  });
  await db()
    .insert(salesEvents)
    .values({
      shopId,
      variantId: variantId ?? 0,
      orderId: `gid://shopify/Order/${handle}-${hoursAgo}-${quantity}`,
      quantity,
      wasSetPurchase: setPurchase,
      occurredAt: new Date(NOW - hoursAgo * HOUR),
    });
}

const recompute = () => runRecompute(harness.ctx, shopId, 'manual');

async function alertsOf(type: string) {
  return db()
    .select()
    .from(alerts)
    .where(and(eq(alerts.shopId, shopId), eq(alerts.type, type as 'SET_BROKEN')));
}

beforeEach(async () => {
  await resetData();
  fake = fakeAdmin(catalog);
  harness = buildTestApp({ adminApi: fake.factory });
  shopId = await createShop(SHOP);
  await harness.ctx.scopeFor(shopId).settings.ensureDefaults();
  // Each test starts from a synced shop that has never been recalculated.
  const queue = harness.ctx.recomputeQueue;
  harness.ctx.recomputeQueue = { ...queue, run: () => Promise.resolve() };
  await syncCatalog(harness.ctx, { id: shopId, shopDomain: SHOP }, { mode: 'full' });
  harness.ctx.recomputeQueue = queue;
  await stockEverything();
  token = sessionTokenFor(SHOP);
});
afterAll(closeDb);

describe('recompute job', () => {
  it('moves a due drop live (as system), scores every item and keeps history', async () => {
    const drop = await liveDrop();
    await sell('vanguard-guild-hoodie', 'M', 6, 10, true);
    await sell('ironjaw-plush', 'Default Title', 1, 30);

    const first = await recompute();
    expect(first).toMatchObject({ transitions: 1, scoredItems: 2 });

    const detail = data<DropDetail>(await api('get', `/drops/${drop.id}`));
    expect(detail.status).toBe('live');
    const transition = detail.activity.find(
      (a) => a.action === 'drop.status_changed' && a.actorType === 'system',
    );
    expect(transition?.diff).toEqual({
      before: { status: 'scheduled' },
      after: { status: 'live', reason: 'Launch time reached' },
    });

    const hoodie = detail.items.find((i) => i.variant.product.handle === 'vanguard-guild-hoodie');
    const plush = detail.items.find((i) => i.variant.product.handle === 'ironjaw-plush');
    expect(hoodie?.unitsSold).toBe(6);
    expect(hoodie?.latestScore?.score).toBeGreaterThan(plush?.latestScore?.score ?? 100);
    // The breakdown adds up to the score, and the weights are the shop's.
    const factors = hoodie?.latestScore?.factors ?? [];
    expect(Math.round(factors.reduce((n, f) => n + f.contribution, 0))).toBe(
      hoodie?.latestScore?.score,
    );
    expect(factors.map((f) => f.weight)).toEqual(Object.values(DEFAULT_SETTINGS.weights));
    // Set pull: the hoodie's only order was a set purchase.
    expect(factors.find((f) => f.key === 'setPull')?.raw).toBe(1);

    await recompute();
    expect(
      await db().select().from(demandScores).where(eq(demandScores.shopId, shopId)),
    ).toHaveLength(4);
    expect((await recompute()).transitions).toBe(0);
  });

  it('a drop whose whole window passed goes live and ends in one run, logged as two steps', async () => {
    const drop = await liveDrop({ launchAt: at(-10), endAt: at(-3) });
    // An ended drop cannot be scheduled through the API (end date has passed), so the
    // fixture schedules it directly.
    await db()
      .update(schema.drops)
      .set({ status: 'scheduled' })
      .where(eq(schema.drops.id, drop.id));

    expect((await recompute()).transitions).toBe(2);
    const detail = data<DropDetail>(await api('get', `/drops/${drop.id}`));
    expect(detail.status).toBe('ended');
    expect(
      detail.activity.filter((a) => a.actorType === 'system').map((a) => a.diff?.after?.status),
    ).toEqual(['ended', 'live']);
  });

  it('records the run, and a failing run is marked failed and frees the lock', async () => {
    await recompute();
    const broken = buildTestApp({
      adminApi: fakeAdmin(catalog).factory,
      scopeFor: (id) => {
        const scope = forShop(id);
        return {
          ...scope,
          metrics: { ...scope.metrics, setProducts: () => Promise.reject(new Error('boom')) },
        };
      },
    });
    await expect(runRecompute(broken.ctx, shopId, 'cron')).rejects.toThrow('boom');

    const runs = await db().select().from(schedulerRuns).where(eq(schedulerRuns.shopId, shopId));
    expect(runs.map((r) => [r.trigger, r.status, r.error])).toEqual([
      ['manual', 'succeeded', null],
      ['cron', 'failed', 'boom'],
    ]);
    expect(await harness.ctx.shops.claimRecomputeLock(shopId, new Date(), 1000)).toBe(true);
  });
});

describe('set health alerts', () => {
  it('a broken Chaplain set opens one critical alert naming the blocking slots', async () => {
    await setStock(BROKEN_CHAPLAIN, 0);
    await recompute();
    await recompute();

    const open = await alertsOf('SET_BROKEN');
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ severity: 'critical', status: 'open', heroClass: 'chaplain' });
    expect(open[0]?.message).toMatch(
      /^Chaplain set broken: only 3 of 6 slots have stock, 4 needed/,
    );
    expect(open[0]?.message).toContain("Weapon (Chaplain's Vigil Lantern (Replica), out)");
    expect(open[0]?.message).toContain('Vigil Cloak');
  });

  it('restocking resolves the alert automatically, as system', async () => {
    await setStock(BROKEN_CHAPLAIN, 0);
    await recompute();
    await setStock(BROKEN_CHAPLAIN, 30);
    const result = await recompute();
    expect(result.alertsResolved).toBe(1);

    const [alert] = await alertsOf('SET_BROKEN');
    expect(alert).toMatchObject({ status: 'resolved', resolvedBy: 'system' });
    const log = data<CursorPage<ActivityEntry>>(
      await api('get', `/activity?entityType=alert&entityId=${alert?.id}`),
    );
    expect(log.items.map((e) => [e.action, e.actorType])).toEqual([
      ['alert.resolved', 'system'],
      ['alert.opened', 'system'],
    ]);
  });

  it('one slot running low puts the set at risk, not broken', async () => {
    await setStock(['chaplain-replica-lantern', 'vigil-cloak'], 0);
    await setStock(['candlehood-beanie'], 2);
    await recompute();
    expect(await alertsOf('SET_BROKEN')).toHaveLength(0);
    expect((await alertsOf('SET_AT_RISK'))[0]).toMatchObject({
      severity: 'warning',
      heroClass: 'chaplain',
    });
  });
});

describe('set bonus drift', () => {
  const themeFiles = (pieces: number, percent: number) => ({
    nodes: [
      {
        name: 'Hundredfold',
        files: {
          nodes: [
            {
              filename: 'config/settings_data.json',
              body: {
                content: `/* auto-generated */\n${JSON.stringify({
                  current: { set_bonus_threshold: pieces, set_bonus_percent: percent },
                })}`,
              },
            },
            { filename: 'config/settings_schema.json', body: { content: '[]' } },
          ],
        },
      },
    ],
  });
  const setDiscount = (heroClass: string, quantity = 4, percentage = 0.15) => ({
    discount: {
      __typename: 'DiscountAutomaticBasic',
      title: `${heroClass} set bonus`,
      minimumRequirement: {
        __typename: 'DiscountMinimumQuantity',
        greaterThanOrEqualToQuantity: String(quantity),
      },
      customerGets: {
        value: { __typename: 'DiscountPercentage', percentage },
        items: {
          __typename: 'DiscountCollections',
          collections: {
            nodes: [{ title: `${heroClass} set`, handle: `class-${heroClass.toLowerCase()}` }],
          },
        },
      },
    },
  });
  const classes = ['Vanguard', 'Arcanist', 'Warden', 'Chaplain'];

  it('opens one alert while a discount is missing, keeps it through an outage, resolves once fixed', async () => {
    fake.setBonus = {
      themes: themeFiles(4, 15),
      discountNodes: { nodes: classes.slice(0, 3).map((c) => setDiscount(c)) },
    };
    await recompute();
    const [opened] = await alertsOf('SET_BONUS_DRIFT');
    expect(opened?.status).toBe('open');
    expect(opened?.severity).toBe('critical');
    expect(opened?.message).toContain('for Chaplain');

    // Shopify unreachable / no access: the alert is left as it was, not resolved.
    const working = fake.setBonus;
    fake.setBonus = undefined;
    await recompute();
    expect((await alertsOf('SET_BONUS_DRIFT')).map((a) => a.status)).toEqual(['open']);

    fake.setBonus = { ...working, discountNodes: { nodes: classes.map((c) => setDiscount(c)) } };
    await recompute();
    const [resolved] = await alertsOf('SET_BONUS_DRIFT');
    expect(resolved?.status).toBe('resolved');
    expect(resolved?.resolvedBy).toBe('system');
  });

  it('GET /api/settings/set-bonus compares theme, discounts and set size', async () => {
    fake.setBonus = {
      themes: themeFiles(4, 15),
      discountNodes: { nodes: classes.map((c) => setDiscount(c, 4, 0.1)) },
    };
    const check = data<SetBonusCheck>(await api('get', '/settings/set-bonus'));
    expect(check.state).toBe('drift');
    expect(check.theme).toEqual(expect.objectContaining({ pieces: 4, percent: 15 }));
    expect(check.discounts).toHaveLength(4);
    expect(check.issues).toHaveLength(4);
    expect(check.issues[0]?.message).toContain('takes 10% off');

    fake.setBonus = undefined;
    const unavailable = data<SetBonusCheck>(await api('get', '/settings/set-bonus'));
    expect(unavailable.state).toBe('unavailable');
    expect(unavailable.reason).toContain('needs access');
  });
});

describe('alerts API', () => {
  async function brokenAlert(): Promise<AlertView> {
    await setStock(BROKEN_CHAPLAIN, 0);
    await recompute();
    const list = data<AlertView[]>(await api('get', '/alerts'));
    const alert = list.find((a) => a.type === 'SET_BROKEN');
    if (!alert) throw new Error('no SET_BROKEN alert');
    return alert;
  }

  it('acknowledge keeps it listed and survives later runs; it is logged as staff', async () => {
    const alert = await brokenAlert();
    const res = await api('post', `/alerts/${alert.id}/acknowledge`);
    expect(data<AlertView>(res)).toMatchObject({ id: alert.id, status: 'acknowledged' });
    // Idempotent.
    expect((await api('post', `/alerts/${alert.id}/acknowledge`)).status).toBe(200);

    await recompute();
    const after = data<AlertView[]>(await api('get', '/alerts')).find((a) => a.id === alert.id);
    expect(after?.status).toBe('acknowledged');

    const log = data<CursorPage<ActivityEntry>>(await api('get', '/activity?actor=staff'));
    expect(log.items.map((e) => e.action)).toEqual(['alert.acknowledged']);
  });

  it('staff resolve while the condition still holds: the next run opens a fresh alert', async () => {
    const alert = await brokenAlert();
    const res = await api('post', `/alerts/${alert.id}/resolve`);
    expect(data<AlertView>(res)).toMatchObject({ status: 'resolved', resolvedBy: 'staff' });
    expect((await api('post', `/alerts/${alert.id}/acknowledge`)).status).toBe(409);

    await recompute();
    const open = data<AlertView[]>(await api('get', '/alerts')).filter(
      (a) => a.type === 'SET_BROKEN',
    );
    expect(open).toHaveLength(1);
    expect(open[0]?.id).not.toBe(alert.id);
    expect(data<AlertView[]>(await api('get', '/alerts?status=resolved')).map((a) => a.id)).toEqual(
      [alert.id],
    );
  });

  it('another shop cannot see or touch the alert', async () => {
    const alert = await brokenAlert();
    await createShop('other.myshopify.com');
    const other = sessionTokenFor('other.myshopify.com');
    expect((await api('post', `/alerts/${alert.id}/resolve`, undefined, other)).status).toBe(404);
    expect(data<AlertView[]>(await api('get', '/alerts', undefined, other))).toEqual([]);
  });
});

describe('POST /api/jobs/recompute', () => {
  it('is single-flight: 409 while another run holds the lock', async () => {
    await harness.ctx.shops.claimRecomputeLock(shopId, new Date(), 60_000);
    const busy = await api('post', '/jobs/recompute');
    expect(busy.status).toBe(409);
    expect(error(busy).code).toBe('RECOMPUTE_IN_PROGRESS');

    await harness.ctx.shops.releaseRecomputeLock(shopId);
    const res = await api('post', '/jobs/recompute');
    expect(res.status).toBe(200);
    expect(data<RecomputeResult>(res).runId).toBeGreaterThan(0);
  });

  it('the scheduler pass skips a busy shop and runs the rest', async () => {
    const otherId = await createShop('second.myshopify.com');
    await harness.ctx.shops.claimRecomputeLock(otherId, new Date(), 60_000);
    expect(await recomputeAllShops(harness.ctx)).toEqual({ ran: 1, skipped: 1, failed: 0 });
  });
});

describe('GET /api/dashboard/*', () => {
  const dashboard = async () => ({
    ...data<DashboardOverview>(await api('get', '/dashboard/overview')),
    ...data<DashboardDemand>(await api('get', '/dashboard/demand')),
    setHealth: data<SetHealthView[]>(await api('get', '/dashboard/sets')),
    alerts: data<AlertView[]>(await api('get', '/alerts')),
  });

  it('before any run: set health computed from the catalog, nothing recalculated yet', async () => {
    await setStock(BROKEN_CHAPLAIN, 0);
    const dash = await dashboard();
    expect(dash.lastRecalculatedAt).toBeNull();
    expect(dash.setHealth.map((s) => [s.heroClass, s.status, s.computedAt])).toEqual([
      ['vanguard', 'healthy', null],
      ['arcanist', 'healthy', null],
      ['warden', 'healthy', null],
      ['chaplain', 'broken', null],
    ]);
    expect(dash.alerts).toEqual([]);
    expect(dash.leaderboard).toEqual([]);
  });

  it('after a run: KPIs, a sorted leaderboard and the upcoming timeline', async () => {
    await setStock(BROKEN_CHAPLAIN, 0);
    await liveDrop();
    await sell('vanguard-guild-hoodie', 'M', 6, 10);
    await sell('vanguard-guild-hoodie', 'M', 2, 24 * 9); // older than 7 days, not in the KPI
    await recompute();

    const dash = await dashboard();
    expect(dash.unitsSold7d).toBe(6);
    expect(dash.alerts[0]?.severity).toBe('critical');
    expect(dash.leaderboard.map((r) => r.variant.product.handle)).toEqual([
      'vanguard-guild-hoodie',
      'ironjaw-plush',
    ]);
    expect(dash.leaderboard[0]?.score).toBeGreaterThanOrEqual(dash.leaderboard[1]?.score ?? 0);
    expect(dash.upcomingDrops.map((d) => d.status)).toEqual(['live']);
    expect(dash.setHealth.every((s) => s.computedAt !== null)).toBe(true);
    expect(dash.lastRecalculatedAt).not.toBeNull();
  });
});

describe('settings API', () => {
  it('returns the defaults', async () => {
    const settings = data<SettingsView>(await api('get', '/settings'));
    expect(settings).toMatchObject(DEFAULT_SETTINGS);
  });

  it('weights must total 100, reported on weights.total', async () => {
    const res = await api('put', '/settings', {
      ...DEFAULT_SETTINGS,
      weights: { ...DEFAULT_SETTINGS.weights, velocity: 40 },
    });
    expect(res.status).toBe(422);
    expect(Object.keys(error(res).fields ?? {})).toEqual(['weights.total']);
  });

  it('logs exactly which knobs moved and rescores straight away', async () => {
    await liveDrop();
    const next = {
      ...DEFAULT_SETTINGS,
      weights: { ...DEFAULT_SETTINGS.weights, velocity: 35, setPull: 5 },
      lowStockPct: 30,
    };
    const res = await api('put', '/settings', next);
    expect(res.status).toBe(200);
    expect(data<SettingsView>(res)).toMatchObject(next);

    const log = data<CursorPage<ActivityEntry>>(await api('get', '/activity?entityType=settings'));
    expect(log.items).toHaveLength(1);
    expect(log.items[0]?.diff).toEqual({
      before: { 'weights.velocity': 25, 'weights.setPull': 15, lowStockPct: 20 },
      after: { 'weights.velocity': 35, 'weights.setPull': 5, lowStockPct: 30 },
    });
    const runs = await db().select().from(schedulerRuns).where(eq(schedulerRuns.shopId, shopId));
    expect(runs.map((r) => r.trigger)).toEqual(['manual']);

    // Saving the same values again changes nothing and logs nothing.
    await api('put', '/settings', next);
    expect(
      data<CursorPage<ActivityEntry>>(await api('get', '/activity?entityType=settings')).items,
    ).toHaveLength(1);
  });
});

describe('GET /api/activity', () => {
  it('filters by actor and pages with a cursor, newest first', async () => {
    await liveDrop();
    await recompute();
    const staff = data<CursorPage<ActivityEntry>>(
      await api('get', '/activity?actor=staff&limit=1'),
    );
    expect(staff.items.map((e) => e.action)).toEqual(['drop.status_changed']);
    expect(staff.nextCursor).not.toBeNull();

    const next = data<CursorPage<ActivityEntry>>(
      await api('get', `/activity?actor=staff&limit=1&cursor=${staff.nextCursor ?? ''}`),
    );
    expect(next.items.map((e) => e.action)).toEqual(['drop.created']);

    const system = data<CursorPage<ActivityEntry>>(await api('get', '/activity?actor=system'));
    expect(system.items.every((e) => e.actorType === 'system')).toBe(true);
  });
});
