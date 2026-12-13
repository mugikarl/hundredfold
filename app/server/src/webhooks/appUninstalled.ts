import { z } from 'zod';
import { defineHandler } from './types';

/** Marks the shop uninstalled and forgets its token and sessions. Data is kept until shop/redact. */
export const appUninstalled = defineHandler({
  schema: z.object({}).loose(),
  allowUninstalled: true,
  async apply({ ctx, scope, shops, sessionStorage, shop, meta }) {
    await shops.markUninstalled(shop.id, ctx.now());
    const sessions = await sessionStorage.findSessionsByShop(shop.shopDomain);
    await sessionStorage.deleteSessions(sessions.map((s) => s.id));
    await scope.activity.record({
      actorType: 'webhook',
      actorId: meta.topic,
      entityType: 'shop',
      entityId: shop.id,
      action: 'app.uninstalled',
    });
  },
});
