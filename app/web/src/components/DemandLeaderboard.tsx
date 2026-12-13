import type { LeaderboardRow, Trend } from '@drop-planner/shared';
import { variantName } from '../lib/format';
import { TierBadge } from './TierBadge';

const TREND: Record<Trend, { icon: 'arrow-up' | 'arrow-down' | 'minus'; label: string }> = {
  up: { icon: 'arrow-up', label: 'Rising' },
  down: { icon: 'arrow-down', label: 'Falling' },
  flat: { icon: 'minus', label: 'Steady' },
};

/** Highest demand scores across live and scheduled drops, with the 24-hour direction. */
export function DemandLeaderboard({ rows }: { rows: LeaderboardRow[] }) {
  if (rows.length === 0) {
    return (
      <s-paragraph color="subdued">
        Scores appear once a drop is scheduled or live and has items.
      </s-paragraph>
    );
  }
  return (
    <s-table>
      <s-table-header-row>
        <s-table-header listSlot="primary">Item</s-table-header>
        <s-table-header listSlot="secondary">Drop</s-table-header>
        <s-table-header listSlot="inline">Demand</s-table-header>
        <s-table-header listSlot="labeled">Last 24 h</s-table-header>
      </s-table-header-row>
      <s-table-body>
        {rows.map((row) => {
          const trend = row.trend ? TREND[row.trend] : null;
          return (
            <s-table-row key={row.dropItemId}>
              <s-table-cell>
                <s-link href={`/drops/${row.dropId}`}>{variantName(row.variant)}</s-link>
              </s-table-cell>
              <s-table-cell>{row.dropName}</s-table-cell>
              <s-table-cell>
                <TierBadge tier={row.tier} score={row.score} />
              </s-table-cell>
              <s-table-cell>
                {trend ? (
                  <s-stack direction="inline" gap="small-400" alignItems="center">
                    <s-icon type={trend.icon} />
                    <s-text>{trend.label}</s-text>
                  </s-stack>
                ) : (
                  <s-text color="subdued">New</s-text>
                )}
              </s-table-cell>
            </s-table-row>
          );
        })}
      </s-table-body>
    </s-table>
  );
}
