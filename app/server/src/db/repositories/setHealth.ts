import { sql } from 'drizzle-orm';
import type { HeroClass, SetHealthStatus, SetHealthView, Slot } from '@drop-planner/shared';
import type { SetHealthResult } from '../../domain/setHealth';
import { schema, type DbOrTx } from '../client';
import { fromDbDate } from '../dates';

const { setHealthSnapshots } = schema;

export function setHealthRepository(db: DbOrTx, shopId: number) {
  return {
    async insertMany(results: readonly SetHealthResult[], computedAt: Date): Promise<void> {
      if (results.length === 0) return;
      await db.insert(setHealthSnapshots).values(
        results.map((r) => ({
          shopId,
          heroClass: r.heroClass,
          status: r.status,
          slots: r.slots,
          blockingSlots: r.blockingSlots,
          stockedSlots: r.stockedSlots,
          anyStockSlots: r.anyStockSlots,
          setSize: r.setSize,
          computedAt,
        })),
      );
    },

    /** The most recent snapshot per class. */
    async latest(): Promise<SetHealthView[]> {
      const [rows] = await db.execute(sql`
        SELECT * FROM (
          SELECT s.*, ROW_NUMBER() OVER (PARTITION BY s.class ORDER BY s.computed_at DESC, s.id DESC) AS rn
          FROM set_health_snapshots s WHERE s.shop_id = ${shopId}
        ) ranked WHERE rn = 1`);
      const json = <T>(value: unknown): T =>
        typeof value === 'string' ? (JSON.parse(value) as T) : (value as T);
      return (rows as unknown as Record<string, unknown>[]).map((r) => ({
        heroClass: r.class as HeroClass,
        status: r.status as SetHealthStatus,
        slots: json<SetHealthView['slots']>(r.slots),
        blockingSlots: json<Slot[]>(r.blocking_slots),
        stockedSlots: Number(r.stocked_slots),
        anyStockSlots: Number(r.any_stock_slots),
        setSize: Number(r.set_size),
        computedAt: fromDbDate(r.computed_at).toISOString(),
      }));
    },
  };
}
