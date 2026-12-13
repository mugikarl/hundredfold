import {
  FACTOR_KEYS,
  tierForScore,
  type DemandFactor,
  type FactorKey,
  type HeroClass,
  type Tier,
  type Weights,
} from '@drop-planner/shared';
import { DAY_MS, HOUR_MS, clamp, hoursBetween, median, roundTo, safeRatio } from './stats';

/** Velocity looks back this far. */
export const VELOCITY_WINDOW_HOURS = 72;
/** Event proximity reaches 0 this many days before launch. */
export const PROXIMITY_HORIZON_DAYS = 14;

/** Everything the score needs for one drop item, gathered by the recompute service. */
export interface DemandItemInput {
  /** Units sold for this variant inside the drop (preorders included). */
  unitsSold: number;
  /** Current available inventory for the variant. */
  available: number;
  /** Units sold in the velocity lookback window. */
  unitsInWindow: number;
  preorderEnabled: boolean;
  preorders: number;
  preorderCap: number;
  /** Orders that contained this product, and how many of them were set purchases. */
  ordersWithProduct: number;
  setOrdersWithProduct: number;
  /** null = Guild-wide; such products have no set pull. */
  heroClass: HeroClass | null;
}

export interface DemandContext {
  weights: Weights;
  launchAt: Date;
  /**
   * When sales for this drop could first happen (first preorder, else launch). Velocity
   * divides by the hours actually observed, capped at 72, so a drop that went live 6 h
   * ago is not diluted by 66 empty hours that never existed.
   */
  salesOpenedAt: Date;
  now: Date;
}

export interface DemandResult {
  score: number;
  tier: Tier;
  factors: DemandFactor[];
  velocityPerHour: number;
  /** null when velocity is 0 ("no sellout projected") or the item is already sold out. */
  projectedSelloutAt: Date | null;
  soldOut: boolean;
}

/** Hours of real selling time inside the lookback window, never below 1. */
export function velocityWindowHours(salesOpenedAt: Date, now: Date): number {
  return clamp(hoursBetween(salesOpenedAt, now), 1, VELOCITY_WINDOW_HOURS);
}

export function velocityPerHour(item: DemandItemInput, ctx: DemandContext): number {
  return item.unitsInWindow / velocityWindowHours(ctx.salesOpenedAt, ctx.now);
}

/**
 * Velocity is scored relative to the drop's own median variant, so a slow-moving art book
 * drop and a hoodie rush are each judged against their peers. The median variant maps to
 * 0.5 and anything at twice the median or faster maps to 1. If the median is 0 (most items
 * have not sold yet), any sale at all is a standout and scores 1.
 */
export function normalizeVelocity(velocity: number, dropMedian: number): number {
  if (dropMedian <= 0) return velocity > 0 ? 1 : 0;
  return clamp(velocity / (2 * dropMedian), 0, 1);
}

interface RawFactors {
  raw: Record<FactorKey, number>;
  normalized: Record<FactorKey, number>;
}

function rawFactors(
  item: DemandItemInput,
  ctx: DemandContext,
  velocity: number,
  dropMedian: number,
): RawFactors {
  const sellThrough = safeRatio(item.unitsSold, item.unitsSold + Math.max(0, item.available));

  const preorderRatio =
    item.preorderEnabled && item.preorderCap > 0 ? item.preorders / item.preorderCap : 0;

  const daysUntilLaunch = (ctx.launchAt.getTime() - ctx.now.getTime()) / DAY_MS;
  const proximity = 1 - clamp(daysUntilLaunch / PROXIMITY_HORIZON_DAYS, 0, 1);

  const setPull =
    item.heroClass === null ? 0 : safeRatio(item.setOrdersWithProduct, item.ordersWithProduct);

  return {
    raw: {
      sellThrough,
      velocity,
      preorder: preorderRatio,
      // Shown as "days until launch"; a live drop reads 0, not a negative number.
      proximity: Math.max(0, daysUntilLaunch),
      setPull,
    },
    normalized: {
      sellThrough: clamp(sellThrough, 0, 1),
      velocity: normalizeVelocity(velocity, dropMedian),
      preorder: clamp(preorderRatio, 0, 1),
      proximity,
      setPull: clamp(setPull, 0, 1),
    },
  };
}

/** Score one item given the drop's median velocity. Pure: same input, same output. */
export function computeDemand(
  item: DemandItemInput,
  ctx: DemandContext,
  dropMedianVelocity: number,
): DemandResult {
  const velocity = velocityPerHour(item, ctx);
  const { raw, normalized } = rawFactors(item, ctx, velocity, dropMedianVelocity);

  const factors: DemandFactor[] = FACTOR_KEYS.map((key) => ({
    key,
    raw: roundTo(raw[key], 4),
    normalized: roundTo(normalized[key], 4),
    weight: ctx.weights[key],
    contribution: roundTo(ctx.weights[key] * normalized[key], 2),
  }));

  const score = clamp(
    Math.round(FACTOR_KEYS.reduce((sum, key) => sum + ctx.weights[key] * normalized[key], 0)),
    0,
    100,
  );

  const soldOut = item.available <= 0;
  const projectedSelloutAt =
    !soldOut && velocity > 0
      ? new Date(ctx.now.getTime() + (item.available / velocity) * HOUR_MS)
      : null;

  return {
    score,
    tier: tierForScore(score),
    factors,
    velocityPerHour: roundTo(velocity, 4),
    projectedSelloutAt,
    soldOut,
  };
}

/** Score every item of one drop: computes the median velocity, then each item. */
export function computeDropDemand(
  items: readonly DemandItemInput[],
  ctx: DemandContext,
): DemandResult[] {
  const dropMedian = median(items.map((item) => velocityPerHour(item, ctx)));
  return items.map((item) => computeDemand(item, ctx, dropMedian));
}
