import { Router } from 'express';
import type { Dashboard, RecomputeResult } from '@drop-planner/shared';
import type { AppContext } from '../lib/context';
import { handle } from '../middleware/validate';
import { getDashboard } from '../services/dashboardService';
import { runRecompute } from '../services/recomputeService';

export function dashboardRouter(ctx: AppContext): Router {
  const router = Router();
  router.get(
    '/',
    handle({}, ({ auth }): Promise<Dashboard> => getDashboard(auth.scope, ctx.now())),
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
