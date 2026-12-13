import { z } from 'zod';
import { ALERT_SEVERITIES, ALERT_STATUSES, type AlertSeverity } from './catalog';

export const alertListQuerySchema = z.object({
  status: z.enum(ALERT_STATUSES).optional(),
  severity: z.enum(ALERT_SEVERITIES).optional(),
  dropId: z.coerce.number().int().positive().optional(),
});
export type AlertListQuery = z.infer<typeof alertListQuerySchema>;

/** Lower rank = more urgent. Used to sort "Needs attention". */
export function severityRank(severity: AlertSeverity): number {
  return ALERT_SEVERITIES.indexOf(severity);
}
