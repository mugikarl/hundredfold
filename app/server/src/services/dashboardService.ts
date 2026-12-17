import {
  SCORED_STATUSES,
  type DashboardDemand,
  type DashboardOverview,
  type LeaderboardRow,
  type SetHealthView,
} from '@drop-planner/shared';
import type { ShopScope } from '../db/scoped';
import { trendOf } from '../domain/dropMetrics';
import { computeSetHealth } from '../domain/setHealth';
import { DAY_MS } from '../domain/stats';
import { summarize } from './dropService';
import { toVariantRef } from './views';

export const LEADERBOARD_SIZE = 10;
export const UPCOMING_DAYS = 30;

/**
 * The dashboard's reads, one per section. Everything reads stored rows: the job did the
 * computing, so each costs a few indexed queries however much history exists.
 */
export async function getOverview(scope: ShopScope, now: Date): Promise<DashboardOverview> {
  const [lastRecalculatedAt, upcoming] = await Promise.all([
    scope.runs.lastSucceededAt(),
    scope.drops.listUpcoming(now, new Date(now.getTime() + UPCOMING_DAYS * DAY_MS)),
  ]);
  return {
    upcomingDrops: await summarize(scope, upcoming, now),
    lastRecalculatedAt: lastRecalculatedAt?.toISOString() ?? null,
  };
}

export async function getDemand(scope: ShopScope, now: Date): Promise<DashboardDemand> {
  const [active, unitsSold7d] = await Promise.all([
    scope.drops.listByStatus(SCORED_STATUSES),
    scope.metrics.unitsSoldSince(new Date(now.getTime() - 7 * DAY_MS)),
  ]);
  return { leaderboard: await buildLeaderboard(scope, active, now), unitsSold7d };
}

async function buildLeaderboard(
  scope: ShopScope,
  drops: Awaited<ReturnType<ShopScope['drops']['listByStatus']>>,
  now: Date,
): Promise<LeaderboardRow[]> {
  const items = await scope.drops.listItemsForDrops(drops.map((d) => d.id));
  const scores = await scope.scores.latestForItems(
    items.map((i) => i.item.id),
    new Date(now.getTime() - DAY_MS),
  );
  const names = new Map(drops.map((d) => [d.id, d.name]));
  return items
    .flatMap(({ item, variant, product }): LeaderboardRow[] => {
      const s = scores.get(item.id);
      if (!s) return [];
      return [
        {
          dropItemId: item.id,
          dropId: item.dropId,
          dropName: names.get(item.dropId) ?? '',
          variant: toVariantRef(variant, product),
          score: s.latest.score,
          tier: s.latest.tier,
          trend: trendOf(s.latest.score, s.previousScore),
        },
      ];
    })
    .sort(
      (a, b) => b.score - a.score || a.variant.product.title.localeCompare(b.variant.product.title),
    )
    .slice(0, LEADERBOARD_SIZE);
}

/**
 * The last stored snapshot per class. Before the first job run there is none, so the
 * grid is computed from the catalog on the spot (computedAt: null tells the UI so).
 */
export async function getSetHealth(scope: ShopScope): Promise<SetHealthView[]> {
  const stored = await scope.setHealth.latest();
  if (stored.length > 0) return stored;
  const settings = await scope.settings.get();
  return computeSetHealth(await scope.metrics.setProducts(), {
    setSize: settings.setSize,
    lowStockThreshold: settings.setLowStockThreshold,
  }).map((s) => ({ ...s, computedAt: null }));
}
