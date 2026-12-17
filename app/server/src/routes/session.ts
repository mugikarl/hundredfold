import { Router } from 'express';
import type { SessionInfo } from '@drop-planner/shared';
import type { AppContext } from '../lib/context';
import { notFound } from '../lib/errors';
import { PREVIEW_USER_ID } from '../middleware/devPreview';
import { handle } from '../middleware/validate';

/** "Who am I": lets the web shell confirm the session and show the shop. */
export function sessionRouter(ctx: AppContext): Router {
  const router = Router();
  router.get(
    '/',
    handle({}, async ({ auth }): Promise<SessionInfo> => {
      const shop = await ctx.shops.findInstalledByDomain(auth.shopDomain);
      if (!shop) throw notFound('Shop');
      return {
        shopDomain: shop.shopDomain,
        staffUserId: auth.userId,
        scopes: shop.scopes.split(',').filter(Boolean),
        installedAt: shop.installedAt.toISOString(),
        lastSyncedAt: shop.lastSyncedAt?.toISOString() ?? null,
        catalogUpdatedAt: shop.catalogUpdatedAt?.toISOString() ?? null,
        devPreview: auth.userId === PREVIEW_USER_ID && ctx.config.devPreviewShop !== null,
      };
    }),
  );
  return router;
}
