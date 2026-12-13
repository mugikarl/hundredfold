import { and, count, eq, gte, isNotNull, ne, sql, sum } from 'drizzle-orm';
import type { HeroClass, Slot } from '@drop-planner/shared';
import { schema, type DbOrTx } from '../client';
import { shopWhere } from '../scope';

const { salesEvents, products, variants, alerts } = schema;

/** Sales facts for one drop item as of a moment, the raw inputs of the demand score. */
export interface ItemSalesStats {
  dropItemId: number;
  /** Regular sales from launch up to min(end, asOf). */
  regularUnits: number;
  /** Preorders placed before launch. */
  preorders: number;
  /** Attributed units in (asOf − 72 h, asOf]. */
  unitsInWindow: number;
  /** First attributed sale (a preorder or the first post-launch order). */
  firstSaleAt: Date | null;
  /** Distinct orders containing this variant, and how many were set purchases. */
  orders: number;
  setOrders: number;
}

const rows = <T>(result: unknown) => (result as [T[], unknown])[0];

export function metricsRepository(db: DbOrTx, shopId: number) {
  return {
    /**
     * One query for every item of the given drops. Attribution matches
     * domain/dropMetrics.ts: regular sales in [launch, end], plus preorders between the
     * drop's creation and its launch. Everything is capped at `asOf`, which lets the
     * seed backfill score history at past moments with the same code as the live run.
     *
     * Set pull is measured per variant (orders containing *this* variant), a close and
     * cheaper proxy for "orders containing this product" while one variant per product
     * is in a drop, which is the usual case.
     */
    async itemSalesStats(
      dropIds: readonly number[],
      asOf: Date,
      windowHours: number,
    ): Promise<ItemSalesStats[]> {
      if (dropIds.length === 0) return [];
      const ids = sql.join(
        dropIds.map((id) => sql`${id}`),
        sql`, `,
      );
      const windowStart = new Date(asOf.getTime() - windowHours * 3_600_000);
      const result = await db.execute(sql`
        SELECT di.id AS drop_item_id,
          COALESCE(SUM(CASE WHEN se.occurred_at >= d.launch_at THEN se.quantity END), 0) AS regular_units,
          COALESCE(SUM(CASE WHEN se.occurred_at < d.launch_at THEN se.quantity END), 0) AS preorders,
          COALESCE(SUM(CASE WHEN se.occurred_at > ${windowStart} THEN se.quantity END), 0) AS units_in_window,
          MIN(se.occurred_at) AS first_sale_at,
          COUNT(DISTINCT se.order_id) AS orders,
          COUNT(DISTINCT CASE WHEN se.was_set_purchase THEN se.order_id END) AS set_orders
        FROM drop_items di
        JOIN drops d ON d.id = di.drop_id AND d.shop_id = di.shop_id
        LEFT JOIN sales_events se
          ON se.shop_id = di.shop_id
         AND se.variant_id = di.variant_id
         AND se.occurred_at <= LEAST(d.end_at, ${asOf})
         AND (
               se.occurred_at >= d.launch_at
           OR (se.is_preorder AND se.occurred_at >= LEAST(d.created_at, d.launch_at))
         )
        WHERE di.shop_id = ${shopId} AND di.drop_id IN (${ids})
        GROUP BY di.id`);
      return rows<Record<string, unknown>>(result).map((r) => ({
        dropItemId: Number(r.drop_item_id),
        regularUnits: Number(r.regular_units),
        preorders: Number(r.preorders),
        unitsInWindow: Number(r.units_in_window),
        firstSaleAt: r.first_sale_at ? new Date(r.first_sale_at as string | Date) : null,
        orders: Number(r.orders),
        setOrders: Number(r.set_orders),
      }));
    },

    /**
     * Available units per variant at `asOf`: the latest inventory snapshot at or before
     * it. Variants with no snapshot that old are left out (the caller falls back to the
     * current level). Only used for historical scoring; live runs read variants directly.
     */
    async availableAsOf(variantIds: readonly number[], asOf: Date): Promise<Map<number, number>> {
      if (variantIds.length === 0) return new Map();
      const ids = sql.join(
        variantIds.map((id) => sql`${id}`),
        sql`, `,
      );
      const result = await db.execute(sql`
        SELECT variant_id, available_qty FROM (
          SELECT variant_id, available_qty,
                 ROW_NUMBER() OVER (PARTITION BY variant_id ORDER BY captured_at DESC, id DESC) AS rn
          FROM inventory_snapshots
          WHERE shop_id = ${shopId} AND variant_id IN (${ids}) AND captured_at <= ${asOf}
        ) s WHERE rn = 1`);
      return new Map(
        rows<{ variant_id: number; available_qty: number }>(result).map((r) => [
          Number(r.variant_id),
          Number(r.available_qty),
        ]),
      );
    },

    /** Class products with their total available units: the input of set health. */
    async setProducts(): Promise<
      {
        id: number;
        title: string;
        handle: string;
        heroClass: HeroClass | null;
        slot: Slot | null;
        available: number;
      }[]
    > {
      const result = await db
        .select({
          id: products.id,
          title: products.title,
          handle: products.handle,
          heroClass: products.heroClass,
          slot: products.slot,
          // Oversold variants (negative stock) do not cancel out stock elsewhere.
          available: sql<string>`COALESCE(SUM(GREATEST(${variants.availableQty}, 0)), 0)`,
        })
        .from(products)
        .leftJoin(variants, eq(variants.productId, products.id))
        .where(
          shopWhere(products, shopId, isNotNull(products.heroClass), eq(products.status, 'ACTIVE')),
        )
        .groupBy(products.id);
      return result.map((r) => ({ ...r, available: Number(r.available) }));
    },

    async unitsSoldSince(from: Date): Promise<number> {
      const [row] = await db
        .select({ units: sum(salesEvents.quantity) })
        .from(salesEvents)
        .where(shopWhere(salesEvents, shopId, gte(salesEvents.occurredAt, from)));
      return Number(row?.units ?? 0);
    },

    async activeAlertCounts(): Promise<{ total: number; selloutRisk: number }> {
      const active = shopWhere(alerts, shopId, ne(alerts.status, 'resolved'));
      const [[total], [risk]] = await Promise.all([
        db.select({ n: count() }).from(alerts).where(active),
        db
          .select({ n: count() })
          .from(alerts)
          .where(and(active, eq(alerts.type, 'SELLOUT_RISK'))),
      ]);
      return { total: total?.n ?? 0, selloutRisk: risk?.n ?? 0 };
    },
  };
}
