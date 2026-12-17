import { z } from 'zod';
import { toGid } from '../lib/adminApi';
import { defineHandler } from './types';

const payloadSchema = z.object({ id: z.number() });

/**
 * Marks the product deleted rather than removing the row: drop items and sales history
 * reference its variants. Set health and "Add whole class set" read ACTIVE products
 * only, so its stock stops counting towards a set at the next recalculation.
 */
export const productsDelete = defineHandler({
  schema: payloadSchema,
  async apply({ ctx, scope, shops, shop, payload, meta }) {
    const before = await scope.catalog.markProductDeleted(toGid('Product', payload.id));
    if (!before) return;
    await shops.markCatalogUpdated(shop.id, ctx.now());
    await scope.activity.record({
      actorType: 'webhook',
      actorId: meta.topic,
      entityType: 'product',
      entityId: before.id,
      action: 'product.deleted',
      subject: before.title,
      diff: {
        before: { title: before.title, status: before.status },
        after: { title: before.title, status: 'DELETED' },
      },
    });
  },
});
