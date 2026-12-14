import { Router } from 'express';
import { settingsSchema, type SetBonusCheck, type SettingsView } from '@drop-planner/shared';
import type { AppContext } from '../lib/context';
import { handle } from '../middleware/validate';
import { checkSetBonus } from '../services/setBonusService';
import { getSettings, updateSettings } from '../services/settingsService';

export function settingsRouter(ctx: AppContext): Router {
  const router = Router();
  router.get(
    '/',
    handle({}, ({ auth }): Promise<SettingsView> => getSettings(auth.scope)),
  );
  router.put(
    '/',
    handle({ body: settingsSchema }, ({ auth, body }): Promise<SettingsView> =>
      updateSettings(ctx, auth, body),
    ),
  );
  // Live comparison of theme set bonus, admin discounts and set size (one Admin call).
  router.get(
    '/set-bonus',
    handle({}, async ({ auth }): Promise<SetBonusCheck> => {
      const settings = await getSettings(auth.scope);
      return checkSetBonus(ctx, auth.shopDomain, settings.setSize);
    }),
  );
  return router;
}
