import { Router } from 'express';
import type {
  DashboardDemand,
  DashboardOverview,
  RecomputeResult,
  SetHealthView,
} from '@drop-planner/shared';
import type { AppContext } from '../lib/context';
import { handle } from '../middleware/validate';
import { getDemand, getOverview, getSetHealth } from '../services/dashboardService';
import { runRecompute } from '../services/recomputeService';

export function dashboardRouter(ctx: AppContext): Router {
  const router = Router();
  router.get(
    '/overview',
    handle({}, ({ auth }): Promise<DashboardOverview> => getOverview(auth.scope, ctx.now())),
  );
  router.get(
    '/demand',
    handle({}, ({ auth }): Promise<DashboardDemand> => getDemand(auth.scope, ctx.now())),
  );
  router.get(
    '/sets',
    handle({}, ({ auth }): Promise<SetHealthView[]> => getSetHealth(auth.scope)),
  );
  return router;
}

/** "Recalculate now". 409 RECOMPUTE_IN_PROGRESS while a run holds the shop's lock. */
export function jobsRouter(ctx: AppContext): Router {
  const router = Router();
  router.post(
    '/recompute',
    handle({}, ({ auth }): Promise<RecomputeResult> => runRecompute(ctx, auth.shopId, 'manual')),
  );
  return router;
}
