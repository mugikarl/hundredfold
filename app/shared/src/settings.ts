import { z } from 'zod';
import { FACTOR_KEYS, type FactorKey } from './catalog';

const percent = z.int().min(0).max(100);

export const weightsSchema = z
  .object({
    sellThrough: percent,
    velocity: percent,
    preorder: percent,
    proximity: percent,
    setPull: percent,
  })
  .refine((w) => sumWeights(w) === 100, {
    message: 'Weights must add up to 100',
    path: ['total'],
  });
export type Weights = Record<FactorKey, number>;

export function sumWeights(w: Weights): number {
  return FACTOR_KEYS.reduce((total, key) => total + w[key], 0);
}

export const settingsSchema = z.object({
  weights: weightsSchema,
  /** LOW_STOCK fires when available < this % of the drop item's stock cap. */
  lowStockPct: z.int().min(1).max(100),
  /** UNDERPERFORMING fires past half the window when sell-through is below this %. */
  underperformSellThroughPct: z.int().min(1).max(100),
  /** PREORDER_CAP_NEAR fires when preorders reach this % of the preorder cap. */
  preorderNearPct: z.int().min(1).max(100),
  /** A set slot counts as "stocked" only above this many units. */
  setLowStockThreshold: z.int().min(0).max(1000),
  /** Extra headroom added to restock recommendations, in %. */
  safetyBufferPct: z.int().min(0).max(200),
  /**
   * Units of one class needed for the set bonus. Must match Theme settings → Set bonus
   * and the 4 automatic discounts in admin (both 4 today). Capped at 6 = slots per class.
   */
  setSize: z.int().min(2).max(6),
});
export type Settings = z.infer<typeof settingsSchema>;

/**
 * Defaults. Weight rationale (APP_DECISIONS.md): sell-through is the most reliable
 * signal so it leads; velocity is noisier early in a drop; the remaining three are
 * context signals that each nudge but cannot dominate.
 */
export const DEFAULT_SETTINGS: Settings = {
  weights: { sellThrough: 30, velocity: 25, preorder: 15, proximity: 15, setPull: 15 },
  lowStockPct: 20,
  underperformSellThroughPct: 25,
  preorderNearPct: 90,
  setLowStockThreshold: 5,
  safetyBufferPct: 15,
  setSize: 4,
};
