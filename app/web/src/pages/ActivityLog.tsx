import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import {
  ACTOR_TYPES,
  ENTITY_TYPES,
  type ActivityEntry,
  type ActorType,
  type EntityType,
} from '@drop-planner/shared';
import { PageError, PageLoading } from '../components/PageStates';
import {
  activityFiltersFromSearch,
  apiParamsFromActivityFilters,
  hasActiveActivityFilters,
  searchFromActivityFilters,
  type ActivityFilters,
} from '../lib/activityFilters';
import { describeDiff, hasDiff, type DiffRow } from '../lib/activityDiff';
import { ACTION_TITLES, ACTOR_LABELS, describeActivity } from '../lib/activityText';
import { valueOf } from '../lib/fieldValue';
import { formatDateTime } from '../lib/format';
import { useActivity } from '../lib/queries';

/**
 * Activity: everything that changed, who changed it (staff, Drop Planner's own job, or a
 * Shopify webhook) and exactly what changed. Entries are grouped by day, newest first,
 * and load 50 at a time. Filters live in the URL so the drop page can link to its own
 * history.
 */
const ENTITY_LABELS: Record<EntityType, string> = {
  drop: 'Drops',
  drop_item: 'Drop items',
  alert: 'Alerts',
  settings: 'Settings',
  product: 'Products',
  variant: 'Stock',
  order: 'Orders',
  shop: 'App and store',
  job: 'Background jobs',
};

const oneOfOrNull = <T extends string>(values: readonly T[], value: string): T | null =>
  (values as readonly string[]).includes(value) ? (value as T) : null;

export function ActivityLog() {
  const [search, setSearch] = useSearchParams();
  const filters = activityFiltersFromSearch(search);
  const query = useActivity(apiParamsFromActivityFilters(filters));

  const update = (patch: Partial<ActivityFilters>) =>
    setSearch(searchFromActivityFilters({ ...filters, ...patch }));

  const entries = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const filtered = hasActiveActivityFilters(filters);
  const now = query.dataUpdatedAt;

  return (
    <s-page heading="Activity">
      <s-stack gap="base">
        <s-section accessibilityLabel="Filters">
          <s-stack gap="base">
            <div className="dp-filters dp-filters--grid">
              <div className="dp-filters__field">
                <s-select
                  label="Who"
                  value={filters.actor ?? ''}
                  onChange={(event) => update({ actor: oneOfOrNull(ACTOR_TYPES, valueOf(event)) })}
                >
                  <s-option value="">Anyone</s-option>
                  {ACTOR_TYPES.map((actor: ActorType) => (
                    <s-option key={actor} value={actor}>
                      {ACTOR_LABELS[actor]}
                    </s-option>
                  ))}
                </s-select>
              </div>
              <div className="dp-filters__field">
                <s-select
                  label="About"
                  value={filters.entityType ?? ''}
                  onChange={(event) =>
                    update({
                      entityType: oneOfOrNull(ENTITY_TYPES, valueOf(event)),
                      entityId: null,
                    })
                  }
                >
                  <s-option value="">Everything</s-option>
                  {ENTITY_TYPES.map((type) => (
                    <s-option key={type} value={type}>
                      {ENTITY_LABELS[type]}
                    </s-option>
                  ))}
                </s-select>
              </div>
              <div className="dp-filters__field">
                <s-select
                  label="What happened"
                  value={filters.action ?? ''}
                  onChange={(event) => update({ action: valueOf(event) || null })}
                >
                  <s-option value="">Any change</s-option>
                  {actionOptions(filters.action).map(([action, title]) => (
                    <s-option key={action} value={action}>
                      {title}
                    </s-option>
                  ))}
                </s-select>
              </div>
              <div className="dp-filters__field dp-filters__field--date">
                <s-date-field
                  label="From"
                  value={filters.from ?? ''}
                  onChange={(event) => update({ from: valueOf(event) || null })}
                />
              </div>
              <div className="dp-filters__field dp-filters__field--date">
                <s-date-field
                  label="To"
                  value={filters.to ?? ''}
                  onChange={(event) => update({ to: valueOf(event) || null })}
                />
              </div>
            </div>
            {filters.entityId || filtered ? (
              <s-stack direction="inline" gap="small-200" alignItems="center">
                {filters.entityId ? (
                  <s-badge>{`Only ${entityName(filters.entityType, filters.entityId, entries)}`}</s-badge>
                ) : null}
                {filters.entityType === 'drop' && filters.entityId ? (
                  <s-link href={`/drops/${filters.entityId}`}>Open the drop</s-link>
                ) : null}
                <s-button variant="tertiary" onClick={() => setSearch(new URLSearchParams())}>
                  Clear filters
                </s-button>
              </s-stack>
            ) : null}
          </s-stack>
        </s-section>

        {query.isPending ? (
          <PageLoading label="Loading activity" />
        ) : query.error && entries.length === 0 ? (
          <PageError error={query.error} onRetry={() => void query.refetch()} />
        ) : entries.length === 0 ? (
          <s-section accessibilityLabel="No activity">
            <s-stack gap="small-200" alignItems="center">
              <s-heading>
                {filtered ? 'No activity matches these filters' : 'No activity yet'}
              </s-heading>
              <s-text color="subdued">
                {filtered
                  ? 'Try a wider date range or clear the filters.'
                  : 'Changes to drops, alerts and settings appear here as they happen.'}
              </s-text>
            </s-stack>
          </s-section>
        ) : (
          <>
            {groupByDay(entries, now).map((group) => (
              <s-section key={group.key} accessibilityLabel={group.label}>
                <s-stack gap="small-200">
                  <s-heading>{group.label}</s-heading>
                  <ol className="dp-log">
                    {group.entries.map((entry) => (
                      <LogEntry key={entry.id} entry={entry} showLink={!filters.entityId} />
                    ))}
                  </ol>
                </s-stack>
              </s-section>
            ))}
            <s-stack direction="inline" justifyContent="center" gap="base" alignItems="center">
              <s-text color="subdued">{`Showing ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`}</s-text>
              {query.hasNextPage ? (
                <s-button
                  onClick={() => void query.fetchNextPage()}
                  loading={query.isFetchingNextPage || undefined}
                >
                  Load older activity
                </s-button>
              ) : null}
            </s-stack>
          </>
        )}
      </s-stack>
    </s-page>
  );
}

function LogEntry({ entry, showLink }: { entry: ActivityEntry; showLink: boolean }) {
  const { title, detail } = describeActivity(entry);
  const link = showLink ? entityLink(entry) : null;
  const time = new Date(entry.createdAt);

  return (
    <li className="dp-log__entry">
      <time
        className="dp-log__time"
        dateTime={entry.createdAt}
        title={formatDateTime(entry.createdAt)}
      >
        {timeOfDay.format(time)}
      </time>
      <div className="dp-log__body">
        <div className="dp-log__headline">
          <s-text type="strong">{title}</s-text>
          <s-badge tone={entry.actorType === 'staff' ? 'info' : 'neutral'}>
            {ACTOR_LABELS[entry.actorType]}
          </s-badge>
        </div>
        {detail ? <s-text color="subdued">{detail}</s-text> : null}
        {link ? (
          <div>
            <s-link href={link.href}>{link.label}</s-link>
          </div>
        ) : null}
        {!SUMMARIZED.has(entry.action) && hasDiff(entry.diff) ? (
          <ChangeDetails entry={entry} />
        ) : null}
      </div>
    </li>
  );
}

/** Before → after, in a native disclosure so it works with keyboard and screen readers. */
function ChangeDetails({ entry }: { entry: ActivityEntry }) {
  const { rows, items } = describeDiff(entry.diff);
  const onlyAfter = rows.every((r) => r.before === '—');

  return (
    <details className="dp-log__details">
      <summary>Show changes</summary>
      {rows.length > 0 ? <DiffTable rows={rows} afterOnly={onlyAfter} /> : null}
      {items ? (
        <div className="dp-log__items">
          {items.added.length > 0 ? <s-text>{`Added: ${items.added.join(', ')}`}</s-text> : null}
          {items.removed.length > 0 ? (
            <s-text>{`Removed: ${items.removed.join(', ')}`}</s-text>
          ) : null}
          {items.changed.map((change) => (
            <div key={change.label}>
              <s-text type="strong">{change.label}</s-text>
              <DiffTable rows={change.rows} afterOnly={false} />
            </div>
          ))}
        </div>
      ) : null}
    </details>
  );
}

function DiffTable({ rows, afterOnly }: { rows: DiffRow[]; afterOnly: boolean }) {
  return (
    <table className="dp-diff">
      <thead>
        <tr>
          <th scope="col">Field</th>
          {afterOnly ? null : <th scope="col">Before</th>}
          <th scope="col">{afterOnly ? 'Value' : 'After'}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.field}>
            <th scope="row">{row.field}</th>
            {afterOnly ? null : <td className="dp-diff__before">{row.before}</td>}
            <td>{row.after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const timeOfDay = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dayLabel = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function groupByDay(entries: ActivityEntry[], now: number) {
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const groups: { key: string; label: string; entries: ActivityEntry[] }[] = [];
  for (const entry of entries) {
    const date = new Date(entry.createdAt);
    const key = dayKey(date);
    let group = groups.at(-1);
    if (!group || group.key !== key) {
      const label =
        key === dayKey(today)
          ? 'Today'
          : key === dayKey(yesterday)
            ? 'Yesterday'
            : dayLabel.format(date);
      group = { key, label, entries: [] };
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups;
}

function actionOptions(current: string | null): [string, string][] {
  const options = Object.entries(ACTION_TITLES).sort((a, b) => a[1].localeCompare(b[1]));
  // A linked action the list doesn't know still shows as selected.
  if (current && !ACTION_TITLES[current]) options.unshift([current, current]);
  return options;
}

/** The drop's name when any loaded entry carries it, else its number. */
function entityName(type: EntityType | null, id: string, entries: ActivityEntry[]): string {
  if (type === 'drop') {
    for (const entry of entries) {
      const name = entry.diff?.after?.name ?? entry.diff?.before?.name;
      if (typeof name === 'string') return name;
    }
    return `drop #${id}`;
  }
  return `${type ? ENTITY_LABELS[type].toLowerCase() : 'item'} #${id}`;
}

/** Entries whose one-line summary already says everything the diff holds. */
const SUMMARIZED = new Set([
  'drop.status_changed',
  'alert.opened',
  'alert.reopened',
  'alert.acknowledged',
  'alert.resolved',
]);

function entityLink(entry: ActivityEntry): { href: string; label: string } | null {
  if (entry.entityType === 'drop' && entry.entityId) {
    const name = entry.diff?.after?.name ?? entry.diff?.before?.name;
    return {
      href: `/drops/${entry.entityId}`,
      label: typeof name === 'string' ? `Open ${name}` : 'Open the drop',
    };
  }
  if (entry.entityType === 'settings') return { href: '/settings', label: 'Open settings' };
  return null;
}
