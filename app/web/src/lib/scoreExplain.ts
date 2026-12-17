import { FACTOR_LABELS, type DemandFactor, type DropItemView } from '@drop-planner/shared';
import { formatPercent, formatVelocity } from './format';

/**
 * "Why this score?" in plain words (decision 2, "points earned"): each factor says what
 * it measured, and the breakdown names where the missing points are. Mirrors the server's
 * raw values (server/src/domain/demandScore.ts).
 */
export function describeFactor(factor: DemandFactor, item: DropItemView): string {
  switch (factor.key) {
    case 'sellThrough':
      // Of what was sold plus what is still in stock, which is not the stock cap.
      return `${formatPercent(factor.raw)} of sold + in-stock units`;
    case 'velocity': {
      if (factor.raw <= 0) return 'No sales in the last 3 days';
      // normalized = velocity / (2 × the drop's median), so ×2 is "times the median".
      const vsMedian =
        factor.normalized >= 1
          ? '2× or more the drop median'
          : `${(factor.normalized * 2).toFixed(1)}× the drop median`;
      return `${formatVelocity(factor.raw)} · ${vsMedian}`;
    }
    case 'preorder':
      return item.preorderEnabled && item.preorderCap > 0
        ? `${item.preorders} of ${item.preorderCap} preorders`
        : 'Preorders off';
    case 'proximity':
      return factor.raw <= 0
        ? 'Drop has launched'
        : `Launches in ${factor.raw < 1 ? 'under a day' : `${Math.round(factor.raw)} days`}`;
    case 'setPull':
      return item.variant.product.heroClass === null
        ? 'Guild-wide item, not part of a class set'
        : `${formatPercent(factor.raw)} of its orders were class sets`;
  }
}

export interface MissedPoints {
  label: string;
  points: number;
}

/** The factors with the most points left on the table, largest first. */
export function missedPoints(factors: readonly DemandFactor[], limit = 2): MissedPoints[] {
  return factors
    .map((f) => ({
      label: FACTOR_LABELS[f.key],
      points: Math.round((f.weight - f.contribution) * 10) / 10,
    }))
    .filter((m) => m.points >= 1)
    .sort((a, b) => b.points - a.points)
    .slice(0, limit);
}

/** Points as the breakdown prints them: one decimal, no trailing ".0". */
export const formatPoints = (points: number) => String(Math.round(points * 10) / 10);
