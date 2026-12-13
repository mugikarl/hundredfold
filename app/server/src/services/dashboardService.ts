import {
  SCORED_STATUSES,
  type Dashboard,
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
 * One request for the whole dashboard. Everything here reads stored rows: the job did the
 * computing, so the page costs a few indexed queries however much history exists.
 */
export async function getDashboard(scope: ShopScope, now: Date): Promise<Dashboard> {
  const [active, unitsSold7d, alertCounts, alerts, setHealth, lastRecalculatedAt, upcoming] =
    await Promise.all([
      scope.drops.listByStatus(SCORED_STATUSES),
      scope.metrics.unitsSoldSince(new Date(now.getTime() - 7 * DAY_MS)),
      scope.metrics.activeAlertCounts(),
      scope.alerts.listActive(),
      latestSetHealth(scope),
      scope.runs.lastSucceededAt(),
      scope.drops.listUpcoming(now, new Date(now.getTime() + UPCOMING_DAYS * DAY_MS)),
    ]);

  const [leaderboard, upcomingDrops] = await Promise.all([
    buildLeaderboard(scope, active, now),
    summarize(scope, upcoming, now),
  ]);

  return {
    kpis: {
      liveDrops: active.filter((d) => d.status === 'live').length,
      unitsSold7d,
      selloutRisk: alertCounts.selloutRisk,
      brokenSets: setHealth.filter((s) => s.status === 'broken').length,
      openAlerts: alertCounts.total,
    },
    alerts,
    leaderboard,
    setHealth,
    upcomingDrops,
    lastRecalculatedAt: lastRecalculatedAt?.toISOString() ?? null,
  };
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
async function latestSetHealth(scope: ShopScope): Promise<SetHealthView[]> {
  const stored = await scope.setHealth.latest();
  if (stored.length > 0) return stored;
  const settings = await scope.settings.get();
  return computeSetHealth(await scope.metrics.setProducts(), {
    setSize: settings.setSize,
    lowStockThreshold: settings.setLowStockThreshold,
  }).map((s) => ({ ...s, computedAt: null }));
}
