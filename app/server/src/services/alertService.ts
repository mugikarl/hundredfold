import type { AlertView } from '@drop-planner/shared';
import type { ShopScope } from '../db/scoped';
import { reconcileAlerts, type DesiredAlert } from '../domain/alertRules';
import { AppError, notFound } from '../lib/errors';
import type { AuthContext } from '../middleware/locals';
import { staffActor } from './activityService';

const SYSTEM = { actorType: 'system' as const, actorId: null };

/**
 * Makes the stored alerts match the alerts that should be open now (from the pure
 * `reconcileAlerts` diff), inside the caller's transaction. Opening, reopening and
 * resolving are logged; refreshed numbers in a message ("sells out in 5 h" → "4 h") are
 * not, or the log would fill with one line per alert per run.
 */
export async function applyAlertChanges(
  tx: ShopScope,
  desired: readonly DesiredAlert[],
  now: Date,
  /**
   * Conditions this run couldn't evaluate (the set-bonus check when Shopify is
   * unreachable): their alerts are left exactly as they are, neither resolved nor opened.
   */
  unknownKeys: ReadonlySet<string> = new Set(),
): Promise<{ opened: number; resolved: number; updated: number }> {
  const existing = (await tx.alerts.listActiveForReconcile()).filter(
    (a) => !unknownKeys.has(a.dedupeKey),
  );
  const plan = reconcileAlerts(desired, existing);
  const subjects = new Map(existing.map((a) => [a.id, a.subject]));

  for (const alert of plan.open) {
    const id = await tx.alerts.open(alert);
    await tx.activity.record({
      ...SYSTEM,
      entityType: 'alert',
      entityId: id,
      action: 'alert.opened',
      subject: alert.subject,
      diff: {
        before: null,
        after: { type: alert.type, severity: alert.severity, message: alert.message },
      },
    });
  }
  for (const change of plan.update) {
    await tx.alerts.update(change.id, change);
    if (change.reopen) {
      await tx.activity.record({
        ...SYSTEM,
        entityType: 'alert',
        entityId: change.id,
        action: 'alert.reopened',
        subject: change.subject,
        diff: {
          before: { status: 'acknowledged' },
          after: { status: 'open', severity: change.severity },
        },
      });
    }
  }
  await tx.alerts.resolve(plan.resolve, 'system', now);
  await tx.activity.recordMany(
    plan.resolve.map((id) => ({
      ...SYSTEM,
      entityType: 'alert' as const,
      entityId: id,
      action: 'alert.resolved',
      subject: subjects.get(id) ?? null,
      diff: { before: null, after: { reason: 'Condition cleared' } },
    })),
  );
  return { opened: plan.open.length, resolved: plan.resolve.length, updated: plan.update.length };
}

/** "Seen it": stays visible, but no longer counts as new. Idempotent. */
export async function acknowledgeAlert(
  auth: AuthContext,
  alertId: number,
  now: Date,
): Promise<AlertView> {
  const alert = await auth.scope.alerts.findView(alertId);
  if (!alert) throw notFound('Alert');
  if (alert.status === 'resolved') {
    throw new AppError('INVALID_TRANSITION', 'This alert is already resolved.');
  }
  if (alert.status === 'open') {
    const subject = (await auth.scope.alerts.findById(alertId))?.subject ?? null;
    await auth.scope.transaction(async (tx) => {
      await tx.alerts.acknowledge(alertId, now);
      await tx.activity.record({
        ...staffActor(auth),
        entityType: 'alert',
        entityId: alertId,
        action: 'alert.acknowledged',
        subject,
        diff: { before: { status: 'open' }, after: { status: 'acknowledged' } },
      });
    });
  }
  return (await auth.scope.alerts.findView(alertId)) ?? alert;
}

/**
 * "Fixed it". If the condition still holds, the next recompute opens a fresh alert:
 * resolving is a claim about the world, and the job checks it.
 */
export async function resolveAlert(
  auth: AuthContext,
  alertId: number,
  now: Date,
): Promise<AlertView> {
  const alert = await auth.scope.alerts.findView(alertId);
  if (!alert) throw notFound('Alert');
  if (alert.status !== 'resolved') {
    const subject = (await auth.scope.alerts.findById(alertId))?.subject ?? null;
    await auth.scope.transaction(async (tx) => {
      await tx.alerts.resolve([alertId], 'staff', now);
      await tx.activity.record({
        ...staffActor(auth),
        entityType: 'alert',
        entityId: alertId,
        action: 'alert.resolved',
        subject,
        diff: { before: { status: alert.status }, after: { status: 'resolved' } },
      });
    });
  }
  return (await auth.scope.alerts.findView(alertId)) ?? alert;
}
