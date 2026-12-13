import { Router } from 'express';
import { classParamSchema, type VariantRef } from '@drop-planner/shared';
import type { AppContext } from '../lib/context';
import { handle } from '../middleware/validate';
import { syncCatalog, type SyncResult } from '../services/syncService';
import { compareBySlot, toVariantRef } from '../services/views';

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
  /** "Add whole class set": every variant of the class's products, in Armory slot order. */
  router.get(
    '/class/:class',
    handle({ params: classParamSchema }, async ({ auth, params }): Promise<VariantRef[]> => {
      const rows = await auth.scope.catalog.listClassVariants(params.class);
      return rows.map((r) => toVariantRef(r.variant, r.product)).sort(compareBySlot);
    }),
  );

  return router;
}
