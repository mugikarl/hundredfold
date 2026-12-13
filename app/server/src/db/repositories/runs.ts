import { and, desc, eq } from 'drizzle-orm';
import { schema, type DbOrTx } from '../client';
import { shopWhere } from '../scope';

const { schedulerRuns } = schema;

export type RunTrigger = (typeof schedulerRuns.$inferInsert)['trigger'];

export function runsRepository(db: DbOrTx, shopId: number) {
  return {
    async start(trigger: RunTrigger, startedAt: Date): Promise<number> {
      const [row] = await db
        .insert(schedulerRuns)
        .values({ shopId, trigger, status: 'running', startedAt })
        .$returningId();
      if (!row) throw new Error('scheduler run insert returned no id');
      return row.id;
    },

    async finish(id: number, finishedAt: Date, stats: Record<string, number>): Promise<void> {
      await db
        .update(schedulerRuns)
        .set({ status: 'succeeded', finishedAt, stats })
        .where(shopWhere(schedulerRuns, shopId, eq(schedulerRuns.id, id)));
    },

    async fail(id: number, finishedAt: Date, error: string): Promise<void> {
      await db
        .update(schedulerRuns)
        .set({ status: 'failed', finishedAt, error: error.slice(0, 2000) })
        .where(shopWhere(schedulerRuns, shopId, eq(schedulerRuns.id, id)));
    },

    /** When scores were last brought up to date ("Last recalculated …"). */
    async lastSucceededAt(): Promise<Date | null> {
      const [row] = await db
        .select({ finishedAt: schedulerRuns.finishedAt })
        .from(schedulerRuns)
        .where(shopWhere(schedulerRuns, shopId, and(eq(schedulerRuns.status, 'succeeded'))))
        .orderBy(desc(schedulerRuns.finishedAt))
        .limit(1);
      return row?.finishedAt ?? null;
    },
  };
}
