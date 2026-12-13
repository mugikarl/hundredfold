import { QueryBoundary } from '../components/PageStates';
import { ClassSetCard } from '../components/ClassSetCard';
import { formatRelative } from '../lib/format';
import { useDashboard } from '../lib/queries';

/**
 * Class sets (decision 3: class cards). Set health already arrives with the dashboard,
 * so this page reads the same cached query instead of adding an endpoint: going from
 * the dashboard's compact grid to here is instant and both always agree.
 */
export function ClassSets() {
  const query = useDashboard();
  return (
    <s-page heading="Class sets">
      <QueryBoundary query={query} loadingLabel="Loading class sets">
        {(data) => {
          const setSize = data.setHealth[0]?.setSize ?? 4;
          const computedAt = data.setHealth[0]?.computedAt ?? null;
          return (
            <s-stack gap="base">
              <s-text color="subdued">
                {`The set bonus needs ${setSize} pieces of one class, and shoppers build sets in the Armory one piece per slot. ${
                  computedAt
                    ? `Checked ${formatRelative(computedAt, query.dataUpdatedAt)}.`
                    : 'Checked live; the next recalculation stores it.'
                }`}
              </s-text>
              {data.setHealth.length === 0 ? (
                <s-section>
                  <s-paragraph>
                    No class products yet. Products need class: and slot: tags; resync the catalog
                    in Settings after tagging them.
                  </s-paragraph>
                </s-section>
              ) : (
                <div className="dp-set-cards-wrap">
                  <div className="dp-set-cards">
                    {data.setHealth.map((set) => (
                      <ClassSetCard key={set.heroClass} set={set} />
                    ))}
                  </div>
                </div>
              )}
            </s-stack>
          );
        }}
      </QueryBoundary>
    </s-page>
  );
}
