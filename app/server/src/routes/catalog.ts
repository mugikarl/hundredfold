import { Router } from 'express';
import type { AppContext } from '../lib/context';
import { handle } from '../middleware/validate';
import { syncCatalog, type SyncResult } from '../services/syncService';

export function catalogRouter(ctx: AppContext): Router {
  const router = Router();

  /** "Resync catalog": full pull; real store stock replaces any seeded numbers. */
  router.post(
    '/resync',
    handle({}, async ({ auth }): Promise<SyncResult> => {
      const result = await syncCatalog(
        ctx,
        { id: auth.shopId, shopDomain: auth.shopDomain },
        { mode: 'full' },
      );
      await auth.scope.activity.record({
        actorType: 'staff',
        actorId: auth.userId,
        entityType: 'shop',
        entityId: auth.shopId,
        action: 'catalog.resync_requested',
      });
      return result;
    }),
  );
  return router;
}
