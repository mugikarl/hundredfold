import type { RunTrigger } from '../db/repositories/runs';
import type { AppContext } from '../lib/context';
import { isRecomputeBusy, runRecompute } from './recomputeService';

export const RECOMPUTE_DEBOUNCE_MS = 5_000;

/**
 * Recalculation when stock changes, so scores, set health and alerts don't wait for the
 * next 15-minute run. In-process like the scheduler: a restart drops what is pending, and
 * the recompute at startup covers it.
 */
export interface RecomputeQueue {
  /** Recalculate soon. Requests for one shop within the delay become a single run. */
  request(shopId: number, trigger: RunTrigger, reason: string): void;
  /** Recalculate now; if another run holds the lock, queue one behind it. Never throws. */
  run(shopId: number, trigger: RunTrigger, reason: string): Promise<void>;
  /** Run everything pending without waiting for the delay (tests). */
  flush(): Promise<void>;
  stop(): void;
}

export function createRecomputeQueue(
  ctx: AppContext,
  { delayMs = RECOMPUTE_DEBOUNCE_MS }: { delayMs?: number } = {},
): RecomputeQueue {
  const pending = new Map<number, { timer: NodeJS.Timeout; trigger: RunTrigger; reason: string }>();

  function cancel(shopId: number): void {
    clearTimeout(pending.get(shopId)?.timer);
    pending.delete(shopId);
  }

  function request(shopId: number, trigger: RunTrigger, reason: string): void {
    if (pending.has(shopId)) return;
    const timer = setTimeout(() => {
      pending.delete(shopId);
      void run(shopId, trigger, reason);
    }, delayMs);
    timer.unref();
    pending.set(shopId, { timer, trigger, reason });
  }

  async function run(shopId: number, trigger: RunTrigger, reason: string): Promise<void> {
    // A request still waiting is covered by this run.
    cancel(shopId);
    try {
      const result = await runRecompute(ctx, shopId, trigger);
      await ctx.scopeFor(shopId).activity.record({
        actorType: 'system',
        actorId: 'recompute',
        entityType: 'shop',
        entityId: shopId,
        action: 'scores.recalculated',
        diff: {
          before: null,
          after: {
            reason,
            scoredItems: result.scoredItems,
            alertsOpened: result.alertsOpened,
            alertsResolved: result.alertsResolved,
          },
        },
      });
    } catch (error) {
      // The running job may have read the old stock, so try again after it.
      if (isRecomputeBusy(error)) request(shopId, trigger, reason);
      else ctx.logger.error({ err: error, shopId }, 'recalculation after a stock change failed');
    }
  }

  return {
    request,
    run,
    async flush() {
      for (const [shopId, { trigger, reason }] of [...pending]) await run(shopId, trigger, reason);
    },
    stop() {
      for (const shopId of [...pending.keys()]) cancel(shopId);
    },
  };
}
