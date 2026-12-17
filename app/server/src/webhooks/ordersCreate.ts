import { z } from 'zod';
import { classifyOrderLines } from '../domain/orders';
import { moneyToNumber, toGid } from '../lib/adminApi';
import { defineHandler } from './types';

/**
 * Only the fields the app needs. Shopify's order payload also carries customer names,
 * emails and addresses; they are never parsed or stored, so the customers/redact and
 * customers/data_request compliance webhooks have nothing to act on.
 */
const payloadSchema = z.object({
  id: z.union([z.number(), z.string()]),
  admin_graphql_api_id: z.string().optional(),
  created_at: z.string(),
  /** The order number as the merchant sees it ("#1003"); not personal data. */
  name: z.string().optional(),
  line_items: z.array(
    z.object({
      variant_id: z.number().nullable(),
      quantity: z.number().int(),
      price: z.union([z.string(), z.number()]),
    }),
  ),
});

export const ordersCreate = defineHandler({
  schema: payloadSchema,
  async apply({ scope, payload, meta }) {
    const orderId = payload.admin_graphql_api_id ?? toGid('Order', payload.id);
    const occurredAt = new Date(payload.created_at);
    const lines = payload.line_items.filter(
      (l): l is typeof l & { variant_id: number } => l.variant_id !== null,
    );

    const known = await scope.catalog.findVariantsByShopifyIds(
      lines.map((l) => toGid('ProductVariant', l.variant_id)),
    );
    const byGid = new Map(known.map((v) => [v.shopifyVariantId, v]));
    const matched = lines.flatMap((l) => {
      const variant = byGid.get(toGid('ProductVariant', l.variant_id));
      return variant
        ? [
            {
              variantId: variant.id,
              heroClass: variant.heroClass,
              quantity: l.quantity,
              unitPrice: moneyToNumber(l.price),
            },
          ]
        : [];
    });

    const settings = await scope.settings.get();
    const classified = classifyOrderLines(matched, settings.setSize);
    const preorderVariants = await scope.drops.preorderVariantIds(
      classified.map((l) => l.variantId),
      occurredAt,
    );
    const inserted = await scope.sales.recordMany(
      classified.map((l) => ({
        ...l,
        orderId,
        isPreorder: preorderVariants.has(l.variantId),
        occurredAt,
      })),
    );

    await scope.activity.record({
      actorType: 'webhook',
      actorId: meta.topic,
      entityType: 'order',
      entityId: orderId.split('/').pop() ?? orderId,
      action: inserted > 0 ? 'order.recorded' : 'order.already_recorded',
      subject: payload.name ?? null,
      diff: {
        before: null,
        after: {
          units: classified.reduce((sum, l) => sum + l.quantity, 0),
          lines: classified.length,
          setPurchase: classified.some((l) => l.wasSetPurchase),
          preorderLines: classified.filter((l) => preorderVariants.has(l.variantId)).length,
          unmatchedLines: lines.length - matched.length,
        },
      },
    });
  },
});
