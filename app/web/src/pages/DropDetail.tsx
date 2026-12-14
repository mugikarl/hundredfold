import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router';
import {
  DROP_STATUS_LABELS,
  FLOOR_LABELS,
  TRANSITION_VERBS,
  isTerminal,
  type DropDetail as DropDetailData,
  type DropStatus,
} from '@drop-planner/shared';
import { ActivityTimeline } from '../components/ActivityTimeline';
import { DropItemsTable } from '../components/DropItemsTable';
import { PageActions } from '../components/PageActions';
import { QueryBoundary } from '../components/PageStates';
import { Section } from '../components/Section';
import { StatusBadge } from '../components/StatusBadge';
import { ApiError } from '../lib/api';
import { formatDateTime, formatNumber, formatRelative } from '../lib/format';
import { notify } from '../lib/notify';
import { useDrop, useTransitionDrop } from '../lib/queries';
import { usePolarisEvent } from '../lib/usePolarisEvent';

/** /drops/:id: what's in the drop, why each item scores what it does, and its history. */
export function DropDetail() {
  const id = Number(useParams().id);
  const query = useDrop(id);
  return (
    <QueryBoundary
      query={query}
      loadingLabel="Loading drop"
      page="Drop"
      back={{ href: '/drops', label: 'Back to drops' }}
    >
      {(drop) => <DropDetailPage drop={drop} updatedAt={query.dataUpdatedAt} />}
    </QueryBoundary>
  );
}

function DropDetailPage({ drop, updatedAt }: { drop: DropDetailData; updatedAt: number }) {
  const now = useMemo(() => new Date(updatedAt), [updatedAt]);
  // Only the transitions the server allows from this status are offered (it re-checks).
  const transitions = drop.allowedTransitions;
  const [pending, setPending] = useState<DropStatus | null>(null);

  return (
    <s-page heading={drop.name}>
      <PageActions>
        <s-link slot="breadcrumb-actions" href="/drops">
          Drops
        </s-link>
        {!isTerminal(drop.status) ? (
          <s-button slot="primary-action" variant="primary" href={`/drops/${drop.id}/edit`}>
            Edit
          </s-button>
        ) : null}
        {transitions.map((to) => (
          <s-button key={to} slot="secondary-actions" onClick={() => setPending(to)}>
            {TRANSITION_VERBS[to]}
          </s-button>
        ))}
      </PageActions>

      <s-stack gap="base">
        <Overview drop={drop} now={now} />

        <Section
          heading="Items by demand"
          meta={
            <s-text color="subdued">{`${drop.items.length} item${drop.items.length === 1 ? '' : 's'}`}</s-text>
          }
        >
          <DropItemsTable drop={drop} />
        </Section>

        <Section
          heading="Activity"
          meta={
            <s-link href={`/activity?entityType=drop&entityId=${drop.id}`}>
              View in activity log
            </s-link>
          }
        >
          <ActivityTimeline entries={drop.activity} now={updatedAt} />
        </Section>
      </s-stack>

      <TransitionModal drop={drop} to={pending} onClosed={() => setPending(null)} />
    </s-page>
  );
}

function Overview({ drop, now }: { drop: DropDetailData; now: Date }) {
  const t = now.getTime();
  const timing =
    drop.status === 'live'
      ? `Ends ${formatRelative(drop.endAt, t)}`
      : drop.status === 'scheduled' || drop.status === 'draft'
        ? `Launches ${formatRelative(drop.launchAt, t)}`
        : null;

  return (
    <s-section accessibilityLabel="Overview">
      <dl className="dp-overview">
        <div>
          <dt>Status</dt>
          <dd>
            <StatusBadge status={drop.status} />
          </dd>
        </div>
        <div className="dp-overview__wide">
          <dt>Window</dt>
          <dd>
            {`${formatDateTime(drop.launchAt)} – ${formatDateTime(drop.endAt)}`}
            {timing ? <span className="dp-overview__sub">{timing}</span> : null}
          </dd>
        </div>
        <div>
          <dt>Event</dt>
          <dd>{drop.eventName}</dd>
        </div>
        <div>
          <dt>Floor</dt>
          <dd>{drop.floor ? FLOOR_LABELS[drop.floor] : 'Guild-wide'}</dd>
        </div>
        <div>
          <dt>Units sold</dt>
          <dd className="dp-num">{formatNumber(drop.unitsSold)}</dd>
        </div>
        <div>
          <dt>Open alerts</dt>
          <dd>
            {drop.openAlerts > 0 ? (
              <s-link href="/">{`${drop.openAlerts} on the dashboard`}</s-link>
            ) : (
              'None'
            )}
          </dd>
        </div>
      </dl>
      {drop.notes ? (
        <div className="dp-overview__notes">
          <s-text color="subdued">Notes</s-text>
          <s-paragraph>{drop.notes}</s-paragraph>
        </div>
      ) : null}
    </s-section>
  );
}

/**
 * Every status change is confirmed with its consequence spelled out: ending and
 * cancelling can't be undone, and going live early changes what shoppers see.
 */
function TransitionModal({
  drop,
  to,
  onClosed,
}: {
  drop: DropDetailData;
  to: DropStatus | null;
  onClosed: () => void;
}) {
  const modal = useRef<HTMLElementTagNameMap['s-modal']>(null);
  const transition = useTransitionDrop(drop.id);

  // The modal always exists, so its slotted buttons are assigned before it is first
  // shown (see PageActions). It opens after the content for the new status renders.
  useEffect(() => {
    if (to) modal.current?.showOverlay();
  }, [to]);
  usePolarisEvent(modal, 'afterhide', onClosed);

  const confirm = () => {
    if (!to) return;
    transition.mutate(to, {
      onSuccess: () => {
        notify(`${drop.name} is now ${DROP_STATUS_LABELS[to].toLowerCase()}`);
        modal.current?.hideOverlay();
      },
      onError: (error) => {
        notify(error instanceof ApiError ? error.message : 'Couldn’t change the status', {
          isError: true,
        });
        modal.current?.hideOverlay();
      },
    });
  };

  const copy = to ? consequence(drop, to) : null;
  const destructive = to === 'ended' || to === 'cancelled';

  return (
    <s-modal ref={modal} id="drop-transition-modal" heading={copy?.heading ?? 'Change status'}>
      <s-paragraph>{copy?.body ?? ''}</s-paragraph>
      <s-button
        slot="primary-action"
        variant="primary"
        tone={destructive ? 'critical' : 'auto'}
        loading={transition.isPending || undefined}
        onClick={confirm}
      >
        {to ? TRANSITION_VERBS[to] : 'Confirm'}
      </s-button>
      <s-button slot="secondary-actions" commandFor="drop-transition-modal" command="--hide">
        Keep as {DROP_STATUS_LABELS[drop.status].toLowerCase()}
      </s-button>
    </s-modal>
  );
}

function consequence(drop: DropDetailData, to: DropStatus): { heading: string; body: string } {
  switch (to) {
    case 'scheduled':
      return {
        heading: `Schedule ${drop.name}?`,
        body: `It goes live on its own at ${formatDateTime(drop.launchAt)}, and its items are scored from the next recalculation.`,
      };
    case 'live':
      return {
        heading: `Go live with ${drop.name} now?`,
        body: `Its launch time is ${formatDateTime(drop.launchAt)}. Going live now marks it live before then.`,
      };
    case 'ended':
      return {
        heading: `End ${drop.name}?`,
        body: 'Ended drops are kept as a record. They can’t be edited or reopened, and their products become free for other drops.',
      };
    case 'cancelled':
      return {
        heading: `Cancel ${drop.name}?`,
        body: 'Cancelled drops are kept as a record. They can’t be edited or reopened, and their products become free for other drops.',
      };
    case 'draft':
      return { heading: `Move ${drop.name} to draft?`, body: 'Draft drops are not scored.' };
  }
}
