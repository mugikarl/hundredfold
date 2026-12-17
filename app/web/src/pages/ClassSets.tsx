import { QueryBoundary } from '../components/PageStates';
import { ClassSetCard } from '../components/ClassSetCard';
import { PageActions } from '../components/PageActions';
import { RecalculatedLine } from '../components/RecalculatedLine';
import { useSetHealth } from '../lib/queries';
import { useRecalculate } from '../lib/useRecalculate';

/**
 * Class sets (decision 3: class cards). Reads the same cached query as the dashboard's
 * compact grid: going from there to here is instant and both always agree.
 */
export function ClassSets() {
  const query = useSetHealth();
  const { recalculate, isPending } = useRecalculate();
  return (
    <s-page heading="Class sets">
      <PageActions>
        <s-button
          slot="primary-action"
          variant="primary"
          onClick={recalculate}
          loading={isPending || undefined}
        >
          Recalculate now
        </s-button>
      </PageActions>
      <QueryBoundary query={query} loadingLabel="Loading class sets">
        {(sets) => {
          const setSize = sets[0]?.setSize ?? 4;
          const computedAt = sets[0]?.computedAt ?? null;
          return (
            <s-stack gap="base">
              <RecalculatedLine at={computedAt} now={query.dataUpdatedAt} />
              <s-text color="subdued">
                {`The set bonus needs ${setSize} pieces of one class, and shoppers build sets in the Set Builder one piece per slot.`}
              </s-text>
              {sets.length === 0 ? (
                <s-section>
                  <s-paragraph>
                    No class products yet. Products need class: and slot: tags; resync the catalog
                    in Settings after tagging them.
                  </s-paragraph>
                </s-section>
              ) : (
                <div className="dp-set-cards-wrap">
                  <div className="dp-set-cards">
                    {sets.map((set) => (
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
