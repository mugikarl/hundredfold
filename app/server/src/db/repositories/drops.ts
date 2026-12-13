import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  like,
  lt,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { DropListQuery, DropStatus } from '@drop-planner/shared';
import { OVERLAP_BLOCKING_STATUSES } from '@drop-planner/shared';
import { schema, type DbOrTx } from '../client';
import { shopWhere } from '../scope';

const { drops, dropItems, variants, products, alerts } = schema;

export type DropRow = typeof drops.$inferSelect;

export interface DropItemInputRow {
  variantId: number;
  stockCap: number;
  preorderEnabled: boolean;
  preorderCap: number;
}

export interface DropOverlap {
  variantId: number;
  dropId: number;
  dropName: string;
  launchAt: Date;
  endAt: Date;
}

export interface ItemUnits {
  dropItemId: number;
  dropId: number;
  /** Regular sales in [launch, end] plus preorders; see domain/dropMetrics.ts. */
  unitsSold: number;
  preorders: number;
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

export function dropsRepository(db: DbOrTx, shopId: number) {
  return {
    async list(query: DropListQuery): Promise<{ rows: DropRow[]; total: number }> {
      const text = query.q ? `%${escapeLike(query.q)}%` : null;
      const where = shopWhere(
        drops,
        shopId,
        query.status ? eq(drops.status, query.status) : undefined,
        query.floor ? eq(drops.floor, query.floor) : undefined,
        query.event ? like(drops.eventName, `%${escapeLike(query.event)}%`) : undefined,
        text ? or(like(drops.name, text), like(drops.eventName, text)) : undefined,
        // Window overlaps [from, to].
        query.from ? gt(drops.endAt, new Date(query.from)) : undefined,
        query.to ? lt(drops.launchAt, new Date(query.to)) : undefined,
      );
      const [rows, [total]] = await Promise.all([
        db
          .select()
          .from(drops)
          .where(where)
          .orderBy(desc(drops.launchAt), desc(drops.id))
          .limit(query.pageSize)
          .offset((query.page - 1) * query.pageSize),
        db.select({ n: count() }).from(drops).where(where),
      ]);
      return { rows, total: total?.n ?? 0 };
    },

    async findById(id: number): Promise<DropRow | null> {
      const [row] = await db
        .select()
        .from(drops)
        .where(shopWhere(drops, shopId, eq(drops.id, id)));
      return row ?? null;
    },

    /** Drops launching in [from, to), soonest first (the dashboard timeline). */
    async listUpcoming(from: Date, to: Date): Promise<DropRow[]> {
      return db
        .select()
        .from(drops)
        .where(
          shopWhere(
            drops,
            shopId,
            inArray(drops.status, ['draft', 'scheduled', 'live']),
            lt(drops.launchAt, to),
            gt(drops.endAt, from),
          ),
        )
        .orderBy(asc(drops.launchAt));
    },

    async listByStatus(statuses: readonly DropStatus[]): Promise<DropRow[]> {
      if (statuses.length === 0) return [];
      return db
        .select()
        .from(drops)
        .where(shopWhere(drops, shopId, inArray(drops.status, [...statuses])));
    },

    async insert(values: {
      name: string;
      eventName: string;
      floor: DropRow['floor'];
      launchAt: Date;
      endAt: Date;
      notes: string;
      isSeed?: boolean;
      status?: DropStatus;
      /** Only db:seed backdates a drop; the API always uses the insert time. */
      createdAt?: Date;
    }): Promise<number> {
      const [row] = await db
        .insert(drops)
        .values({ shopId, ...values })
        .$returningId();
      if (!row) throw new Error('drop insert returned no id');
      return row.id;
    },

    async update(
      id: number,
      values: Partial<
        Pick<DropRow, 'name' | 'eventName' | 'floor' | 'launchAt' | 'endAt' | 'notes'>
      >,
    ): Promise<void> {
      await db
        .update(drops)
        .set(values)
        .where(shopWhere(drops, shopId, eq(drops.id, id)));
    },

    /**
     * Compare-and-set status change. Returns false when the drop is no longer in `from`
     * (someone else moved it first), so two concurrent transitions cannot both win.
     */
    async setStatus(id: number, from: DropStatus, to: DropStatus): Promise<boolean> {
      const [result] = await db
        .update(drops)
        .set({ status: to })
        .where(shopWhere(drops, shopId, eq(drops.id, id), eq(drops.status, from)));
      return result.affectedRows === 1;
    },

    async listItems(dropId: number) {
      return db
        .select({ item: dropItems, variant: variants, product: products })
        .from(dropItems)
        .innerJoin(variants, eq(variants.id, dropItems.variantId))
        .innerJoin(products, eq(products.id, variants.productId))
        .where(shopWhere(dropItems, shopId, eq(dropItems.dropId, dropId)))
        .orderBy(asc(products.title), asc(variants.id));
    },

    async listItemsForDrops(dropIds: readonly number[]) {
      if (dropIds.length === 0) return [];
      return db
        .select({ item: dropItems, variant: variants, product: products })
        .from(dropItems)
        .innerJoin(variants, eq(variants.id, dropItems.variantId))
        .innerJoin(products, eq(products.id, variants.productId))
        .where(shopWhere(dropItems, shopId, inArray(dropItems.dropId, [...dropIds])));
    },

    /**
     * Brings the drop's items in line with `items`, keeping the row (and so its score
     * history) for every variant that stays, updating caps, adding and removing the rest.
     */
    async syncItems(dropId: number, items: readonly DropItemInputRow[]): Promise<void> {
      const current = await db
        .select({ id: dropItems.id, variantId: dropItems.variantId })
        .from(dropItems)
        .where(shopWhere(dropItems, shopId, eq(dropItems.dropId, dropId)));
      const keep = new Set(items.map((i) => i.variantId));
      const removed = current.filter((c) => !keep.has(c.variantId)).map((c) => c.id);
      if (removed.length > 0) {
        await db
          .delete(dropItems)
          .where(shopWhere(dropItems, shopId, inArray(dropItems.id, removed)));
      }
      for (const item of items) {
        const caps = {
          stockCap: item.stockCap,
          preorderEnabled: item.preorderEnabled,
          preorderCap: item.preorderEnabled ? item.preorderCap : 0,
        };
        await db
          .insert(dropItems)
          .values({ shopId, dropId, variantId: item.variantId, ...caps })
          .onDuplicateKeyUpdate({ set: caps });
      }
    },

    /**
     * Other active drops (draft, scheduled, live) holding any of these variants with a
     * window that overlaps [launchAt, endAt). Ended and cancelled drops never block.
     */
    async findOverlaps(input: {
      variantIds: readonly number[];
      launchAt: Date;
      endAt: Date;
      excludeDropId?: number;
    }): Promise<DropOverlap[]> {
      if (input.variantIds.length === 0) return [];
      return db
        .select({
          variantId: dropItems.variantId,
          dropId: drops.id,
          dropName: drops.name,
          launchAt: drops.launchAt,
          endAt: drops.endAt,
        })
        .from(dropItems)
        .innerJoin(drops, eq(drops.id, dropItems.dropId))
        .where(
          shopWhere(
            dropItems,
            shopId,
            inArray(dropItems.variantId, [...input.variantIds]),
            inArray(drops.status, [...OVERLAP_BLOCKING_STATUSES]),
            lt(drops.launchAt, input.endAt),
            gt(drops.endAt, input.launchAt),
            input.excludeDropId ? ne(drops.id, input.excludeDropId) : undefined,
          ),
        );
    },

    /**
     * Units per drop item, attributed by time (the rule in domain/dropMetrics.ts):
     * regular sales in [launch, end] plus preorders in [created, launch).
     */
    async unitsByItem(dropIds: readonly number[]): Promise<ItemUnits[]> {
      if (dropIds.length === 0) return [];
      const ids = sql.join(
        dropIds.map((id) => sql`${id}`),
        sql`, `,
      );
      const [rows] = await db.execute(sql`
        SELECT di.id AS drop_item_id, di.drop_id,
          COALESCE(SUM(CASE WHEN se.occurred_at >= d.launch_at AND se.occurred_at <= d.end_at
                            THEN se.quantity END), 0) AS regular_units,
          COALESCE(SUM(CASE WHEN se.is_preorder AND se.occurred_at < d.launch_at
                            THEN se.quantity END), 0) AS preorder_units
        FROM drop_items di
        JOIN drops d ON d.id = di.drop_id AND d.shop_id = di.shop_id
        LEFT JOIN sales_events se
          ON se.variant_id = di.variant_id
         AND se.shop_id = di.shop_id
         AND se.occurred_at >= LEAST(d.created_at, d.launch_at)
         AND se.occurred_at <= d.end_at
        WHERE di.shop_id = ${shopId} AND di.drop_id IN (${ids})
        GROUP BY di.id, di.drop_id`);
      return (rows as unknown as Record<string, unknown>[]).map((r) => {
        const regular = Number(r.regular_units);
        const preorders = Number(r.preorder_units);
        return {
          dropItemId: Number(r.drop_item_id),
          dropId: Number(r.drop_id),
          unitsSold: regular + preorders,
          preorders,
        };
      });
    },

    async openAlertCounts(dropIds: readonly number[]): Promise<Map<number, number>> {
      if (dropIds.length === 0) return new Map();
      const rows = await db
        .select({ dropId: alerts.dropId, n: count() })
        .from(alerts)
        .where(
          shopWhere(
            alerts,
            shopId,
            inArray(alerts.dropId, [...dropIds]),
            ne(alerts.status, 'resolved'),
          ),
        )
        .groupBy(alerts.dropId);
      return new Map(rows.flatMap((r) => (r.dropId === null ? [] : [[r.dropId, r.n] as const])));
    },

    /**
     * Variants that are on preorder at `at`: held by a scheduled drop with preorders
     * enabled whose launch is still ahead. An order for them is a preorder.
     */
    async preorderVariantIds(variantIds: readonly number[], at: Date): Promise<Set<number>> {
      if (variantIds.length === 0) return new Set();
      const conditions: SQL[] = [
        inArray(dropItems.variantId, [...variantIds]),
        eq(dropItems.preorderEnabled, true),
        eq(drops.status, 'scheduled'),
        gt(drops.launchAt, at),
      ];
      const rows = await db
        .select({ variantId: dropItems.variantId })
        .from(dropItems)
        .innerJoin(drops, eq(drops.id, dropItems.dropId))
        .where(shopWhere(dropItems, shopId, and(...conditions)));
      return new Set(rows.map((r) => r.variantId));
    },
  };
}
