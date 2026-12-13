import { Router } from 'express';
import { activityQuerySchema, type ActivityEntry, type CursorPage } from '@drop-planner/shared';
import { handle } from '../middleware/validate';

export function activityRouter(): Router {
  const router = Router();
  router.get(
    '/',
    handle({ query: activityQuerySchema }, ({ auth, query }): Promise<CursorPage<ActivityEntry>> =>
      auth.scope.activity.list(query),
    ),
  );
  return router;
}
