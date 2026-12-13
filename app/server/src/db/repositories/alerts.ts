import { asc, desc, eq, inArray, ne } from 'drizzle-orm';
import type { ActorType, AlertSeverity, AlertView } from '@drop-planner/shared';
import { schema, type DbOrTx } from '../client';
import { shopWhere } from '../scope';
import type { DesiredAlert, ExistingAlert } from '../../domain/alertRules';

const { alerts, drops } = schema;

export function alertsRepository(db: DbOrTx, shopId: number) {
  return {
    /** Open and acknowledged alerts: the set the reconciler diffs against. */
    async listActiveForReconcile(): Promise<ExistingAlert[]> {
      const rows = await db
        .select({
          id: alerts.id,
          dedupeKey: alerts.dedupeKey,
          status: alerts.status,
          severity: alerts.severity,
          message: alerts.message,
        })
        .from(alerts)
        .where(shopWhere(alerts, shopId, ne(alerts.status, 'resolved')));
      return rows.flatMap((r) => (r.status === 'resolved' ? [] : [{ ...r, status: r.status }]));
    },

    async listActive(): Promise<AlertView[]> {
      const rows = await db
        .select({ alert: alerts, dropName: drops.name })
        .from(alerts)
        .leftJoin(drops, eq(drops.id, alerts.dropId))
        .where(shopWhere(alerts, shopId, ne(alerts.status, 'resolved')))
        // MySQL orders ENUMs by declaration index: critical, warning, info.
        .orderBy(asc(alerts.severity), desc(alerts.createdAt));
      return rows.map(({ alert, dropName }) => ({
        id: alert.id,
        type: alert.type,
        severity: alert.severity,
        status: alert.status,
        message: alert.message,
        dropId: alert.dropId,
        dropName,
        variantId: alert.variantId,
        heroClass: alert.heroClass,
        createdAt: alert.createdAt.toISOString(),
        acknowledgedAt: alert.acknowledgedAt?.toISOString() ?? null,
        resolvedAt: alert.resolvedAt?.toISOString() ?? null,
        resolvedBy: alert.resolvedBy,
      }));
    },

    async findById(id: number) {
      const [row] = await db
        .select()
        .from(alerts)
        .where(shopWhere(alerts, shopId, eq(alerts.id, id)));
      return row ?? null;
    },

    async open(alert: DesiredAlert): Promise<number> {
      const [inserted] = await db
        .insert(alerts)
        .values({
          shopId,
          type: alert.type,
          severity: alert.severity,
          message: alert.message,
          dedupeKey: alert.dedupeKey,
          dropId: alert.dropId,
          variantId: alert.variantId,
          heroClass: alert.heroClass,
        })
        .$returningId();
      if (!inserted) throw new Error('alert insert returned no id');
      return inserted.id;
    },

    async update(id: number, patch: { severity: AlertSeverity; message: string; reopen: boolean }) {
      await db
        .update(alerts)
        .set({
          severity: patch.severity,
          message: patch.message,
          ...(patch.reopen ? { status: 'open' as const, acknowledgedAt: null } : {}),
        })
        .where(shopWhere(alerts, shopId, eq(alerts.id, id)));
    },

    async acknowledge(id: number, at: Date): Promise<void> {
      await db
        .update(alerts)
        .set({ status: 'acknowledged', acknowledgedAt: at })
        .where(shopWhere(alerts, shopId, eq(alerts.id, id), eq(alerts.status, 'open')));
    },

    async resolve(ids: readonly number[], by: ActorType, at: Date): Promise<void> {
      if (ids.length === 0) return;
      await db
        .update(alerts)
        .set({ status: 'resolved', resolvedAt: at, resolvedBy: by })
        .where(
          shopWhere(alerts, shopId, inArray(alerts.id, [...ids]), ne(alerts.status, 'resolved')),
        );
    },
  };
}
