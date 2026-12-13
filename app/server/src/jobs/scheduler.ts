import cron from 'node-cron';
import type { AppContext } from '../lib/context';
import { isRecomputeBusy, runRecompute, type RecomputeDeps } from '../services/recomputeService';

/** Every 15 minutes, on the quarter hour. */
export const RECOMPUTE_CRON = '*/15 * * * *';

/**
 * One pass over every installed shop. Shops run one after another so a large tenant
 * cannot starve the database; a busy shop (someone clicked "Recalculate now") is skipped,
 * and one shop failing never stops the rest.
 *
 * In-process cron is enough for one server. With several instances or many shops this
 * becomes a queue with one job per shop (APP_DECISIONS.md); the per-shop lock in the
 * database already makes concurrent runs safe.
 */
export async function recomputeAllShops(
  ctx: RecomputeDeps,
): Promise<{ ran: number; skipped: number; failed: number }> {
  const totals = { ran: 0, skipped: 0, failed: 0 };
  for (const shop of await ctx.shops.listInstalled()) {
    try {
      await runRecompute(ctx, shop.id, 'cron');
      totals.ran += 1;
    } catch (error) {
      if (isRecomputeBusy(error)) {
        totals.skipped += 1;
      } else {
        totals.failed += 1;
        ctx.logger.error({ err: error, shop: shop.shopDomain }, 'scheduled recompute failed');
      }
    }
  }
  return totals;
}

export interface Scheduler {
  stop(): Promise<void>;
}

export function startScheduler(ctx: AppContext): Scheduler {
  const task = cron.schedule(
    RECOMPUTE_CRON,
    async () => {
      const totals = await recomputeAllShops(ctx);
      ctx.logger.info(totals, 'scheduled recompute pass done');
    },
    // A pass that runs long is not started twice.
    { name: 'recompute', noOverlap: true, timezone: 'UTC' },
  );
  ctx.logger.info({ cron: RECOMPUTE_CRON }, 'scheduler started');
  return {
    async stop() {
      await task.stop();
    },
  };
}
