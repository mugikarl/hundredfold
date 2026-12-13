import { settingsSchema, type Settings, type SettingsView } from '@drop-planner/shared';
import type { ShopScope } from '../db/scoped';
import { diffFields } from '../domain/diff';
import type { AppContext } from '../lib/context';
import type { AuthContext } from '../middleware/locals';
import { staffActor } from './activityService';
import { isRecomputeBusy, runRecompute } from './recomputeService';

export async function getSettings(scope: ShopScope): Promise<SettingsView> {
  const found = await scope.settings.find();
  if (found) return found;
  await scope.settings.ensureDefaults();
  const created = await scope.settings.find();
  if (!created) throw new Error('settings row missing after ensureDefaults');
  return created;
}

/** Flat keys ("weights.velocity") so the activity log shows exactly which knob moved. */
function flatten(settings: Settings | SettingsView): Record<string, number> {
  const { weights, ...rest } = settingsSchema.parse(settings);
  return {
    ...Object.fromEntries(Object.entries(weights).map(([key, value]) => [`weights.${key}`, value])),
    ...rest,
  };
}

/**
 * Saves and logs the change, then rescores right away so the merchant sees the effect of
 * new weights without waiting up to 15 minutes. A busy job is fine: it will pick the new
 * settings up when it reads them.
 */
export async function updateSettings(
  ctx: AppContext,
  auth: AuthContext,
  input: Settings,
): Promise<SettingsView> {
  const before = await getSettings(auth.scope);
  const saved = await auth.scope.transaction(async (tx) => {
    const result = await tx.settings.save(input);
    const diff = diffFields(flatten(before), flatten(input));
    if (diff) {
      await tx.activity.record({
        ...staffActor(auth),
        entityType: 'settings',
        entityId: null,
        action: 'settings.updated',
        diff,
      });
    }
    return { result, changed: diff !== null };
  });

  if (saved.changed) {
    try {
      await runRecompute(ctx, auth.shopId, 'manual');
    } catch (error) {
      if (!isRecomputeBusy(error)) {
        ctx.logger.warn(
          { err: error, shopId: auth.shopId },
          'rescore after settings change failed',
        );
      }
    }
  }
  return saved.result;
}
