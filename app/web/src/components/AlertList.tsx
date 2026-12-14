import { useState } from 'react';
import { CLASS_LABELS, type AlertSeverity, type AlertView } from '@drop-planner/shared';
import { formatRelative } from '../lib/format';
import { notify } from '../lib/notify';
import { useAcknowledgeAlert, useResolveAlert } from '../lib/queries';
import { ApiError } from '../lib/api';

const SEVERITY: Record<AlertSeverity, { tone: 'critical' | 'warning' | 'info'; label: string }> = {
  critical: { tone: 'critical', label: 'Critical' },
  warning: { tone: 'warning', label: 'Warning' },
  info: { tone: 'info', label: 'Info' },
};
const RANK: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };

/** Most urgent first; within a severity, unacknowledged before acknowledged, newest first. */
export function sortAlerts(alerts: AlertView[]): AlertView[] {
  return [...alerts].sort(
    (a, b) =>
      RANK[a.severity] - RANK[b.severity] ||
      Number(a.status === 'acknowledged') - Number(b.status === 'acknowledged') ||
      b.createdAt.localeCompare(a.createdAt),
  );
}

const COLLAPSED = 4;

/**
 * "Needs attention": the dashboard's action list. Acknowledge says "I've seen it" and
 * keeps the alert until its condition clears; Resolve closes it now (it reopens on the
 * next recalculation if the problem is still there, which the copy says).
 */
export function AlertList({ alerts }: { alerts: AlertView[] }) {
  const [expanded, setExpanded] = useState(false);
  const acknowledge = useAcknowledgeAlert();
  const resolve = useResolveAlert();

  if (alerts.length === 0) {
    return (
      <s-paragraph color="subdued">
        Nothing needs attention. Alerts appear here when stock, demand or a class set needs a
        decision.
      </s-paragraph>
    );
  }

  const sorted = sortAlerts(alerts);
  const shown = expanded ? sorted : sorted.slice(0, COLLAPSED);

  const run = (action: typeof acknowledge, id: number, done: string) =>
    action.mutate(id, {
      onSuccess: () => notify(done),
      onError: (error) =>
        notify(error instanceof ApiError ? error.message : 'Couldn’t update the alert', {
          isError: true,
        }),
    });

  return (
    <s-stack gap="none">
      <ul className="dp-list dp-alerts">
        {shown.map((alert) => {
          const severity = SEVERITY[alert.severity];
          const context =
            alert.dropName ?? (alert.heroClass ? `${CLASS_LABELS[alert.heroClass]} set` : null);
          return (
            <li key={alert.id} className="dp-list__item">
              <s-badge tone={severity.tone}>{severity.label}</s-badge>
              <div className="dp-alert__body">
                <s-stack gap="none">
                  <s-text type="strong">{alert.message}</s-text>
                  <s-text color="subdued">
                    {[context, `opened ${formatRelative(alert.createdAt)}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </s-text>
                </s-stack>
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  {alert.status === 'acknowledged' ? (
                    <>
                      <s-badge>Acknowledged</s-badge>
                      <s-button
                        variant="tertiary"
                        accessibilityLabel={`Resolve: ${alert.message}`}
                        onClick={() => run(resolve, alert.id, 'Alert resolved')}
                      >
                        Resolve
                      </s-button>
                    </>
                  ) : (
                    <s-button
                      accessibilityLabel={`Acknowledge: ${alert.message}`}
                      onClick={() => run(acknowledge, alert.id, 'Alert acknowledged')}
                    >
                      Acknowledge
                    </s-button>
                  )}
                  {alert.dropId !== null ? (
                    <s-link
                      href={`/drops/${alert.dropId}`}
                      accessibilityLabel={`Open ${alert.dropName ?? 'drop'}`}
                    >
                      Open drop
                    </s-link>
                  ) : alert.type === 'SET_BONUS_DRIFT' ? (
                    <s-link href="/settings">Compare in Settings</s-link>
                  ) : alert.heroClass ? (
                    <s-link href="/sets">View class sets</s-link>
                  ) : null}
                </s-stack>
              </div>
            </li>
          );
        })}
      </ul>
      {sorted.length > COLLAPSED ? (
        <s-stack direction="inline" padding="small-200 none none">
          <s-button variant="tertiary" onClick={() => setExpanded((v) => !v)}>
            {expanded ? 'Show fewer' : `Show all ${sorted.length} alerts`}
          </s-button>
        </s-stack>
      ) : null}
    </s-stack>
  );
}
