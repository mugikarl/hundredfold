import { and, eq, gt, inArray } from 'drizzle-orm';
import { schema, type DbOrTx } from '../client';
import { shopWhere } from '../scope';

const { drops, dropItems } = schema;

export function dropsRepository(db: DbOrTx, shopId: number) {
  return {
    /**
     * Variants that are on preorder at `at`: held by a scheduled drop with preorders
     * enabled whose launch is still ahead. An order for them is a preorder.
     */
    async preorderVariantIds(variantIds: readonly number[], at: Date): Promise<Set<number>> {
      if (variantIds.length === 0) return new Set();
      const rows = await db
        .select({ variantId: dropItems.variantId })
        .from(dropItems)
        .innerJoin(drops, eq(drops.id, dropItems.dropId))
        .where(
          shopWhere(
            dropItems,
            shopId,
            inArray(dropItems.variantId, [...variantIds]),
            eq(dropItems.preorderEnabled, true),
            and(eq(drops.status, 'scheduled'), gt(drops.launchAt, at)),
          ),
        );
      return new Set(rows.map((r) => r.variantId));
    },
  };
}
