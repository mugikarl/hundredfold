import type { HeroClass } from '@drop-planner/shared';

export interface OrderLineInput {
  variantId: number;
  heroClass: HeroClass | null;
  quantity: number;
  unitPrice: number;
}

export interface ClassifiedLine {
  variantId: number;
  quantity: number;
  unitPrice: number;
  /** The order held ≥ setSize units of this line's class. */
  wasSetPurchase: boolean;
}

/**
 * Turns an order's lines into sales events and decides which were set purchases.
 *
 * Mirrors the theme and the store's automatic discounts exactly: the set bonus counts
 * *units* of one class, so 3 Vanguard hoodies + 1 Vanguard beanie is a set purchase,
 * and Guild-wide items never are. The same variant on two lines (e.g. added twice) is
 * merged into one event, matching the unique (order_id, variant_id) key.
 */
export function classifyOrderLines(
  lines: readonly OrderLineInput[],
  setSize: number,
): ClassifiedLine[] {
  const merged = new Map<number, OrderLineInput>();
  for (const line of lines) {
    if (line.quantity <= 0) continue;
    const existing = merged.get(line.variantId);
    merged.set(
      line.variantId,
      existing ? { ...existing, quantity: existing.quantity + line.quantity } : { ...line },
    );
  }

  const unitsByClass = new Map<HeroClass, number>();
  for (const line of merged.values()) {
    if (line.heroClass) {
      unitsByClass.set(line.heroClass, (unitsByClass.get(line.heroClass) ?? 0) + line.quantity);
    }
  }

  return [...merged.values()].map((line) => ({
    variantId: line.variantId,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    wasSetPurchase: line.heroClass !== null && (unitsByClass.get(line.heroClass) ?? 0) >= setSize,
  }));
}
