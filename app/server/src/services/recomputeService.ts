import { SCORED_STATUSES, type RecomputeResult, type Settings } from '@drop-planner/shared';
import type { DropRow } from '../db/repositories/drops';
import type { RunTrigger } from '../db/repositories/runs';
import type { ScoreRow } from '../db/repositories/scores';
import type { ShopScope } from '../db/scoped';
import { evaluateAlerts, type AlertDropInput } from '../domain/alertRules';
import {
  computeDropDemand,
  VELOCITY_WINDOW_HOURS,
  type DemandItemInput,
} from '../domain/demandScore';
import { dueTransitions } from '../domain/dropStatus';
import { recommendRestock } from '../domain/restock';
import { computeSetHealth } from '../domain/setHealth';
import type { AppContext } from '../lib/context';
import { AppError } from '../lib/errors';
import { applyAlertChanges } from './alertService';
import { checkSetBonus } from './setBonusService';
import { SET_BONUS_DEDUPE_KEY, setBonusAlert } from '../domain/setBonus';
import { variantLabel } from './views';

/**
 * The recompute job: the one place where stored facts (sales, stock, drops) turn into
 * derived ones (scores, set health, alerts). Runs every 15 minutes from the scheduler,
 * on "Recalculate now", and after a settings change.
 *
 *   1. auto status transitions (scheduled → live → ended), logged as `system`;
 *   2. demand score + restock for every item of scheduled and live drops;
 *   3. set health per class;
 *   4. alert reconcile (open / refresh / auto-resolve).
 *
 * Results are written as snapshots rather than computed on each page load: the
 * dashboard reads a handful of rows, score history is free (it is the snapshots), and
 * "why did this alert open?" can be answered from what the job actually saw.
 */

/** A crashed run frees the shop after this long. */
export const RECOMPUTE_LOCK_MS = 5 * 60_000;

export interface ScoredItem {
  dropId: number;
  dropItemId: number;
  variantId: number;
  label: string;
  stockCap: number;
  preorderEnabled: boolean;
  preorderCap: number;
  unitsSold: number;
  preorders: number;
  available: number;
  score: ScoreRow;
}

/** What the job needs from the app context: the database and a clock, not Shopify. */
export type RecomputeDeps = Pick<AppContext, 'shops' | 'scopeFor' | 'logger' | 'now'> &
  // Optional: the seed runs offline, so it skips the set-bonus check.
  Partial<Pick<AppContext, 'adminApi'>>;

/**
 * Scores every item of `drops` as of `asOf`. Stock is the live variant level unless
 * `stockAt` says otherwise: the seed's score backfill passes stock reconstructed for
 * each past moment, so history is produced by exactly the code that scores live.
 */
export async function scoreDrops(
  scope: ShopScope,
  drops: readonly DropRow[],
  settings: Settings,
  asOf: Date,
  options: { stockAt?: (variantId: number, liveAvailable: number) => number } = {},
): Promise<ScoredItem[]> {
  const dropIds = drops.map((d) => d.id);
  const [items, stats] = await Promise.all([
    scope.drops.listItemsForDrops(dropIds),
    scope.metrics.itemSalesStats(dropIds, asOf, VELOCITY_WINDOW_HOURS),
  ]);
  const statsByItem = new Map(stats.map((s) => [s.dropItemId, s]));
  const stockAt = options.stockAt ?? ((_variantId: number, live: number) => live);

  return drops.flatMap((drop) => {
    const dropItems = items.filter((i) => i.item.dropId === drop.id);
    if (dropItems.length === 0) return [];

    const rows = dropItems.map(({ item, variant, product }) => {
      const s = statsByItem.get(item.id);
      const input: DemandItemInput = {
        unitsSold: (s?.regularUnits ?? 0) + (s?.preorders ?? 0),
        available: stockAt(variant.id, variant.availableQty),
        unitsInWindow: s?.unitsInWindow ?? 0,
        preorderEnabled: item.preorderEnabled,
        preorders: s?.preorders ?? 0,
        preorderCap: item.preorderCap,
        ordersWithProduct: s?.orders ?? 0,
        setOrdersWithProduct: s?.setOrders ?? 0,
        heroClass: product.heroClass,
      };
      return { item, variant, product, input, firstSaleAt: s?.firstSaleAt ?? null };
    });

    // Sales open at the first preorder if there was one, else at launch.
    const salesOpenedAt = rows.reduce(
      (earliest, r) => (r.firstSaleAt && r.firstSaleAt < earliest ? r.firstSaleAt : earliest),
      drop.launchAt,
    );
    const results = computeDropDemand(
      rows.map((r) => r.input),
      { weights: settings.weights, launchAt: drop.launchAt, salesOpenedAt, now: asOf },
    );

    return rows.map((r, index): ScoredItem => {
      const result = results[index];
      if (!result) throw new Error('unreachable: score count mismatch');
      return {
        dropId: drop.id,
        dropItemId: r.item.id,
        variantId: r.variant.id,
        label: variantLabel(r.product.title, r.variant.title),
        stockCap: r.item.stockCap,
        preorderEnabled: r.item.preorderEnabled,
        preorderCap: r.item.preorderCap,
        unitsSold: r.input.unitsSold,
        preorders: r.input.preorders,
        available: r.input.available,
        score: {
          dropItemId: r.item.id,
          score: result.score,
          tier: result.tier,
          factors: result.factors,
          velocityPerHour: result.velocityPerHour,
          projectedSelloutAt: result.projectedSelloutAt,
          recommendedRestock: recommendRestock({
            velocityPerHour: result.velocityPerHour,
            available: r.input.available,
            launchAt: drop.launchAt,
            endAt: drop.endAt,
            now: asOf,
            safetyBufferPct: settings.safetyBufferPct,
            heroClass: r.product.heroClass,
            setSize: settings.setSize,
          }),
          computedAt: asOf,
        },
      };
    });
  });
}

/**
 * Moves drops whose launch or end has passed. Each step is a compare-and-set, so a
 * merchant cancelling the drop at the same moment wins cleanly instead of being
 * overwritten.
 */
export async function applyDueTransitions(scope: ShopScope, now: Date): Promise<number> {
  let applied = 0;
  for (const drop of await scope.drops.listByStatus(['scheduled', 'live'])) {
    let from = drop.status;
    for (const to of dueTransitions(drop, now)) {
      const moved = await scope.transaction(async (tx) => {
        if (!(await tx.drops.setStatus(drop.id, from, to))) return false;
        await tx.activity.record({
          actorType: 'system',
          entityType: 'drop',
          entityId: drop.id,
          action: 'drop.status_changed',
          subject: drop.name,
          diff: {
            before: { status: from },
            after: {
              status: to,
              reason: to === 'live' ? 'Launch time reached' : 'End time reached',
            },
          },
        });
        return true;
      });
      if (!moved) break;
      applied += 1;
      from = to;
    }
  }
  return applied;
}

export async function runRecompute(
  ctx: RecomputeDeps,
  shopId: number,
  trigger: RunTrigger,
): Promise<RecomputeResult> {
  const startedAt = ctx.now();
  if (!(await ctx.shops.claimRecomputeLock(shopId, startedAt, RECOMPUTE_LOCK_MS))) {
    throw new AppError(
      'RECOMPUTE_IN_PROGRESS',
      'A recalculation is already running. Results will appear in a moment.',
    );
  }
  const scope = ctx.scopeFor(shopId);
  const runId = await scope.runs.start(trigger, startedAt);
  try {
    const transitions = await applyDueTransitions(scope, startedAt);
    const settings = await scope.settings.get();
    const drops = await scope.drops.listByStatus(SCORED_STATUSES);
    const scored = await scoreDrops(scope, drops, settings, startedAt);
    const setHealth = computeSetHealth(await scope.metrics.setProducts(), {
      setSize: settings.setSize,
      lowStockThreshold: settings.setLowStockThreshold,
    });

    const alertDrops: AlertDropInput[] = drops.map((drop) => ({
      id: drop.id,
      name: drop.name,
      status: drop.status,
      launchAt: drop.launchAt,
      endAt: drop.endAt,
      items: scored
        .filter((s) => s.dropId === drop.id)
        .map((s) => ({
          dropItemId: s.dropItemId,
          variantId: s.variantId,
          label: s.label,
          available: s.available,
          stockCap: s.stockCap,
          unitsSold: s.unitsSold,
          preorderEnabled: s.preorderEnabled,
          preorders: s.preorders,
          preorderCap: s.preorderCap,
          projectedSelloutAt: s.score.projectedSelloutAt,
        })),
    }));
    const desired = evaluateAlerts({ drops: alertDrops, setHealth, settings, now: startedAt });

    // Theme vs discounts vs set size. When it can't run, its alert is left untouched.
    const shop = ctx.adminApi ? await ctx.shops.findById(shopId) : null;
    const bonus =
      shop && ctx.adminApi
        ? await checkSetBonus(
            { adminApi: ctx.adminApi, logger: ctx.logger, now: ctx.now },
            shop.shopDomain,
            settings.setSize,
          )
        : null;
    const bonusAlert = bonus ? setBonusAlert(bonus) : null;
    if (bonusAlert) desired.push(bonusAlert);
    const unknownKeys = new Set(
      !bonus || bonus.state === 'unavailable' ? [SET_BONUS_DEDUPE_KEY] : [],
    );

    const alerts = await scope.transaction(async (tx) => {
      await tx.scores.insertMany(scored.map((s) => s.score));
      await tx.setHealth.insertMany(setHealth, startedAt);
      return applyAlertChanges(tx, desired, startedAt, unknownKeys);
    });

    const finishedAt = ctx.now();
    const stats = {
      transitions,
      scoredItems: scored.length,
      alertsOpened: alerts.opened,
      alertsUpdated: alerts.updated,
      alertsResolved: alerts.resolved,
    };
    await scope.runs.finish(runId, finishedAt, stats);
    ctx.logger.info({ shopId, trigger, runId, ...stats }, 'recompute finished');
    return {
      runId,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      scoredItems: stats.scoredItems,
      alertsOpened: stats.alertsOpened,
      alertsResolved: stats.alertsResolved,
      transitions,
    };
  } catch (error) {
    await scope.runs
      .fail(runId, ctx.now(), error instanceof Error ? error.message : String(error))
      .catch((failError: unknown) =>
        ctx.logger.error({ err: failError }, 'could not mark run failed'),
      );
    throw error;
  } finally {
    await ctx.shops.releaseRecomputeLock(shopId);
  }
}

export function isRecomputeBusy(error: unknown): boolean {
  return error instanceof AppError && error.code === 'RECOMPUTE_IN_PROGRESS';
}
