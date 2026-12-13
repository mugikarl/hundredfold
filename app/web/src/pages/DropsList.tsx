import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  DROP_STATUSES,
  DROP_STATUS_LABELS,
  FLOORS,
  FLOOR_LABELS,
  type DropSummary,
} from '@drop-planner/shared';
import { PageError } from '../components/PageStates';
import { StatusBadge } from '../components/StatusBadge';
import { TierBadge } from '../components/TierBadge';
import {
  apiParamsFromFilters,
  filtersFromSearch,
  hasActiveFilters,
  searchFromFilters,
  type DropFilters,
} from '../lib/dropFilters';
import { formatNumber, formatRange } from '../lib/format';
import { useDrops } from '../lib/queries';
import { usePolarisEvent } from '../lib/usePolarisEvent';
import { PageActions } from '../components/PageActions';

/** Polaris fields expose their value on the element, like native inputs. */
const valueOf = (event: { currentTarget: EventTarget | null }) =>
  (event.currentTarget as unknown as { value?: string } | null)?.value ?? '';

const SEARCH_DEBOUNCE_MS = 300;

const oneOfOrNull = <T extends string>(values: readonly T[], value: string): T | null =>
  (values as readonly string[]).includes(value) ? (value as T) : null;

/**
 * Drops: every drop, filterable by text, status, floor and date window. Filters live
 * in the URL (lib/dropFilters.ts). Pages keep the previous rows on screen while the
 * next page loads, so the table never collapses to a spinner mid-browse.
 */
export function DropsList() {
  const [search, setSearch] = useSearchParams();
  const filters = filtersFromSearch(search);
  const query = useDrops(apiParamsFromFilters(filters));

  const update = (patch: Partial<DropFilters>, options: { replace?: boolean } = {}) =>
    setSearch(searchFromFilters({ ...filters, page: 1, ...patch }), options);

  // The search box types into local state; the URL (and the request) follow after a
  // pause, replacing history so Back does not step through every keystroke.
  const [text, setText] = useState(filters.q);
  useEffect(() => {
    const q = text.trim();
    if (q === filters.q) return;
    const timer = setTimeout(
      () =>
        setSearch((current) => searchFromFilters({ ...filtersFromSearch(current), q, page: 1 }), {
          replace: true,
        }),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [text, filters.q, setSearch]);

  const table = useRef<HTMLElementTagNameMap['s-table']>(null);
  const data = query.data;
  const hasNext = data ? data.page * data.pageSize < data.total : false;
  usePolarisEvent(table, 'nextpage', () => {
    if (hasNext) update({ page: filters.page + 1 });
  });
  usePolarisEvent(table, 'previouspage', () => {
    if (filters.page > 1) update({ page: filters.page - 1 });
  });

  const filtered = hasActiveFilters(filters);
  const clear = () => {
    setText('');
    setSearch(new URLSearchParams());
  };

  return (
    <s-page heading="Drops">
      <PageActions>
        <s-button slot="primary-action" variant="primary" href="/drops/new">
          Create drop
        </s-button>
      </PageActions>

      {query.error && !data ? (
        <PageError error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <s-section padding="none" accessibilityLabel="Drops">
          <s-table
            ref={table}
            paginate
            hasNextPage={hasNext}
            hasPreviousPage={filters.page > 1}
            loading={query.isFetching}
          >
            <div slot="filters" className="dp-filters">
              <div className="dp-filters__search">
                <s-search-field
                  label="Search drops"
                  labelAccessibilityVisibility="exclusive"
                  placeholder="Search by drop or event name"
                  value={text}
                  name="q"
                  onInput={(event) => setText(valueOf(event))}
                />
              </div>
              <div className="dp-filters__field">
                <s-select
                  label="Status"
                  labelAccessibilityVisibility="exclusive"
                  value={filters.status ?? ''}
                  name="status"
                  onChange={(event) =>
                    update({ status: oneOfOrNull(DROP_STATUSES, valueOf(event)) })
                  }
                >
                  <s-option value="">All statuses</s-option>
                  {DROP_STATUSES.map((status) => (
                    <s-option key={status} value={status}>
                      {DROP_STATUS_LABELS[status]}
                    </s-option>
                  ))}
                </s-select>
              </div>
              <div className="dp-filters__field">
                <s-select
                  label="Floor"
                  labelAccessibilityVisibility="exclusive"
                  value={filters.floor ?? ''}
                  name="floor"
                  onChange={(event) => update({ floor: oneOfOrNull(FLOORS, valueOf(event)) })}
                >
                  <s-option value="">All floors</s-option>
                  {FLOORS.map((floor) => (
                    <s-option key={floor} value={floor}>
                      {FLOOR_LABELS[floor]}
                    </s-option>
                  ))}
                </s-select>
              </div>
              <div className="dp-filters__field dp-filters__field--date">
                <s-date-field
                  label="Running from"
                  labelAccessibilityVisibility="exclusive"
                  placeholder="Running from"
                  value={filters.from ?? ''}
                  name="from"
                  onChange={(event) => update({ from: valueOf(event) || null })}
                />
              </div>
              <div className="dp-filters__field dp-filters__field--date">
                <s-date-field
                  label="Running until"
                  labelAccessibilityVisibility="exclusive"
                  placeholder="Running until"
                  value={filters.to ?? ''}
                  name="to"
                  onChange={(event) => update({ to: valueOf(event) || null })}
                />
              </div>
              {filtered ? (
                <s-button variant="tertiary" onClick={clear}>
                  Clear filters
                </s-button>
              ) : null}
            </div>

            <s-table-header-row>
              <s-table-header listSlot="primary">Drop</s-table-header>
              <s-table-header listSlot="inline">Status</s-table-header>
              <s-table-header listSlot="labeled">Runs</s-table-header>
              <s-table-header listSlot="labeled">Floor</s-table-header>
              <s-table-header listSlot="labeled" format="numeric">
                Items
              </s-table-header>
              <s-table-header listSlot="labeled" format="numeric">
                Sold
              </s-table-header>
              <s-table-header listSlot="labeled">Top demand</s-table-header>
              <s-table-header listSlot="labeled" format="numeric">
                Alerts
              </s-table-header>
            </s-table-header-row>
            <s-table-body>
              {(data?.items ?? []).map((drop) => (
                <DropRow key={drop.id} drop={drop} />
              ))}
            </s-table-body>
          </s-table>

          {data && data.items.length === 0 ? (
            <s-stack padding="large-200" gap="small-200" alignItems="center">
              {filters.page > 1 ? (
                <>
                  <s-text type="strong">This page is past the end of the list</s-text>
                  <s-button onClick={() => update({})}>Go to the first page</s-button>
                </>
              ) : filtered ? (
                <>
                  <s-text type="strong">No drops match these filters</s-text>
                  <s-button onClick={clear}>Clear filters</s-button>
                </>
              ) : (
                <>
                  <s-text type="strong">No drops yet</s-text>
                  <s-text color="subdued">
                    Plan a drop to track its stock, demand and class sets.
                  </s-text>
                  <s-button variant="primary" href="/drops/new">
                    Create drop
                  </s-button>
                </>
              )}
            </s-stack>
          ) : null}
        </s-section>
      )}

      {data && data.total > 0 ? (
        <s-stack alignItems="center" padding="base none">
          <s-text color="subdued">
            {`Showing ${(data.page - 1) * data.pageSize + 1}–${(data.page - 1) * data.pageSize + data.items.length} of ${formatNumber(data.total)}`}
          </s-text>
        </s-stack>
      ) : null}
    </s-page>
  );
}

function DropRow({ drop }: { drop: DropSummary }) {
  return (
    <s-table-row>
      <s-table-cell>
        <s-stack gap="none">
          <s-link href={`/drops/${drop.id}`}>{drop.name}</s-link>
          <s-text color="subdued">{drop.eventName}</s-text>
        </s-stack>
      </s-table-cell>
      <s-table-cell>
        <StatusBadge status={drop.status} />
      </s-table-cell>
      <s-table-cell>{formatRange(drop.launchAt, drop.endAt)}</s-table-cell>
      <s-table-cell>{drop.floor ? FLOOR_LABELS[drop.floor] : 'Guild-wide'}</s-table-cell>
      <s-table-cell>{formatNumber(drop.itemCount)}</s-table-cell>
      <s-table-cell>{formatNumber(drop.unitsSold)}</s-table-cell>
      <s-table-cell>
        {drop.topTier ? <TierBadge tier={drop.topTier} /> : <s-text color="subdued">—</s-text>}
      </s-table-cell>
      <s-table-cell>
        {drop.openAlerts > 0 ? (
          <s-text tone="critical" type="strong">
            {formatNumber(drop.openAlerts)}
          </s-text>
        ) : (
          <s-text color="subdued">0</s-text>
        )}
      </s-table-cell>
    </s-table-row>
  );
}
