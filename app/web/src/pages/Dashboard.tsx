import { useMemo, type ReactNode } from 'react';
import type { Dashboard as DashboardData, DropStatus } from '@drop-planner/shared';
import { AlertList } from '../components/AlertList';
import { DemandLeaderboard } from '../components/DemandLeaderboard';
import { DropCalendar } from '../components/DropCalendar';
import { QueryBoundary } from '../components/PageStates';
import { SetHealthGrid } from '../components/SetHealthGrid';
import { ApiError } from '../lib/api';
import { formatNumber, formatRelative } from '../lib/format';
import { notify } from '../lib/notify';
import { useDashboard, useRecompute } from '../lib/queries';
import { PageActions } from '../components/PageActions';

/**
 * Dashboard, "calendar first" (decision 1, .impeccable/surfaces/drop-planner.md):
 * when drops run and which carry alerts leads; what to act on and set health sit
 * side by side below; demand rankings follow for planning sessions.
 */
export function Dashboard() {
  const query = useDashboard();
  const recompute = useRecompute();

  const recalculate = () =>
    recompute.mutate(undefined, {
      onSuccess: (run) =>
        notify(
          `Recalculated ${plural(run.scoredItems, 'item')} · ${plural(run.alertsOpened, 'alert')} opened, ${run.alertsResolved} resolved`,
        ),
      onError: (error) =>
        notify(error instanceof ApiError ? error.message : 'Couldn’t recalculate', {
          isError: true,
        }),
    });

  return (
    <s-page heading="Dashboard">
      <PageActions>
        <s-button slot="primary-action" variant="primary" href="/drops/new">
          Create drop
        </s-button>
        <s-button
          slot="secondary-actions"
          onClick={recalculate}
          loading={recompute.isPending || undefined}
        >
          Recalculate now
        </s-button>
      </PageActions>
      <QueryBoundary query={query} loadingLabel="Loading dashboard">
        {(data) => <DashboardBody data={data} updatedAt={query.dataUpdatedAt} />}
      </QueryBoundary>
    </s-page>
  );
}

function DashboardBody({ data, updatedAt }: { data: DashboardData; updatedAt: number }) {
  // "Now" is the moment this data was fetched: the calendar's Today line and relative
  // times agree with the numbers, and rendering stays pure. The minute refetch moves it.
  const now = useMemo(() => new Date(updatedAt), [updatedAt]);
  const critical = data.alerts.filter((a) => a.severity === 'critical').length;

  return (
    <s-stack gap="base">
      <s-text color="subdued">
        {data.lastRecalculatedAt
          ? `Recalculated ${formatRelative(data.lastRecalculatedAt, now.getTime())} · updates every 15 minutes`
          : 'Not calculated yet · the first run starts within 15 minutes'}
      </s-text>

      <Section heading="Drop calendar" meta={statusSummary(data)}>
        <DropCalendar drops={data.upcomingDrops} now={now} />
      </Section>

      <div className="dp-split">
        <Section
          heading="Needs attention"
          meta={
            critical > 0 ? (
              <s-badge tone="critical">{`${critical} critical`}</s-badge>
            ) : data.alerts.length > 0 ? (
              <s-text color="subdued">{`${data.alerts.length} open`}</s-text>
            ) : null
          }
        >
          <AlertList alerts={data.alerts} />
        </Section>

        <Section heading="Class sets" meta={<s-link href="/sets">View all slots</s-link>}>
          <SetHealthGrid sets={data.setHealth} />
        </Section>
      </div>

      <Section
        heading="Top demand"
        meta={
          <s-text color="subdued">
            {`${formatNumber(data.kpis.unitsSold7d)} units sold in the last 7 days`}
          </s-text>
        }
      >
        <DemandLeaderboard rows={data.leaderboard} />
      </Section>
    </s-stack>
  );
}

/** A section whose heading row carries a right-aligned summary or link. */
function Section({
  heading,
  meta,
  children,
}: {
  heading: string;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <s-section accessibilityLabel={heading}>
      <s-stack gap="base">
        <s-stack
          direction="inline"
          justifyContent="space-between"
          alignItems="center"
          gap="small-200"
        >
          <s-heading>{heading}</s-heading>
          {meta}
        </s-stack>
        {children}
      </s-stack>
    </s-section>
  );
}

const ORDER: DropStatus[] = ['live', 'scheduled', 'draft'];

/** "2 live · 1 scheduled · 1 draft" */
function statusSummary(data: DashboardData): ReactNode {
  const parts = ORDER.flatMap((status) => {
    const n = data.upcomingDrops.filter((d) => d.status === status).length;
    return n > 0 ? [`${n} ${status}`] : [];
  });
  return parts.length > 0 ? <s-text color="subdued">{parts.join(' · ')}</s-text> : null;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
