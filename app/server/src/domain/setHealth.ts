import {
  HERO_CLASSES,
  SLOTS,
  type HeroClass,
  type SetHealthStatus,
  type Slot,
  type SlotState,
} from '@drop-planner/shared';

export interface SetProductInput {
  id: number;
  title: string;
  handle: string;
  /** null = Guild-wide (excluded from set logic). */
  heroClass: HeroClass | null;
  slot: Slot | null;
  /** Available units summed over the product's variants. */
  available: number;
}

export interface SetSlotResult {
  slot: Slot;
  state: SlotState;
  available: number;
  products: { id: number; title: string; handle: string; available: number }[];
}

export interface SetHealthResult {
  heroClass: HeroClass;
  status: SetHealthStatus;
  slots: SetSlotResult[];
  blockingSlots: Slot[];
  stockedSlots: number;
  anyStockSlots: number;
  setSize: number;
}

export interface SetHealthOptions {
  setSize: number;
  /** A slot is "stocked" only above this many units; at or below it is "low". */
  lowStockThreshold: number;
}

function slotState(products: SetProductInput[], available: number, threshold: number): SlotState {
  if (products.length === 0) return 'missing';
  if (available <= 0) return 'out';
  if (available <= threshold) return 'low';
  return 'ok';
}

/**
 * Set health per class, measured against distinct slots.
 *
 * The discount itself counts units (4 of one class), but shoppers build sets in the
 * theme's Armory one piece per slot, and the set bounties advertise complete loadouts.
 * So the question the merchant needs answered is "can a shopper still equip `setSize`
 * different pieces of this class?":
 *   broken  = fewer than `setSize` slots have any stock at all
 *   at_risk = fewer than `setSize` slots are stocked above the low-stock threshold
 * Blocking slots are the ones that are not pulling their weight (out/missing for a broken
 * set; out/missing/low for an at-risk set), so the alert can name them.
 */
export function computeSetHealth(
  products: readonly SetProductInput[],
  options: SetHealthOptions,
): SetHealthResult[] {
  return HERO_CLASSES.map((heroClass) => {
    const classProducts = products.filter((p) => p.heroClass === heroClass && p.slot !== null);

    const slots: SetSlotResult[] = SLOTS.map((slot) => {
      const inSlot = classProducts.filter((p) => p.slot === slot);
      const available = inSlot.reduce((sum, p) => sum + Math.max(0, p.available), 0);
      return {
        slot,
        state: slotState(inSlot, available, options.lowStockThreshold),
        available,
        products: inSlot.map(({ id, title, handle, available: a }) => ({
          id,
          title,
          handle,
          available: a,
        })),
      };
    });

    const stockedSlots = slots.filter((s) => s.state === 'ok').length;
    const anyStockSlots = slots.filter((s) => s.state === 'ok' || s.state === 'low').length;

    let status: SetHealthStatus = 'healthy';
    if (anyStockSlots < options.setSize) status = 'broken';
    else if (stockedSlots < options.setSize) status = 'at_risk';

    const blockingSlots = slots
      .filter((s) =>
        status === 'broken'
          ? s.state === 'out' || s.state === 'missing'
          : status === 'at_risk' && s.state !== 'ok',
      )
      .map((s) => s.slot);

    return {
      heroClass,
      status,
      slots,
      blockingSlots,
      stockedSlots,
      anyStockSlots,
      setSize: options.setSize,
    };
  });
}
