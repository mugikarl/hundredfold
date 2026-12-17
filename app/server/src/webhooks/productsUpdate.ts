import { z } from 'zod';
import { moneyToNumber, toGid } from '../lib/adminApi';
import { defineHandler } from './types';

const payloadSchema = z.object({
  id: z.number(),
  admin_graphql_api_id: z.string().optional(),
  title: z.string(),
  handle: z.string(),
  tags: z.string(),
  status: z.string(),
  image: z.object({ src: z.string() }).nullable().optional(),
  variants: z.array(
    z.object({
      id: z.number(),
      admin_graphql_api_id: z.string().optional(),
      title: z.string(),
      sku: z.string().nullable().optional(),
      price: z.union([z.string(), z.number()]),
      inventory_item_id: z.number().nullable().optional(),
      inventory_quantity: z.number().int().nullable().optional(),
    }),
  ),
});

/**
 * Refreshes the title/tag snapshot (and so the parsed class, slot, rarity and floor) and
 * the variant list. Also handles products/create. Stock of known variants is left to
 * inventory_levels/update, which carries totals.
 */
export const productsUpdate = defineHandler({
  schema: payloadSchema,
  async apply({ ctx, scope, shops, shop, payload, meta }) {
    const gid = payload.admin_graphql_api_id ?? toGid('Product', payload.id);
    const before = await scope.catalog.findProductByShopifyId(gid);
    const tags = payload.tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    await scope.catalog.upsertProducts(
      [
        {
          shopifyProductId: gid,
          title: payload.title,
          handle: payload.handle,
          tags,
          status: payload.status.toUpperCase(),
          imageUrl: payload.image?.src ?? before?.imageUrl ?? null,
          variants: payload.variants.map((v) => ({
            shopifyVariantId: v.admin_graphql_api_id ?? toGid('ProductVariant', v.id),
            inventoryItemId: v.inventory_item_id
              ? toGid('InventoryItem', v.inventory_item_id)
              : null,
            title: v.title,
            sku: v.sku ?? null,
            price: moneyToNumber(v.price),
            available: null,
            // Only for a variant seen for the first time: its inventory webhook may
            // already have arrived, and been skipped, before the variant existed here.
            initialAvailable: v.inventory_quantity ?? 0,
          })),
        },
      ],
      { inventory: 'respect-seed', at: ctx.now() },
    );

    // Price, variant or image changes count too, so this runs before the log's filter.
    await shops.markCatalogUpdated(shop.id, ctx.now());

    const after = await scope.catalog.findProductByShopifyId(gid);
    const changed =
      !before ||
      before.title !== after?.title ||
      before.tagsRaw !== after.tagsRaw ||
      before.heroClass !== after.heroClass;
    if (!changed) return;
    await scope.activity.record({
      actorType: 'webhook',
      actorId: meta.topic,
      entityType: 'product',
      entityId: after?.id ?? null,
      action: before ? 'product.updated' : 'product.added',
      subject: after?.title ?? payload.title,
      diff: {
        before: before
          ? {
              title: before.title,
              tags: before.tagsRaw,
              class: before.heroClass,
              slot: before.slot,
            }
          : null,
        after: after
          ? { title: after.title, tags: after.tagsRaw, class: after.heroClass, slot: after.slot }
          : null,
      },
    });
  },
});
