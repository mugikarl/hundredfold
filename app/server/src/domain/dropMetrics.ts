import type { Trend } from '@drop-planner/shared';
import { DAY_MS, HOUR_MS } from './stats';

/**
 * Which sales belong to a drop.
 *
 * A variant can be in several drops over time (never two overlapping ones; the API
 * enforces that), so sales are attributed by time:
 *   - regular sales between launch and end;
 *   - plus preorders (flagged at ingest) placed after the drop was created and before
 *     launch.
 * The repository turns these windows into SQL; they live here so the rule is stated once.
 */
export interface DropWindow {
  createdAt: Date;
  launchAt: Date;
  endAt: Date;
}

export function salesWindow(drop: DropWindow): { from: Date; to: Date } {
  return { from: drop.launchAt, to: drop.endAt };
}

export function preorderWindow(drop: DropWindow): { from: Date; to: Date } {
  const from = drop.createdAt < drop.launchAt ? drop.createdAt : drop.launchAt;
  return { from, to: drop.launchAt };
}

export interface Sale {
  occurredAt: Date;
  quantity: number;
  isPreorder: boolean;
}

/**
 * The attribution rule above for a single sale: what the chart draws. The repository's
 * aggregate queries state the same rule in SQL.
 */
export function isAttributed(sale: Sale, drop: DropWindow): boolean {
  const at = sale.occurredAt.getTime();
  if (at > drop.endAt.getTime()) return false;
  if (at >= drop.launchAt.getTime()) return true;
  return sale.isPreorder && at >= preorderWindow(drop).from.getTime();
}

/** Units per time bucket, keyed by bucket-start epoch ms (for fillBuckets). */
export function bucketUnits(sales: readonly Sale[], bucketHours: number): Map<number, number> {
  const step = bucketHours * HOUR_MS;
  const units = new Map<number, number>();
  for (const sale of sales) {
    const key = Math.floor(sale.occurredAt.getTime() / step) * step;
    units.set(key, (units.get(key) ?? 0) + sale.quantity);
  }
  return units;
}

/** Score movement worth an arrow: at least 3 points versus ~24 h ago. */
export const TREND_THRESHOLD = 3;

export function trendOf(current: number, previous: number | null | undefined): Trend | null {
  if (previous === null || previous === undefined) return null;
  const delta = current - previous;
  if (delta >= TREND_THRESHOLD) return 'up';
  if (delta <= -TREND_THRESHOLD) return 'down';
  return 'flat';
}

/**
 * Chart resolution for the velocity chart: hourly for short windows, coarser for long
 * ones, so a chart never has more than a few hundred points.
 */
export function bucketHoursFor(from: Date, to: Date): number {
  const days = (to.getTime() - from.getTime()) / DAY_MS;
  if (days <= 3) return 1;
  if (days <= 14) return 6;
  return 24;
}

/** Fills empty buckets with 0 so the chart's x-axis is continuous. */
export function fillBuckets(
  from: Date,
  to: Date,
  bucketHours: number,
  units: ReadonlyMap<number, number>,
): { bucketStart: string; units: number }[] {
  const step = bucketHours * HOUR_MS;
  const start = Math.floor(from.getTime() / step) * step;
  const out: { bucketStart: string; units: number }[] = [];
  for (let t = start; t <= to.getTime(); t += step) {
    out.push({ bucketStart: new Date(t).toISOString(), units: units.get(t) ?? 0 });
  }
  return out;
}
