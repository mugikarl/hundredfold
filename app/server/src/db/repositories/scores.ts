import { asc, eq, sql } from 'drizzle-orm';
import type { DemandFactor, Tier } from '@drop-planner/shared';
import { schema, type DbOrTx } from '../client';
import { shopWhere } from '../scope';

const { demandScores } = schema;

export interface ScoreRow {
  dropItemId: number;
  score: number;
  tier: Tier;
  factors: DemandFactor[];
  velocityPerHour: number;
  projectedSelloutAt: Date | null;
  recommendedRestock: number;
  computedAt: Date;
}

function toScoreRow(r: Record<string, unknown>): ScoreRow {
  const factors =
    typeof r.factors === 'string'
      ? (JSON.parse(r.factors) as DemandFactor[])
      : (r.factors as DemandFactor[]);
  return {
    dropItemId: Number(r.drop_item_id),
    score: Number(r.score),
    tier: r.tier as Tier,
    factors,
    velocityPerHour: Number(r.velocity_per_hour),
    projectedSelloutAt: r.projected_sellout_at
      ? new Date(r.projected_sellout_at as string | Date)
      : null,
    recommendedRestock: Number(r.recommended_restock),
    computedAt: new Date(r.computed_at as string | Date),
  };
}

export function scoresRepository(db: DbOrTx, shopId: number) {
  return {
    async insertMany(rows: readonly ScoreRow[]): Promise<void> {
      if (rows.length === 0) return;
      await db.insert(demandScores).values(rows.map((r) => ({ shopId, ...r })));
    },

    /**
     * Latest score per item, plus the latest one at or before `previousAt` (≈24 h ago)
     * for the trend arrow. One window-function query per question instead of N+1.
     */
    async latestForItems(
      itemIds: readonly number[],
      previousAt: Date,
    ): Promise<Map<number, { latest: ScoreRow; previousScore: number | null }>> {
      const result = new Map<number, { latest: ScoreRow; previousScore: number | null }>();
      if (itemIds.length === 0) return result;
      const ids = sql.join(
        itemIds.map((id) => sql`${id}`),
        sql`, `,
      );
      const ranked = (extra: ReturnType<typeof sql>) => sql`
        SELECT * FROM (
          SELECT ds.*, ROW_NUMBER() OVER (PARTITION BY ds.drop_item_id ORDER BY ds.computed_at DESC, ds.id DESC) AS rn
          FROM demand_scores ds
          WHERE ds.shop_id = ${shopId} AND ds.drop_item_id IN (${ids}) ${extra}
        ) ranked WHERE rn = 1`;
      const [[latest], [previous]] = await Promise.all([
        db.execute(ranked(sql``)),
        db.execute(ranked(sql`AND ds.computed_at <= ${previousAt}`)),
      ]);
      const previousByItem = new Map(
        (previous as unknown as Record<string, unknown>[]).map((r) => [
          Number(r.drop_item_id),
          Number(r.score),
        ]),
      );
      for (const raw of latest as unknown as Record<string, unknown>[]) {
        const row = toScoreRow(raw);
        result.set(row.dropItemId, {
          latest: row,
          previousScore: previousByItem.get(row.dropItemId) ?? null,
        });
      }
      return result;
    },

    async history(dropItemId: number, limit = 500) {
      const rows = await db
        .select({
          computedAt: demandScores.computedAt,
          score: demandScores.score,
          tier: demandScores.tier,
        })
        .from(demandScores)
        .where(shopWhere(demandScores, shopId, eq(demandScores.dropItemId, dropItemId)))
        .orderBy(asc(demandScores.computedAt))
        .limit(limit);
      return rows;
    },
  };
}
