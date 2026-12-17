import { describe, expect, it } from 'vitest';
import {
  bucketHoursFor,
  bucketUnits,
  fillBuckets,
  isAttributed,
  preorderWindow,
  salesWindow,
  trendOf,
} from './dropMetrics';
import { HOUR_MS } from './stats';

const t = (iso: string) => new Date(iso);

describe('sales attribution windows', () => {
  const drop = {
    createdAt: t('2026-12-01T00:00:00Z'),
    launchAt: t('2026-12-10T00:00:00Z'),
    endAt: t('2026-12-17T00:00:00Z'),
  };

  it('regular sales count from launch to end', () => {
    expect(salesWindow(drop)).toEqual({ from: drop.launchAt, to: drop.endAt });
  });

  it('preorders count from creation to launch', () => {
    expect(preorderWindow(drop)).toEqual({ from: drop.createdAt, to: drop.launchAt });
  });

  it('a drop created after its launch has an empty preorder window', () => {
    const late = { ...drop, createdAt: t('2026-12-12T00:00:00Z') };
    const w = preorderWindow(late);
    expect(w.from).toEqual(w.to);
  });
});

describe('the chart and "units sold" agree', () => {
  const drop = {
    createdAt: t('2026-12-01T00:00:00Z'),
    launchAt: t('2026-12-10T06:00:00Z'),
    endAt: t('2026-12-17T06:00:00Z'),
  };
  const sale = (iso: string, quantity: number, isPreorder = false) => ({
    occurredAt: t(iso),
    quantity,
    isPreorder,
  });

  it('buckets exactly the attributed units, edges included', () => {
    const sales = [
      sale('2026-11-30T23:59:59Z', 100, true), // before the drop existed
      sale('2026-12-05T00:00:00Z', 100), // pre-launch, not a preorder
      sale('2026-12-05T00:00:00Z', 2, true), // preorder
      sale('2026-12-10T06:00:00Z', 3), // at launch, on a bucket boundary
      sale('2026-12-12T00:00:00Z', 4),
      sale('2026-12-17T06:00:00Z', 5), // at end
      sale('2026-12-17T06:00:01Z', 100), // after end
    ];
    const attributed = sales.filter((s) => isAttributed(s, drop));
    expect(attributed.reduce((n, s) => n + s.quantity, 0)).toBe(14);
    const bars = fillBuckets(drop.createdAt, drop.endAt, 6, bucketUnits(attributed, 6));
    expect(bars.reduce((n, b) => n + b.units, 0)).toBe(14);
  });
});

describe('trendOf', () => {
  it.each([
    [60, 50, 'up'],
    [50, 60, 'down'],
    [52, 50, 'flat'],
    [53, 50, 'up'],
  ] as const)('%i vs %i → %s', (current, previous, trend) => {
    expect(trendOf(current, previous)).toBe(trend);
  });

  it('no history, no arrow', () => {
    expect(trendOf(50, null)).toBeNull();
  });
});

describe('velocity buckets', () => {
  it('picks coarser buckets for longer windows', () => {
    const from = t('2026-12-01T00:00:00Z');
    expect(bucketHoursFor(from, new Date(from.getTime() + 48 * HOUR_MS))).toBe(1);
    expect(bucketHoursFor(from, new Date(from.getTime() + 7 * 24 * HOUR_MS))).toBe(6);
    expect(bucketHoursFor(from, new Date(from.getTime() + 30 * 24 * HOUR_MS))).toBe(24);
  });

  it('fills missing buckets with zeros', () => {
    const from = t('2026-12-01T00:00:00Z');
    const to = t('2026-12-01T03:30:00Z');
    const units = new Map([[t('2026-12-01T01:00:00Z').getTime(), 4]]);
    expect(fillBuckets(from, to, 1, units).map((b) => b.units)).toEqual([0, 4, 0, 0]);
  });
});
