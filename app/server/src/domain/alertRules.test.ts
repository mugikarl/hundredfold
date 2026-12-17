import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@drop-planner/shared';
import {
  evaluateAlerts,
  reconcileAlerts,
  type AlertDropInput,
  type AlertItemInput,
  type DesiredAlert,
  type ExistingAlert,
} from './alertRules';
import { computeSetHealth } from './setHealth';
import { catalog } from './fixtures';
import { HOUR_MS } from './stats';

const now = new Date('2026-12-14T12:00:00Z');
const at = (h: number) => new Date(now.getTime() + h * HOUR_MS);
const healthy = computeSetHealth(catalog(25), { setSize: 4, lowStockThreshold: 5 });

const item = (overrides: Partial<AlertItemInput> = {}): AlertItemInput => ({
  dropItemId: 1,
  variantId: 10,
  label: 'Vanguard Guild Hoodie / M',
  available: 20,
  stockCap: 25,
  unitsSold: 5,
  preorderEnabled: false,
  preorders: 0,
  preorderCap: 0,
  projectedSelloutAt: null,
  ...overrides,
});

const drop = (overrides: Partial<AlertDropInput> = {}): AlertDropInput => ({
  id: 7,
  name: 'The Ashen Forge Update',
  status: 'live',
  launchAt: at(-24),
  endAt: at(72),
  items: [item()],
  ...overrides,
});

const run = (drops: AlertDropInput[], setHealth = healthy) =>
  evaluateAlerts({ drops, setHealth, settings: DEFAULT_SETTINGS, now });
const types = (alerts: DesiredAlert[]) => alerts.map((a) => a.type).sort();

describe('evaluateAlerts', () => {
  it('a healthy live drop raises nothing', () => {
    expect(run([drop()])).toEqual([]);
  });

  it('SELLOUT_RISK when projected sellout is before the end; critical within 24 h', () => {
    const warning = run([drop({ items: [item({ projectedSelloutAt: at(30) })] })]);
    expect(warning).toMatchObject([{ type: 'SELLOUT_RISK', severity: 'warning' }]);
    expect(warning[0]?.message).toContain('30 h');
    const critical = run([drop({ items: [item({ projectedSelloutAt: at(5) })] })]);
    expect(critical[0]?.severity).toBe('critical');
  });

  it('no SELLOUT_RISK when the projection lands after the drop ends', () => {
    expect(run([drop({ items: [item({ projectedSelloutAt: at(100) })] })])).toEqual([]);
  });

  it('LOW_STOCK below the % of cap; sold out is critical', () => {
    expect(run([drop({ items: [item({ available: 4 })] })])).toMatchObject([
      { type: 'LOW_STOCK', severity: 'warning' },
    ]);
    expect(run([drop({ items: [item({ available: 0 })] })])).toMatchObject([
      { type: 'LOW_STOCK', severity: 'critical' },
    ]);
    // 5 of 25 is exactly 20%: not below it.
    expect(run([drop({ items: [item({ available: 5 })] })])).toEqual([]);
  });

  it('no LOW_STOCK when the item has no stock cap', () => {
    expect(run([drop({ items: [item({ available: 0, stockCap: 0 })] })])).toEqual([]);
  });

  it('PREORDER_CAP_NEAR at 90% of the cap; critical once full; never when preorders are off', () => {
    const near = item({ preorderEnabled: true, preorders: 18, preorderCap: 20 });
    expect(run([drop({ items: [near] })])).toMatchObject([
      { type: 'PREORDER_CAP_NEAR', severity: 'warning' },
    ]);
    const full = item({ preorderEnabled: true, preorders: 20, preorderCap: 20 });
    expect(run([drop({ items: [full] })])[0]?.severity).toBe('critical');
    expect(run([drop({ items: [item({ preorders: 20, preorderCap: 20 })] })])).toEqual([]);
  });

  it('UNDERPERFORMING only after half the window, below the sell-through target', () => {
    const slow = item({ unitsSold: 2, available: 23 }); // 8%
    expect(run([drop({ launchAt: at(-24), endAt: at(72), items: [slow] })])).toEqual([]);
    expect(types(run([drop({ launchAt: at(-60), endAt: at(20), items: [slow] })]))).toEqual([
      'UNDERPERFORMING',
    ]);
  });

  it('ended and cancelled drops raise no item alerts (so theirs auto-resolve)', () => {
    const risky = [item({ available: 0, projectedSelloutAt: at(1) })];
    expect(run([drop({ status: 'ended', items: risky })])).toEqual([]);
    expect(run([drop({ status: 'cancelled', items: risky })])).toEqual([]);
    expect(run([drop({ status: 'draft', items: risky })])).toEqual([]);
  });

  it('scheduled drops are watched for stock and preorders', () => {
    const preorder = item({ preorderEnabled: true, preorders: 19, preorderCap: 20 });
    expect(
      types(
        run([drop({ status: 'scheduled', launchAt: at(48), endAt: at(200), items: [preorder] })]),
      ),
    ).toEqual(['PREORDER_CAP_NEAR']);
  });

  it('SET_BROKEN names the blocking slots and products', () => {
    const sets = computeSetHealth(
      catalog(25, { 'chaplain-replica-lantern': 0, 'vigil-cloak': 0, 'candlehood-beanie': 0 }),
      { setSize: 4, lowStockThreshold: 5 },
    );
    const [alert] = run([], sets);
    expect(alert).toMatchObject({
      type: 'SET_BROKEN',
      severity: 'critical',
      heroClass: 'chaplain',
      dedupeKey: 'SET_BROKEN:class:chaplain',
    });
    expect(alert?.message).toContain('Weapon (Chaplain Replica Lantern, out)');
    expect(alert?.message).toContain('Cloak (Vigil Cloak, out)');
  });

  it('SET_AT_RISK is a warning and mentions low counts', () => {
    const sets = computeSetHealth(
      catalog(25, { 'warden-fletcher-cap': 2, 'longbow-pin-set': 3, 'mossweave-field-cloak': 0 }),
      { setSize: 4, lowStockThreshold: 5 },
    );
    const [alert] = run([], sets);
    expect(alert).toMatchObject({ type: 'SET_AT_RISK', severity: 'warning' });
    expect(alert?.message).toContain('Head (Warden Fletcher Cap, 2 left)');
  });

  it('sorts critical first', () => {
    const alerts = run([
      drop({ items: [item({ variantId: 1, available: 4 }), item({ variantId: 2, available: 0 })] }),
    ]);
    expect(alerts.map((a) => a.severity)).toEqual(['critical', 'warning']);
  });

  it('names each alert after its subject and kind', () => {
    const alerts = run([drop({ items: [item({ available: 0, projectedSelloutAt: null })] })]);
    expect(alerts[0]?.subject).toBe(`${item({}).label} · low stock`);
  });

  it('dedupe keys are per type and entity', () => {
    const alerts = run([drop({ items: [item({ available: 0, projectedSelloutAt: null })] })]);
    expect(alerts[0]?.dedupeKey).toBe('LOW_STOCK:drop:7:variant:10');
  });
});

describe('reconcileAlerts', () => {
  const desired = (key: string, overrides: Partial<DesiredAlert> = {}): DesiredAlert => ({
    type: 'LOW_STOCK',
    severity: 'warning',
    dedupeKey: key,
    message: 'm',
    subject: 's',
    dropId: 1,
    variantId: 1,
    heroClass: null,
    ...overrides,
  });
  const existing = (
    id: number,
    key: string,
    overrides: Partial<ExistingAlert> = {},
  ): ExistingAlert => ({
    id,
    dedupeKey: key,
    status: 'open',
    severity: 'warning',
    message: 'm',
    subject: 's',
    ...overrides,
  });

  it('does not open a second alert while one is open for the same key', () => {
    const result = reconcileAlerts([desired('a')], [existing(1, 'a')]);
    expect(result).toEqual({ open: [], resolve: [], update: [] });
  });

  it('acknowledged alerts also block duplicates', () => {
    const result = reconcileAlerts([desired('a')], [existing(1, 'a', { status: 'acknowledged' })]);
    expect(result.open).toEqual([]);
  });

  it('opens new keys and resolves cleared ones', () => {
    const result = reconcileAlerts([desired('b')], [existing(1, 'a')]);
    expect(result.open.map((a) => a.dedupeKey)).toEqual(['b']);
    expect(result.resolve).toEqual([1]);
  });

  it('keeps the subject taken at open, and fills in a missing one', () => {
    const renamed = desired('a', { message: 'new', subject: 'renamed' });
    expect(reconcileAlerts([renamed], [existing(1, 'a')]).update[0]?.subject).toBe('s');
    const unnamed = existing(1, 'a', { subject: null });
    expect(reconcileAlerts([desired('a')], [unnamed]).update[0]?.subject).toBe('s');
  });

  it('collapses duplicates inside one evaluation', () => {
    expect(reconcileAlerts([desired('a'), desired('a')], []).open).toHaveLength(1);
  });

  it('updates the message in place when numbers change', () => {
    const result = reconcileAlerts([desired('a', { message: 'new' })], [existing(1, 'a')]);
    expect(result.update).toEqual([
      { id: 1, severity: 'warning', message: 'new', subject: 's', reopen: false },
    ]);
  });

  it('reopens an acknowledged alert that escalates, not one that calms down', () => {
    const up = reconcileAlerts(
      [desired('a', { severity: 'critical' })],
      [existing(1, 'a', { status: 'acknowledged' })],
    );
    expect(up.update[0]?.reopen).toBe(true);
    const down = reconcileAlerts(
      [desired('a', { severity: 'info' })],
      [existing(1, 'a', { status: 'acknowledged' })],
    );
    expect(down.update[0]?.reopen).toBe(false);
  });
});
