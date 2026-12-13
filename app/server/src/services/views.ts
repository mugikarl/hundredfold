import type {
  DropSummary,
  ProductRef,
  ScoreSnapshot,
  Tier,
  VariantRef,
} from '@drop-planner/shared';
import { SLOTS, TIERS } from '@drop-planner/shared';
import type { schema } from '../db/client';
import type { DropRow } from '../db/repositories/drops';
import type { ScoreRow } from '../db/repositories/scores';

/** Row → API DTO mappers. Dates leave the server as ISO strings, always UTC. */

type ProductRow = typeof schema.products.$inferSelect;
type VariantRow = typeof schema.variants.$inferSelect;

export function toProductRef(p: ProductRow): ProductRef {
  return {
    id: p.id,
    shopifyProductId: p.shopifyProductId,
    title: p.title,
    handle: p.handle,
    heroClass: p.heroClass,
    slot: p.slot,
    rarity: p.rarity,
    floor: p.floor,
    imageUrl: p.imageUrl,
  };
}

export function toVariantRef(v: VariantRow, p: ProductRow): VariantRef {
  return {
    id: v.id,
    shopifyVariantId: v.shopifyVariantId,
    title: v.title,
    sku: v.sku,
    available: v.availableQty,
    product: toProductRef(p),
  };
}

export function toScoreSnapshot(s: ScoreRow): ScoreSnapshot {
  return {
    score: s.score,
    tier: s.tier,
    factors: s.factors,
    velocityPerHour: s.velocityPerHour,
    projectedSelloutAt: s.projectedSelloutAt?.toISOString() ?? null,
    recommendedRestock: s.recommendedRestock,
    computedAt: s.computedAt.toISOString(),
  };
}

export function toDropSummary(
  d: DropRow,
  extra: { itemCount: number; unitsSold: number; openAlerts: number; topTier: Tier | null },
): DropSummary {
  return {
    id: d.id,
    name: d.name,
    eventName: d.eventName,
    floor: d.floor,
    status: d.status,
    launchAt: d.launchAt.toISOString(),
    endAt: d.endAt.toISOString(),
    ...extra,
  };
}

/** "Vanguard Guild Hoodie / M", or just the product title for single-variant products. */
export function variantLabel(productTitle: string, variantTitle: string): string {
  return variantTitle === 'Default Title' ? productTitle : `${productTitle} / ${variantTitle}`;
}

/** Hottest tier among scores (Hot beats Watch …), or null when nothing is scored yet. */
export function topTierOf(tiers: readonly Tier[]): Tier | null {
  const ranks = tiers.map((t) => TIERS.indexOf(t));
  return ranks.length === 0 ? null : (TIERS[Math.min(...ranks)] ?? null);
}

/** Armory order (head → companion), then title, for class-set lists. */
export function compareBySlot(a: VariantRef, b: VariantRef): number {
  const slot = (v: VariantRef) => (v.product.slot ? SLOTS.indexOf(v.product.slot) : SLOTS.length);
  return slot(a) - slot(b) || a.product.title.localeCompare(b.product.title) || a.id - b.id;
}
