import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
  type TooltipValueType,
} from 'recharts';
import { TIER_LABELS, TIER_THRESHOLDS, type ItemHistory } from '@drop-planner/shared';
import { useItemHistory } from '../lib/queries';

/**
 * The two charts for one drop item: units sold per time bucket (bars, magnitude) and
 * the demand score over time (line, change). Two charts, not one with two axes: the
 * measures have different scales. One series each, so no legend; one validated hue
 * (#2c6ecb, passes the palette checks on white); text stays in Polaris text inks.
 * Each chart also renders a visually hidden table, so the data is never chart-only.
 */
type TipProps = TooltipContentProps<TooltipValueType, string | number>;

// Recharts writes these as SVG attributes, where var() isn't dependable, so they are
// literal copies of --dp-series, --dp-subdued and --dp-line in styles.css.
const SERIES = '#2c6ecb';
const INK_SUBDUED = '#616161';
const GRID = '#ebebeb';
const AXIS_TICK = { fontSize: 12, fill: INK_SUBDUED };

const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const dayTime = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
});

export function ItemCharts({
  dropId,
  itemId,
  itemName,
}: {
  dropId: number;
  itemId: number;
  itemName: string;
}) {
  const history = useItemHistory(dropId, itemId);

  if (history.isPending) {
    return (
      <div className="dp-charts dp-charts--loading" aria-busy="true">
        <s-spinner accessibilityLabel={`Loading charts for ${itemName}`} />
      </div>
    );
  }
  if (history.error) {
    return (
      <s-banner tone="warning" heading="Couldn’t load the charts">
        <s-button onClick={() => void history.refetch()}>Try again</s-button>
      </s-banner>
    );
  }
  return (
    <div className="dp-charts">
      <VelocityChart history={history.data} itemName={itemName} />
      <ScoreTrendChart history={history.data} itemName={itemName} />
    </div>
  );
}

function bucketLabel(hours: number): string {
  if (hours === 24) return 'per day';
  return hours === 1 ? 'per hour' : `per ${hours} hours`;
}

function VelocityChart({ history, itemName }: { history: ItemHistory; itemName: string }) {
  const data = history.velocity.map((b) => ({ t: Date.parse(b.bucketStart), units: b.units }));
  const total = data.reduce((sum, b) => sum + b.units, 0);
  const caption = `Units sold ${bucketLabel(history.bucketHours)}`;
  const tickFormat = history.bucketHours >= 24 ? day : dayTime;

  return (
    <figure className="dp-chart">
      <figcaption className="dp-chart__caption">
        <s-text type="strong">{caption}</s-text>
        <s-text color="subdued">{`${total} in this drop`}</s-text>
      </figcaption>
      {total === 0 ? (
        <div className="dp-chart__empty">
          <s-text color="subdued">No sales yet in this drop’s window.</s-text>
        </div>
      ) : (
        <div className="dp-chart__plot" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              barCategoryGap={2}
              margin={{ top: 8, right: 8, bottom: 0, left: -8 }}
            >
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis
                dataKey="t"
                tickFormatter={(t: number) => day.format(t)}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: GRID }}
                minTickGap={24}
              />
              <YAxis
                allowDecimals={false}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={40}
              />
              <Tooltip
                cursor={{ fill: '#f1f1f1' }}
                content={(props: TipProps) => (
                  <ChartTip
                    {...props}
                    format={(t, v) => [
                      formatBucket(t, history.bucketHours, tickFormat),
                      `${v} unit${v === 1 ? '' : 's'}`,
                    ]}
                  />
                )}
              />
              <Bar
                dataKey="units"
                fill={SERIES}
                radius={[4, 4, 0, 0]}
                maxBarSize={24}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <table className="dp-visually-hidden">
        <caption>{`${caption} for ${itemName}`}</caption>
        <thead>
          <tr>
            <th scope="col">Starting</th>
            <th scope="col">Units</th>
          </tr>
        </thead>
        <tbody>
          {data.map((b) => (
            <tr key={b.t}>
              <td>{tickFormat.format(b.t)}</td>
              <td>{b.units}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function formatBucket(t: number, hours: number, format: Intl.DateTimeFormat): string {
  if (hours >= 24) return format.format(t);
  return `${format.format(t)}–${new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).format(t + hours * 3_600_000)}`;
}

const BANDS = [
  { y: TIER_THRESHOLDS.hot, label: TIER_LABELS.hot },
  { y: TIER_THRESHOLDS.watch, label: TIER_LABELS.watch },
  { y: TIER_THRESHOLDS.steady, label: TIER_LABELS.steady },
];

function ScoreTrendChart({ history, itemName }: { history: ItemHistory; itemName: string }) {
  const data = history.scores.map((s) => ({
    t: Date.parse(s.computedAt),
    score: s.score,
    tier: s.tier,
  }));
  const latest = data.at(-1);

  return (
    <figure className="dp-chart">
      <figcaption className="dp-chart__caption">
        <s-text type="strong">Demand score</s-text>
        <s-text color="subdued">
          {latest ? `${latest.score} now · ${TIER_LABELS[latest.tier]}` : 'Not scored yet'}
        </s-text>
      </figcaption>
      {data.length < 2 ? (
        <div className="dp-chart__empty">
          <s-text color="subdued">
            {data.length === 0
              ? 'Scores appear after the first recalculation.'
              : 'The trend appears after the next recalculation.'}
          </s-text>
        </div>
      ) : (
        <div className="dp-chart__plot" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 52, bottom: 0, left: -8 }}>
              <CartesianGrid vertical={false} horizontal={false} />
              {/* Tier thresholds as labelled rules: where a score crosses into Hot is the point. */}
              {BANDS.map((band) => (
                <ReferenceLine
                  key={band.y}
                  y={band.y}
                  stroke="#d4d4d4"
                  strokeDasharray="3 3"
                  label={{
                    value: band.label,
                    position: 'right',
                    fontSize: 12,
                    fill: INK_SUBDUED,
                  }}
                />
              ))}
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={['dataMin', 'dataMax']}
                tickFormatter={(t: number) => day.format(t)}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: GRID }}
                minTickGap={24}
              />
              <YAxis
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={40}
              />
              <Tooltip
                cursor={{ stroke: '#b5b5b5', strokeWidth: 1 }}
                content={(props: TipProps) => (
                  <ChartTip
                    {...props}
                    format={(t, v) => [
                      dayTime.format(t),
                      `${v} · ${TIER_LABELS[tierOf(props, t)]}`,
                    ]}
                  />
                )}
              />
              <Line
                dataKey="score"
                stroke={SERIES}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: '#ffffff' }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <table className="dp-visually-hidden">
        <caption>{`Demand score over time for ${itemName}`}</caption>
        <thead>
          <tr>
            <th scope="col">Calculated</th>
            <th scope="col">Score</th>
            <th scope="col">Tier</th>
          </tr>
        </thead>
        <tbody>
          {data.map((s) => (
            <tr key={s.t}>
              <td>{dayTime.format(s.t)}</td>
              <td>{s.score}</td>
              <td>{TIER_LABELS[s.tier]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function tierOf(props: TipProps, t: number) {
  const point = props.payload?.[0]?.payload as
    { t: number; tier: keyof typeof TIER_LABELS } | undefined;
  return point && point.t === t ? point.tier : 'cold';
}

/** Tooltip in Polaris's popover look: label on top, value below, text inks only. */
function ChartTip({
  active,
  payload,
  label,
  format,
}: TipProps & {
  format: (t: number, value: number) => [string, string];
}) {
  const value = payload?.[0]?.value;
  if (!active || typeof value !== 'number' || typeof label !== 'number') return null;
  const [title, body] = format(label, value);
  return (
    <div className="dp-chart__tip">
      <div className="dp-chart__tip-title">{title}</div>
      <div>{body}</div>
    </div>
  );
}
