import { Fragment, useState } from 'react';
import {
  CLASS_LABELS,
  SLOT_LABELS,
  type DropDetail,
  type DropItemView,
  type Trend,
} from '@drop-planner/shared';
import { formatDateTime, formatNumber, variantName } from '../lib/format';
import { ItemCharts } from './ItemCharts';
import { ScoreBreakdown } from './ScoreBreakdown';
import { TierBadge } from './TierBadge';

/**
 * Drop items ranked by demand. A row opens inline into its points breakdown and charts
 * (one open at a time, the top item first), so "why" sits next to "what" instead of on
 * another page. A native table: the columns compare across rows, and the expand control
 * is a real button with aria-expanded.
 */
export function DropItemsTable({ drop }: { drop: DropDetail }) {
  const items = rankItems(drop.items);
  const [openId, setOpenId] = useState<number | null>(items[0]?.latestScore ? items[0].id : null);

  if (items.length === 0) {
    return (
      <s-text color="subdued">This drop has no items yet. Edit the drop to add products.</s-text>
    );
  }

  return (
    <div className="dp-items-wrap">
      <table className="dp-items">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Demand</th>
            <th scope="col" className="dp-num">
              In stock / cap
            </th>
            <th scope="col">Sells out</th>
            <th scope="col" className="dp-num">
              Restock
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const open = openId === item.id;
            const name = variantName(item.variant);
            const panelId = `item-panel-${item.id}`;
            return (
              <Fragment key={item.id}>
                <tr className="dp-items__row" data-open={open || undefined}>
                  <th scope="row">
                    <button
                      type="button"
                      className="dp-items__toggle"
                      aria-expanded={open}
                      aria-controls={panelId}
                      onClick={() => setOpenId(open ? null : item.id)}
                    >
                      <span className="dp-items__chevron" aria-hidden="true" />
                      <span className="dp-items__name">{name}</span>
                    </button>
                    <div className="dp-items__meta">
                      <s-text color="subdued">{itemMeta(item)}</s-text>
                    </div>
                  </th>
                  <td data-label="Demand">
                    {item.latestScore ? (
                      <span className="dp-items__demand">
                        <TierBadge tier={item.latestScore.tier} score={item.latestScore.score} />
                        <TrendMark trend={item.trend} />
                      </span>
                    ) : (
                      <s-text color="subdued">Not scored</s-text>
                    )}
                  </td>
                  <td className="dp-num" data-label="In stock / cap">
                    <s-text tone={item.variant.available === 0 ? 'critical' : 'auto'}>
                      {`${formatNumber(item.variant.available)} / ${formatNumber(item.stockCap)}`}
                    </s-text>
                  </td>
                  <td data-label="Sells out">
                    <SelloutCell item={item} drop={drop} />
                  </td>
                  <td className="dp-num" data-label="Restock">
                    {item.latestScore && item.latestScore.recommendedRestock > 0 ? (
                      <s-text type="strong">{`+${formatNumber(item.latestScore.recommendedRestock)}`}</s-text>
                    ) : (
                      <s-text color="subdued">None</s-text>
                    )}
                  </td>
                </tr>
                {open ? (
                  <tr className="dp-items__panel-row">
                    <td colSpan={5}>
                      <div id={panelId} className="dp-items__panel">
                        {item.latestScore ? (
                          <>
                            <s-heading>{`Why ${name} scores ${item.latestScore.score}`}</s-heading>
                            <ScoreBreakdown item={item} score={item.latestScore} />
                          </>
                        ) : (
                          <s-text color="subdued">
                            Scores start once the drop is scheduled. Sales still show below.
                          </s-text>
                        )}
                        <ItemCharts dropId={drop.id} itemId={item.id} itemName={name} />
                      </div>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Highest score first; unscored items last, by name. */
function rankItems(items: DropItemView[]): DropItemView[] {
  return [...items].sort(
    (a, b) =>
      (b.latestScore?.score ?? -1) - (a.latestScore?.score ?? -1) ||
      variantName(a.variant).localeCompare(variantName(b.variant)),
  );
}

function itemMeta(item: DropItemView): string {
  const { heroClass, slot } = item.variant.product;
  const parts = [
    heroClass ? `${CLASS_LABELS[heroClass]}${slot ? ` · ${SLOT_LABELS[slot]}` : ''}` : 'Guild-wide',
    `${formatNumber(item.unitsSold)} sold`,
  ];
  if (item.preorderEnabled) parts.push(`${item.preorders} of ${item.preorderCap} preorders`);
  return parts.join(' · ');
}

function SelloutCell({ item, drop }: { item: DropItemView; drop: DropDetail }) {
  if (item.variant.available === 0) return <s-text tone="critical">Sold out</s-text>;
  if (drop.status === 'ended' || drop.status === 'cancelled') {
    return <s-text color="subdued">{`Drop ${drop.status}`}</s-text>;
  }
  const endAt = drop.endAt;
  const at = item.latestScore?.projectedSelloutAt;
  if (!at) return <s-text color="subdued">Not projected</s-text>;
  if (Date.parse(at) > Date.parse(endAt))
    return <s-text color="subdued">After the drop ends</s-text>;
  return <s-text>{formatDateTime(at)}</s-text>;
}

const TREND: Record<Trend, { icon: 'arrow-up' | 'arrow-down' | 'minus'; label: string }> = {
  up: { icon: 'arrow-up', label: 'Up from a day ago' },
  down: { icon: 'arrow-down', label: 'Down from a day ago' },
  flat: { icon: 'minus', label: 'Same as a day ago' },
};

function TrendMark({ trend }: { trend: Trend | null }) {
  if (!trend) return null;
  return (
    <span className="dp-items__trend" title={TREND[trend].label}>
      <s-icon type={TREND[trend].icon} tone="neutral" />
      <span className="dp-visually-hidden">{TREND[trend].label}</span>
    </span>
  );
}
