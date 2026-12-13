import { getDb, type DbOrTx } from './client';
import { activityRepository } from './repositories/activity';
import { alertsRepository } from './repositories/alerts';
import { catalogRepository } from './repositories/catalog';
import { dropsRepository } from './repositories/drops';
import { metricsRepository } from './repositories/metrics';
import { runsRepository } from './repositories/runs';
import { salesRepository } from './repositories/sales';
import { scoresRepository } from './repositories/scores';
import { setHealthRepository } from './repositories/setHealth';
import { settingsRepository } from './repositories/settings';

/**
 * The only door from request-handling code to tenant data.
 *
 * `forShop(shopId)` hands out repositories that are already bound to one shop: every
 * method filters with `shopWhere(table, shopId, …)` and every insert sets `shopId`. The
 * shop id comes from the verified session token (middleware/sessionToken.ts) or a
 * verified webhook, never from the request body. Routes cannot import the raw client
 * (ESLint `no-restricted-imports`), so forgetting the tenant filter would take effort.
 *
 * Repositories are added here as each feature needs them.
 */
export interface ShopScope {
  readonly shopId: number;
  readonly settings: ReturnType<typeof settingsRepository>;
  readonly activity: ReturnType<typeof activityRepository>;
  readonly alerts: ReturnType<typeof alertsRepository>;
  readonly catalog: ReturnType<typeof catalogRepository>;
  readonly sales: ReturnType<typeof salesRepository>;
  readonly drops: ReturnType<typeof dropsRepository>;
  readonly scores: ReturnType<typeof scoresRepository>;
  readonly metrics: ReturnType<typeof metricsRepository>;
  readonly setHealth: ReturnType<typeof setHealthRepository>;
  readonly runs: ReturnType<typeof runsRepository>;
  /** Runs `fn` in one transaction with repositories bound to it. */
  transaction<T>(fn: (scope: ShopScope) => Promise<T>): Promise<T>;
}

export function forShop(shopId: number, db: DbOrTx = getDb()): ShopScope {
  return {
    shopId,
    settings: settingsRepository(db, shopId),
    activity: activityRepository(db, shopId),
    alerts: alertsRepository(db, shopId),
    catalog: catalogRepository(db, shopId),
    sales: salesRepository(db, shopId),
    drops: dropsRepository(db, shopId),
    scores: scoresRepository(db, shopId),
    metrics: metricsRepository(db, shopId),
    setHealth: setHealthRepository(db, shopId),
    runs: runsRepository(db, shopId),
    transaction(fn) {
      return db.transaction((tx) => fn(forShop(shopId, tx)));
    },
  };
}
