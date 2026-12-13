import { Router } from 'express';
import { alertListQuerySchema, idParamSchema, type AlertView } from '@drop-planner/shared';
import type { AppContext } from '../lib/context';
import { handle } from '../middleware/validate';
import { acknowledgeAlert, resolveAlert } from '../services/alertService';

export function alertsRouter(ctx: AppContext): Router {
  const router = Router();
  router.get(
    '/',
    handle({ query: alertListQuerySchema }, ({ auth, query }): Promise<AlertView[]> =>
      auth.scope.alerts.list(query),
    ),
  );
  router.post(
    '/:id/acknowledge',
    handle({ params: idParamSchema }, ({ auth, params }): Promise<AlertView> =>
      acknowledgeAlert(auth, params.id, ctx.now()),
    ),
  );
  router.post(
    '/:id/resolve',
    handle({ params: idParamSchema }, ({ auth, params }): Promise<AlertView> =>
      resolveAlert(auth, params.id, ctx.now()),
    ),
  );
  return router;
}
