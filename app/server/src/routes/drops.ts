import { Router } from 'express';
import { z } from 'zod';
import {
  dropInputSchema,
  dropListQuerySchema,
  dropTransitionSchema,
  idParamSchema,
  type DropDetail,
  type DropSummary,
  type ItemHistory,
  type Page,
} from '@drop-planner/shared';
import type { AppContext } from '../lib/context';
import { handle } from '../middleware/validate';
import {
  createDrop,
  getDropDetail,
  getItemHistory,
  listDrops,
  transitionDrop,
  updateDrop,
} from '../services/dropService';

const itemParams = z.object({
  id: z.coerce.number().int().positive(),
  itemId: z.coerce.number().int().positive(),
});

/** Thin HTTP layer: parse with the shared schemas, delegate to dropService. */
export function dropsRouter(ctx: AppContext): Router {
  const router = Router();

  router.get(
    '/',
    handle({ query: dropListQuerySchema }, ({ auth, query }): Promise<Page<DropSummary>> =>
      listDrops(auth.scope, query),
    ),
  );

  router.post(
    '/',
    handle({ body: dropInputSchema, status: 201 }, ({ auth, body }): Promise<DropDetail> =>
      createDrop(ctx, auth, body),
    ),
  );

  router.get(
    '/:id',
    handle({ params: idParamSchema }, ({ auth, params }): Promise<DropDetail> =>
      getDropDetail(auth.scope, params.id, ctx.now()),
    ),
  );

  router.patch(
    '/:id',
    handle(
      { params: idParamSchema, body: dropInputSchema },
      ({ auth, params, body }): Promise<DropDetail> => updateDrop(ctx, auth, params.id, body),
    ),
  );

  router.post(
    '/:id/transition',
    handle(
      { params: idParamSchema, body: dropTransitionSchema },
      ({ auth, params, body }): Promise<DropDetail> =>
        transitionDrop(ctx, auth, params.id, body.to),
    ),
  );

  router.get(
    '/:id/items/:itemId/history',
    handle({ params: itemParams }, ({ auth, params }): Promise<ItemHistory> =>
      getItemHistory(auth.scope, params.id, params.itemId, ctx.now()),
    ),
  );

  return router;
}
