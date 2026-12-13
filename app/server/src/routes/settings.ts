import { Router } from 'express';
import { settingsSchema, type SettingsView } from '@drop-planner/shared';
import type { AppContext } from '../lib/context';
import { handle } from '../middleware/validate';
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
  return router;
}
