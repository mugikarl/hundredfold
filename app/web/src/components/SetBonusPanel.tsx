import { CLASS_LABELS, type SetBonusCheck } from '@drop-planner/shared';
import { formatRelative } from '../lib/format';
import { useSetBonusCheck } from '../lib/queries';

/**
 * The set bonus lives in three places: the theme (what the Armory and cart promise),
 * four automatic discounts (what checkout charges) and Drop Planner's set size (what set
 * health measures). This shows all three side by side and what disagrees.
 */
export function SetBonusPanel({
  formSetSize,
  onUseThemeSize,
}: {
  formSetSize: string;
  onUseThemeSize: (pieces: number) => void;
}) {
  const query = useSetBonusCheck();
  const check = query.data;

  return (
    <div className="dp-bonus" aria-busy={query.isFetching || undefined}>
      <div className="dp-bonus__head">
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-text type="strong">Theme, discounts and Drop Planner</s-text>
          {check ? <StateBadge check={check} /> : null}
        </s-stack>
        <s-button
          variant="tertiary"
          onClick={() => void query.refetch()}
          loading={query.isFetching || undefined}
        >
          Check again
        </s-button>
      </div>

      {query.isPending ? (
        <s-text color="subdued">Comparing with your theme and discounts…</s-text>
      ) : query.error || !check ? (
        <s-text color="subdued">Couldn’t run the comparison. Try again in a moment.</s-text>
      ) : check.state === 'unavailable' ? (
        <s-text color="subdued">{check.reason}</s-text>
      ) : (
        <>
          <dl className="dp-bonus__grid">
            <div>
              <dt>{`Theme · ${check.theme?.name ?? ''}`}</dt>
              <dd>
                {check.theme ? `${check.theme.pieces} pieces · ${check.theme.percent}% off` : '—'}
                {check.theme?.fromDefaults ? (
                  <span className="dp-bonus__sub">Theme default, never changed</span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>Automatic discounts</dt>
              <dd>
                {check.discounts.length === 0 ? (
                  'None found'
                ) : (
                  <ul className="dp-bonus__discounts">
                    {check.discounts.map((d) => (
                      <li key={d.title}>
                        <span>{d.heroClass ? CLASS_LABELS[d.heroClass] : d.title}</span>
                        <span className="dp-bonus__sub">{`${d.minQuantity} pieces · ${d.percent}% off`}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
            <div>
              <dt>Drop Planner</dt>
              <dd>
                {`Sets of ${check.appSetSize}`}
                {check.theme && check.theme.pieces !== check.appSetSize ? (
                  <span className="dp-bonus__sub">
                    {String(check.theme.pieces) === formSetSize ? (
                      'Changed below; save to apply'
                    ) : (
                      <s-button
                        variant="tertiary"
                        onClick={() => onUseThemeSize(check.theme?.pieces ?? check.appSetSize)}
                      >
                        {`Use the theme’s ${check.theme.pieces}`}
                      </s-button>
                    )}
                  </span>
                ) : null}
              </dd>
            </div>
          </dl>
          {check.issues.length > 0 ? (
            <ul className="dp-bonus__issues">
              {check.issues.map((issue) => (
                <li key={issue.message} data-severity={issue.severity}>
                  <s-text>{issue.message}</s-text>
                </li>
              ))}
            </ul>
          ) : null}
          <s-text color="subdued">
            {`Checked ${formatRelative(check.checkedAt)}. Discounts count as set bonuses when they take a percentage off from a minimum number of items and name a class or “set”.`}
          </s-text>
        </>
      )}
    </div>
  );
}

function StateBadge({ check }: { check: SetBonusCheck }) {
  if (check.state === 'in_sync') return <s-badge tone="success">In step</s-badge>;
  if (check.state === 'drift') {
    const critical = check.issues.some((i) => i.severity === 'critical');
    return <s-badge tone={critical ? 'critical' : 'warning'}>Out of step</s-badge>;
  }
  return <s-badge>Not checked</s-badge>;
}
