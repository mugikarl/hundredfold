import { FACTOR_LABELS, type DropItemView, type ScoreSnapshot } from '@drop-planner/shared';
import { describeFactor, formatPoints, missedPoints } from '../lib/scoreExplain';

/**
 * "Why this score?" as points earned (decision 2, .impeccable/surfaces/drop-planner.md).
 * Each factor's track is as wide as its weight (30 of 100 points is 30% of the track
 * area), filled to the points it earned, so both "how much this factor matters" and
 * "how much it delivered" read at once. The side column names the missing points.
 */
export function ScoreBreakdown({ item, score }: { item: DropItemView; score: ScoreSnapshot }) {
  const maxWeight = Math.max(...score.factors.map((f) => f.weight), 1);
  const missed = missedPoints(score.factors);

  return (
    <div className="dp-points">
      <ol className="dp-points__factors" aria-label="Score by factor">
        {score.factors.map((factor) => {
          const label = FACTOR_LABELS[factor.key];
          return (
            <li key={factor.key} className="dp-points__row">
              <div className="dp-points__label">
                <s-text type="strong">{label}</s-text>
                <s-text color="subdued">{describeFactor(factor, item)}</s-text>
              </div>
              <div
                className="dp-points__track"
                // Track width is relative to the heaviest factor, so the widest weight fills the column.
                style={{ inlineSize: `${(factor.weight / maxWeight) * 100}%` }}
                aria-hidden="true"
              >
                <div
                  className="dp-points__fill"
                  style={{
                    inlineSize: `${factor.weight > 0 ? (factor.contribution / factor.weight) * 100 : 0}%`,
                  }}
                />
              </div>
              <s-text>
                <span className="dp-points__value">
                  {`${formatPoints(factor.contribution)} of ${formatPoints(factor.weight)}`}
                </span>
              </s-text>
            </li>
          );
        })}
      </ol>
      <div className="dp-points__summary">
        <s-text color="subdued">Score</s-text>
        <p className="dp-points__score">
          {score.score}
          <span> of 100</span>
        </p>
        {missed.length > 0 ? (
          <s-paragraph color="subdued">
            {`Most points left on the table: ${missed.map((m) => `${m.label} (${formatPoints(m.points)})`).join(' and ')}.`}
          </s-paragraph>
        ) : (
          <s-paragraph color="subdued">Every factor is close to full marks.</s-paragraph>
        )}
        <s-text color="subdued">
          Bars are as wide as each factor’s weight. Weights are set in Settings.
        </s-text>
      </div>
    </div>
  );
}
