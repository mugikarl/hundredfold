import type { DropStatus, DropSummary } from '@drop-planner/shared';
import { AlertList } from '../components/AlertList';
import { DemandLeaderboard } from '../components/DemandLeaderboard';
import { DropCalendar } from '../components/DropCalendar';
import { PageActions } from '../components/PageActions';
import { SectionBody, Skeleton } from '../components/PageStates';
import { RecalculatedLine } from '../components/RecalculatedLine';
import { Section } from '../components/Section';
import { SetHealthGrid } from '../components/SetHealthGrid';
import { formatNumber } from '../lib/format';
import { useActiveAlerts, useDemand, useOverview, useSetHealth } from '../lib/queries';
import { useRecalculate } from '../lib/useRecalculate';

/**
 * Dashboard, "calendar first" (decision 1, .impeccable/surfaces/drop-planner.md):
 * when drops run and which carry alerts leads; what to act on and set health sit
 * side by side below; demand rankings follow for planning sessions. Each section loads
 * on its own.
 */
export function Dashboard() {
  const overview = useOverview();
  const alerts = useActiveAlerts();
  const sets = useSetHealth();
  const demand = useDemand();
  const { recalculate, isPending } = useRecalculate();

  // "Now" is the moment the calendar's data was fetched: its Today line and relative
  // times agree with the numbers, and rendering stays pure. The minute refetch moves it.
  const now = overview.dataUpdatedAt;
  const critical = alerts.data?.filter((a) => a.severity === 'critical').length ?? 0;

  return (
    <s-page heading="Dashboard">
      <PageActions>
        <s-button slot="primary-action" variant="primary" href="/drops/new">
          Create drop
        </s-button>
        <s-button slot="secondary-actions" onClick={recalculate} loading={isPending || undefined}>
          Recalculate now
        </s-button>
      </PageActions>
      <s-stack gap="base">
        {overview.data ? (
          <RecalculatedLine at={overview.data.lastRecalculatedAt} now={now} />
        ) : overview.isPending ? (
          <Skeleton label="Loading last recalculation" lines={1} />
        ) : null}

        <Section
          heading="Drop calendar"
          meta={overview.data ? <StatusSummary drops={overview.data.upcomingDrops} /> : null}
        >
          <SectionBody query={overview} label="Loading drop calendar">
            {(data) => <DropCalendar drops={data.upcomingDrops} now={new Date(now)} />}
          </SectionBody>
        </Section>

        <div className="dp-split">
          <Section
            heading="Needs attention"
            meta={
              critical > 0 ? (
                <s-badge tone="critical">{`${critical} critical`}</s-badge>
              ) : alerts.data?.length ? (
                <s-text color="subdued">{`${alerts.data.length} open`}</s-text>
              ) : null
            }
          >
            <SectionBody query={alerts} label="Loading alerts">
              {(data) => <AlertList alerts={data} />}
            </SectionBody>
          </Section>

          <Section heading="Class sets" meta={<s-link href="/sets">View all slots</s-link>}>
            <SectionBody query={sets} label="Loading class sets" lines={5}>
              {(data) => <SetHealthGrid sets={data} />}
            </SectionBody>
          </Section>
        </div>

        <Section
          heading="Top demand"
          meta={
            demand.data ? (
              <s-text color="subdued">
                {`${formatNumber(demand.data.unitsSold7d)} units sold in the last 7 days`}
              </s-text>
            ) : null
          }
        >
          <SectionBody query={demand} label="Loading top demand" lines={6}>
            {(data) => <DemandLeaderboard rows={data.leaderboard} />}
          </SectionBody>
        </Section>
      </s-stack>
    </s-page>
  );
}

const ORDER: DropStatus[] = ['live', 'scheduled', 'draft'];

/** "2 live · 1 scheduled · 1 draft" */
function StatusSummary({ drops }: { drops: DropSummary[] }) {
  const parts = ORDER.flatMap((status) => {
    const n = drops.filter((d) => d.status === status).length;
    return n > 0 ? [`${n} ${status}`] : [];
  });
  return parts.length > 0 ? <s-text color="subdued">{parts.join(' · ')}</s-text> : null;
}
