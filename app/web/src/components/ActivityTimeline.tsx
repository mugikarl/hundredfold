import type { ActivityEntry } from '@drop-planner/shared';
import { ACTOR_LABELS, describeActivity } from '../lib/activityText';
import { formatDateTime, formatRelative } from '../lib/format';

/** A short, newest-first history: what happened, who did it, when. */
export function ActivityTimeline({
  entries,
  now,
  empty = 'Nothing has happened yet.',
}: {
  entries: ActivityEntry[];
  now: number;
  empty?: string;
}) {
  if (entries.length === 0) return <s-text color="subdued">{empty}</s-text>;

  return (
    <ol className="dp-timeline">
      {entries.map((entry) => {
        // The drop page's own history: naming the drop on every line would only repeat it.
        const { title, detail } = describeActivity({ ...entry, subject: null });
        return (
          <li key={entry.id} className="dp-timeline__item">
            <span className="dp-timeline__dot" aria-hidden="true" />
            <div className="dp-timeline__body">
              <s-text type="strong">{title}</s-text>
              {detail ? <s-text color="subdued">{detail}</s-text> : null}
              <s-text color="subdued">
                {`${ACTOR_LABELS[entry.actorType]} · `}
                <time dateTime={entry.createdAt} title={formatDateTime(entry.createdAt)}>
                  {formatRelative(entry.createdAt, now)}
                </time>
              </s-text>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
