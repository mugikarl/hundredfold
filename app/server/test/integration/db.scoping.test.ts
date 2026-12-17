import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { DEFAULT_SETTINGS } from '@drop-planner/shared';
import { closeDb, getDb, isDuplicateKeyError, schema } from '../../src/db/client';
import { forShop } from '../../src/db/scoped';
import { shopsRepository } from '../../src/db/shops';
import type { DesiredAlert } from '../../src/domain/alertRules';
import { countRows, createShop, createVariant, resetData } from './helpers/db';

const lowStock = (key: string): DesiredAlert => ({
  type: 'LOW_STOCK',
  severity: 'warning',
  dedupeKey: key,
  subject: 'Test item · low stock',
  message: 'Low',
  dropId: null,
  variantId: null,
  heroClass: null,
});

beforeEach(resetData);
afterAll(closeDb);

describe('shop scoping', () => {
  it('a shop never sees another shop’s alerts or activity', async () => {
    const a = forShop(await createShop());
    const b = forShop(await createShop());
    await a.alerts.open(lowStock('LOW_STOCK:x'));
    await a.activity.record({
      actorType: 'system',
      entityType: 'job',
      action: 'recompute.finished',
    });

    expect(await b.alerts.listActive()).toEqual([]);
    expect((await b.activity.list({ limit: 50 })).items).toEqual([]);
    expect(await a.alerts.listActive()).toHaveLength(1);
  });

  it('updates through one shop cannot touch another shop’s rows', async () => {
    const a = forShop(await createShop());
    const b = forShop(await createShop());
    const id = await a.alerts.open(lowStock('LOW_STOCK:y'));

    await b.alerts.resolve([id], 'staff', new Date());
    await b.alerts.acknowledge(id, new Date());

    expect((await a.alerts.findById(id))?.status).toBe('open');
    expect(await b.alerts.findById(id)).toBeNull();
  });
});

describe('alert dedupe is enforced by the database', () => {
  it('rejects a second open alert for the same condition, allows one after resolve', async () => {
    const scope = forShop(await createShop());
    const first = await scope.alerts.open(lowStock('LOW_STOCK:drop:1:variant:1'));

    const duplicate = await scope.alerts
      .open(lowStock('LOW_STOCK:drop:1:variant:1'))
      .catch((e: unknown) => e);
    expect(isDuplicateKeyError(duplicate)).toBe(true);

    // Acknowledged still counts as active.
    await scope.alerts.acknowledge(first, new Date());
    const stillDuplicate = await scope.alerts
      .open(lowStock('LOW_STOCK:drop:1:variant:1'))
      .catch((e: unknown) => e);
    expect(isDuplicateKeyError(stillDuplicate)).toBe(true);

    await scope.alerts.resolve([first], 'system', new Date());
    await expect(
      scope.alerts.open(lowStock('LOW_STOCK:drop:1:variant:1')),
    ).resolves.toBeGreaterThan(first);
  });

  it('the same condition may be open in two different shops', async () => {
    const a = forShop(await createShop());
    const b = forShop(await createShop());
    await a.alerts.open(lowStock('SET_BROKEN:class:chaplain'));
    await expect(b.alerts.open(lowStock('SET_BROKEN:class:chaplain'))).resolves.toBeTypeOf(
      'number',
    );
  });

  it('reopening an escalated acknowledged alert clears the acknowledgement', async () => {
    const scope = forShop(await createShop());
    const id = await scope.alerts.open(lowStock('LOW_STOCK:z'));
    await scope.alerts.acknowledge(id, new Date());
    await scope.alerts.update(id, {
      severity: 'critical',
      message: 'Sold out',
      subject: 'Test item · low stock',
      reopen: true,
    });
    const row = await scope.alerts.findById(id);
    expect(row).toMatchObject({ status: 'open', severity: 'critical', acknowledgedAt: null });
  });

  it('lists critical alerts first', async () => {
    const scope = forShop(await createShop());
    await scope.alerts.open({ ...lowStock('a'), severity: 'info' });
    await scope.alerts.open({ ...lowStock('b'), severity: 'critical' });
    await scope.alerts.open({ ...lowStock('c'), severity: 'warning' });
    expect((await scope.alerts.listActive()).map((a) => a.severity)).toEqual([
      'critical',
      'warning',
      'info',
    ]);
  });
});

describe('settings', () => {
  it('creates defaults once and saves changes', async () => {
    const scope = forShop(await createShop());
    expect(await scope.settings.find()).toBeNull();
    expect(await scope.settings.get()).toEqual(DEFAULT_SETTINGS);

    await scope.settings.ensureDefaults();
    const weights = { sellThrough: 40, velocity: 20, preorder: 10, proximity: 10, setPull: 20 };
    await scope.settings.save({ ...DEFAULT_SETTINGS, weights });
    await scope.settings.ensureDefaults(); // must not overwrite
    expect((await scope.settings.get()).weights).toEqual(weights);
  });

  it('the database rejects weights that do not total 100', async () => {
    const scope = forShop(await createShop());
    const bad = { ...DEFAULT_SETTINGS, weights: { ...DEFAULT_SETTINGS.weights, velocity: 50 } };
    await expect(scope.settings.save(bad)).rejects.toThrow();
  });
});

describe('activity pagination', () => {
  it('pages newest first with a stable cursor', async () => {
    const scope = forShop(await createShop());
    for (let i = 0; i < 5; i++) {
      await scope.activity.record({
        actorType: 'staff',
        actorId: '1',
        entityType: 'drop',
        entityId: i,
        action: 'drop.updated',
      });
    }
    const first = await scope.activity.list({ limit: 2 });
    expect(first.items.map((e) => e.entityId)).toEqual(['4', '3']);
    const second = await scope.activity.list({ limit: 2, cursor: first.nextCursor ?? undefined });
    expect(second.items.map((e) => e.entityId)).toEqual(['2', '1']);
    const third = await scope.activity.list({ limit: 2, cursor: second.nextCursor ?? undefined });
    expect(third.items.map((e) => e.entityId)).toEqual(['0']);
    expect(third.nextCursor).toBeNull();
  });

  it('orders by time, not insertion, so backdated entries sort into place', async () => {
    const scope = forShop(await createShop());
    for (const id of ['old', 'new', 'backdated']) {
      await scope.activity.record({
        actorType: 'system',
        entityType: 'drop',
        entityId: id,
        action: 'drop.created',
      });
    }
    // The last insert happened "two days ago" (as the synthetic seed writes history).
    await getDb()
      .update(schema.activityLog)
      .set({ createdAt: new Date(Date.now() - 2 * 86_400_000) })
      .where(eq(schema.activityLog.entityId, 'backdated'));

    const first = await scope.activity.list({ limit: 2 });
    expect(first.items.map((e) => e.entityId)).toEqual(['new', 'old']);
    const rest = await scope.activity.list({ limit: 2, cursor: first.nextCursor ?? undefined });
    expect(rest.items.map((e) => e.entityId)).toEqual(['backdated']);
    expect(rest.nextCursor).toBeNull();
  });

  it('filters by actor and entity', async () => {
    const scope = forShop(await createShop());
    await scope.activity.recordMany([
      {
        actorType: 'webhook',
        actorId: 'orders/create',
        entityType: 'order',
        action: 'order.recorded',
      },
      {
        actorType: 'staff',
        actorId: '9',
        entityType: 'settings',
        action: 'settings.updated',
        diff: { before: { setSize: 4 }, after: { setSize: 5 } },
      },
    ]);
    const staff = await scope.activity.list({ limit: 50, actor: 'staff' });
    expect(staff.items).toHaveLength(1);
    expect(staff.items[0]?.diff).toEqual({ before: { setSize: 4 }, after: { setSize: 5 } });
  });
});

describe('shops', () => {
  it('shop/redact deletes every row the shop owns via cascade', async () => {
    const shopId = await createShop();
    const other = await createShop();
    const { variantId } = await createVariant(shopId);
    await createVariant(other);
    const db = getDb();
    const [drop] = await db
      .insert(schema.drops)
      .values({
        shopId,
        name: 'D',
        eventName: 'E',
        launchAt: new Date('2026-12-01'),
        endAt: new Date('2026-12-08'),
        notes: '',
      })
      .$returningId();
    await db.insert(schema.dropItems).values({ shopId, dropId: drop!.id, variantId, stockCap: 10 });
    await forShop(shopId).alerts.open(lowStock('k'));
    await forShop(shopId).settings.ensureDefaults();

    await shopsRepository(db).deleteWithAllData(shopId);

    expect(await countRows('drops')).toBe(0);
    expect(await countRows('dropItems')).toBe(0);
    expect(await countRows('alerts')).toBe(0);
    expect(await countRows('settings')).toBe(0);
    // The other shop is untouched.
    expect(await countRows('variants')).toBe(1);
  });

  it('the drop window check rejects end before launch at the database level', async () => {
    const shopId = await createShop();
    await expect(
      getDb()
        .insert(schema.drops)
        .values({
          shopId,
          name: 'D',
          eventName: 'E',
          launchAt: new Date('2026-12-08'),
          endAt: new Date('2026-12-01'),
          notes: '',
        }),
    ).rejects.toThrow();
  });

  it('the recompute lock is single-flight and expires', async () => {
    const shopId = await createShop();
    const shops = shopsRepository(getDb());
    const now = new Date();
    const [a, b] = await Promise.all([
      shops.claimRecomputeLock(shopId, now, 60_000),
      shops.claimRecomputeLock(shopId, now, 60_000),
    ]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    // After expiry it can be claimed again.
    expect(await shops.claimRecomputeLock(shopId, new Date(now.getTime() + 61_000), 60_000)).toBe(
      true,
    );
    await shops.releaseRecomputeLock(shopId);
    expect(await shops.claimRecomputeLock(shopId, now, 60_000)).toBe(true);
  });

  it('reinstall clears the uninstall mark and replaces the token', async () => {
    const tokens = (accessTokenEnc: string) => ({
      accessTokenEnc,
      accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
      refreshTokenEnc: `${accessTokenEnc}-refresh`,
      refreshTokenExpiresAt: new Date(Date.now() + 7_776_000_000),
    });
    const shops = shopsRepository(getDb());
    const installed = await shops.upsertInstalled({
      shopDomain: 'reinstall.myshopify.com',
      tokens: tokens('v1:a'),
      scopes: 's',
      at: new Date(),
    });
    await shops.markUninstalled(installed.id, new Date());
    expect(await shops.findInstalledByDomain('reinstall.myshopify.com')).toBeNull();
    // Uninstalling drops the whole token pair, not just the access token.
    expect(await shops.findByDomain('reinstall.myshopify.com')).toMatchObject({
      accessTokenEnc: null,
      refreshTokenEnc: null,
      accessTokenExpiresAt: null,
    });
    const again = await shops.upsertInstalled({
      shopDomain: 'reinstall.myshopify.com',
      tokens: tokens('v1:b'),
      scopes: 's',
      at: new Date(),
    });
    expect(again).toMatchObject({
      id: installed.id,
      accessTokenEnc: 'v1:b',
      refreshTokenEnc: 'v1:b-refresh',
      uninstalledAt: null,
    });
  });
});
