import { SCORED_STATUSES } from '@drop-planner/shared';
import { z } from 'zod';
import { toGid } from '../lib/adminApi';
import { variantLabel } from '../services/views';
import { defineHandler } from './types';

const payloadSchema = z.object({
  inventory_item_id: z.number(),
  location_id: z.number().optional(),
  available: z.number().nullable().optional(),
});

const VARIANT_TOTAL_QUERY = /* GraphQL */ `
  query InventoryItemTotal($id: ID!) {
    inventoryItem(id: $id) {
      id
      variants(first: 1) {
        nodes {
          id
          inventoryQuantity
        }
      }
    }
  }
`;

interface VariantTotalResponse {
  inventoryItem: { variants: { nodes: { id: string; inventoryQuantity: number | null }[] } } | null;
}

/**
 * The payload carries `available` for one location only. The app tracks stock as the
 * total across locations, so `prepare` asks the Admin API for the variant's total
 * before the transaction opens.
 */
export const inventoryLevelsUpdate = defineHandler({
  schema: payloadSchema,
  async prepare({ ctx, shop, payload }) {
    const admin = await ctx.adminApi(shop.shopDomain);
    const data = await admin.request<VariantTotalResponse>(VARIANT_TOTAL_QUERY, {
      id: toGid('InventoryItem', payload.inventory_item_id),
    });
    const node = data.inventoryItem?.variants.nodes[0];
    return node ? { total: node.inventoryQuantity ?? 0 } : null;
  },
  async apply({ ctx, scope, shops, shop, payload, prepared, meta }) {
    if (!prepared) return;
    const variant = await scope.catalog.findVariantByInventoryItem(
      toGid('InventoryItem', payload.inventory_item_id),
    );
    // Not a synced variant (e.g. a product created after the last sync): nothing to track yet.
    if (!variant) return;
    const change = await scope.catalog.setAvailable(variant.id, prepared.total, ctx.now());
    if (!change) return;
    await shops.markCatalogUpdated(shop.id, ctx.now());
    await scope.activity.record({
      actorType: 'webhook',
      actorId: meta.topic,
      entityType: 'variant',
      entityId: variant.id,
      action: 'inventory.updated',
      subject: variantLabel(variant.productTitle, variant.title),
      diff: { before: { available: change.before }, after: { available: change.after } },
    });

    // Only stock in a scheduled or live drop moves a score, so only that is worth a run.
    const drops = await scope.drops.listByStatus(SCORED_STATUSES);
    const items = await scope.drops.listItemsForDrops(drops.map((d) => d.id));
    if (!items.some((i) => i.variant.id === variant.id)) return;
    return () => ctx.recomputeQueue.request(shop.id, 'webhook', 'After a stock change');
  },
});
