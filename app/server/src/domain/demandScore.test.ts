import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type FactorKey, type Weights } from '@drop-planner/shared';
import {
  computeDemand,
  computeDropDemand,
  normalizeVelocity,
  velocityWindowHours,
  type DemandContext,
  type DemandItemInput,
} from './demandScore';
import { DAY_MS, HOUR_MS } from './stats';

const now = new Date('2026-12-14T12:00:00Z');
const hoursAgo = (h: number) => new Date(now.getTime() - h * HOUR_MS);
const daysFromNow = (d: number) => new Date(now.getTime() + d * DAY_MS);

const ctx = (overrides: Partial<DemandContext> = {}): DemandContext => ({
  weights: DEFAULT_SETTINGS.weights,
  launchAt: hoursAgo(100),
  salesOpenedAt: hoursAgo(100),
  now,
  ...overrides,
});

const item = (overrides: Partial<DemandItemInput> = {}): DemandItemInput => ({
  unitsSold: 0,
  available: 25,
  unitsInWindow: 0,
  preorderEnabled: false,
  preorders: 0,
  preorderCap: 0,
  ordersWithProduct: 0,
  setOrdersWithProduct: 0,
  heroClass: 'vanguard',
  ...overrides,
});

const only = (key: FactorKey): Weights => ({
  sellThrough: 0,
  velocity: 0,
  preorder: 0,
  proximity: 0,
  setPull: 0,
  [key]: 100,
});

const factor = (result: ReturnType<typeof computeDemand>, key: FactorKey) =>
  result.factors.find((f) => f.key === key);

describe('computeDemand', () => {
  it('zero sales: only event proximity scores, no sellout is projected', () => {
    const result = computeDemand(item(), ctx(), 0);
    expect(factor(result, 'sellThrough')?.normalized).toBe(0);
    expect(factor(result, 'velocity')?.normalized).toBe(0);
    // Live drop → proximity 1 × weight 15.
    expect(result.score).toBe(15);
    expect(result.tier).toBe('cold');
    expect(result.projectedSelloutAt).toBeNull();
    expect(result.soldOut).toBe(false);
  });

  it('zero stock and zero sales: sell-through is 0, not NaN, and it is sold out', () => {
    const result = computeDemand(item({ available: 0 }), ctx(), 0);
    expect(factor(result, 'sellThrough')?.raw).toBe(0);
    expect(Number.isFinite(result.score)).toBe(true);
    expect(result.soldOut).toBe(true);
    expect(result.projectedSelloutAt).toBeNull();
  });

  it('zero stock after selling: sell-through is 100%', () => {
    const result = computeDemand(item({ available: 0, unitsSold: 25 }), ctx(), 0);
    expect(factor(result, 'sellThrough')?.normalized).toBe(1);
  });

  it('negative available (oversold) is treated as 0 for sell-through', () => {
    const result = computeDemand(item({ available: -3, unitsSold: 10 }), ctx(), 0);
    expect(factor(result, 'sellThrough')?.normalized).toBe(1);
  });

  it('preorders off: preorder pressure is 0 even with preorders recorded', () => {
    const result = computeDemand(
      item({ preorderEnabled: false, preorders: 50, preorderCap: 50 }),
      ctx({ weights: only('preorder') }),
      0,
    );
    expect(factor(result, 'preorder')?.raw).toBe(0);
    expect(result.score).toBe(0);
  });

  it('preorders on: ratio of the cap, clamped at 1 when oversubscribed', () => {
    const half = computeDemand(
      item({ preorderEnabled: true, preorders: 10, preorderCap: 20 }),
      ctx(),
      0,
    );
    expect(factor(half, 'preorder')?.normalized).toBe(0.5);
    const over = computeDemand(
      item({ preorderEnabled: true, preorders: 30, preorderCap: 20 }),
      ctx(),
      0,
    );
    expect(factor(over, 'preorder')?.raw).toBe(1.5);
    expect(factor(over, 'preorder')?.normalized).toBe(1);
  });

  it('all weight on one factor: score is 100 × that factor', () => {
    const input = item({ unitsSold: 15, available: 5 }); // sell-through 0.75
    const result = computeDemand(input, ctx({ weights: only('sellThrough') }), 0);
    expect(result.score).toBe(75);
    expect(result.tier).toBe('hot');
    expect(result.factors.filter((f) => f.contribution > 0).map((f) => f.key)).toEqual([
      'sellThrough',
    ]);
  });

  it('a perfect item scores 100 with the default weights', () => {
    const result = computeDemand(
      item({
        unitsSold: 10,
        available: 0,
        unitsInWindow: 72,
        preorderEnabled: true,
        preorders: 10,
        preorderCap: 10,
        ordersWithProduct: 4,
        setOrdersWithProduct: 4,
      }),
      ctx(),
      0,
    );
    expect(result.score).toBe(100);
  });

  it('contributions add up to the score (within rounding)', () => {
    const result = computeDemand(
      item({
        unitsSold: 7,
        available: 18,
        unitsInWindow: 9,
        ordersWithProduct: 5,
        setOrdersWithProduct: 2,
      }),
      ctx(),
      0.05,
    );
    const total = result.factors.reduce((sum, f) => sum + f.contribution, 0);
    expect(Math.abs(total - result.score)).toBeLessThanOrEqual(0.5);
  });

  it('event proximity: 0 at 14+ days out, 0.5 at 7 days, 1 once live', () => {
    const at = (launchAt: Date) =>
      factor(computeDemand(item(), ctx({ launchAt, salesOpenedAt: launchAt }), 0), 'proximity');
    expect(at(daysFromNow(20))?.normalized).toBe(0);
    expect(at(daysFromNow(7))?.normalized).toBe(0.5);
    expect(at(daysFromNow(7))?.raw).toBe(7);
    expect(at(hoursAgo(5))?.normalized).toBe(1);
    expect(at(hoursAgo(5))?.raw).toBe(0);
  });

  it('Guild-wide products have no set pull', () => {
    const result = computeDemand(
      item({ heroClass: null, ordersWithProduct: 10, setOrdersWithProduct: 10 }),
      ctx({ weights: only('setPull') }),
      0,
    );
    expect(result.score).toBe(0);
  });

  it('set pull is the share of orders that were set purchases', () => {
    const result = computeDemand(item({ ordersWithProduct: 8, setOrdersWithProduct: 6 }), ctx(), 0);
    expect(factor(result, 'setPull')?.normalized).toBe(0.75);
  });

  it('projects sellout from velocity', () => {
    // 36 units over 72 h = 0.5/h; 10 left → 20 h.
    const result = computeDemand(item({ available: 10, unitsInWindow: 36 }), ctx(), 0.5);
    expect(result.velocityPerHour).toBe(0.5);
    expect(result.projectedSelloutAt?.getTime()).toBe(now.getTime() + 20 * HOUR_MS);
  });
});

describe('velocity', () => {
  it('divides by hours actually observed, capped at 72 and never below 1', () => {
    expect(velocityWindowHours(hoursAgo(6), now)).toBe(6);
    expect(velocityWindowHours(hoursAgo(500), now)).toBe(72);
    expect(velocityWindowHours(new Date(now.getTime() + HOUR_MS), now)).toBe(1);
  });

  it('a drop live for 6 h is not diluted by the full 72 h window', () => {
    const result = computeDemand(
      item({ unitsInWindow: 12 }),
      ctx({ salesOpenedAt: hoursAgo(6) }),
      0,
    );
    expect(result.velocityPerHour).toBe(2);
  });

  it('normalizes against the drop median: median → 0.5, 2× median → 1', () => {
    expect(normalizeVelocity(1, 1)).toBe(0.5);
    expect(normalizeVelocity(2, 1)).toBe(1);
    expect(normalizeVelocity(10, 1)).toBe(1);
    expect(normalizeVelocity(0, 1)).toBe(0);
  });

  it('a zero median makes any sale a standout', () => {
    expect(normalizeVelocity(0.1, 0)).toBe(1);
    expect(normalizeVelocity(0, 0)).toBe(0);
  });

  it('computeDropDemand uses the drop median across its items', () => {
    const results = computeDropDemand(
      [item({ unitsInWindow: 72 }), item({ unitsInWindow: 144 }), item({ unitsInWindow: 0 })],
      ctx({ weights: only('velocity') }),
    );
    // velocities 1, 2, 0 → median 1 → normalized 0.5, 1, 0
    expect(results.map((r) => r.score)).toEqual([50, 100, 0]);
  });

  it('a drop with a single item scores velocity 0.5 against itself', () => {
    const [result] = computeDropDemand(
      [item({ unitsInWindow: 72 })],
      ctx({ weights: only('velocity') }),
    );
    expect(result?.score).toBe(50);
  });
});
