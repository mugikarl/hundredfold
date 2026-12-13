import { useMemo } from 'react';
import { Link } from 'react-router';
import { DROP_STATUS_LABELS, type DropSummary } from '@drop-planner/shared';
import { calendarWindow, percentAt, placeBar, weekTicks } from '../lib/calendar';
import { formatRange } from '../lib/format';

/** Percent of the track a tick label needs to stay clear of the Today label. */
const TICK_CLEARANCE = 7;

const tickLabel = new Intl.DateTimeFormat(navigator.language || 'en-US', {
  month: 'short',
  day: 'numeric',
});

/**
 * The dashboard's signature view: when each drop runs, where today falls, and how many
 * open alerts each one carries, in one glance. Bars link to the drop.
 *
 * Polaris has no timeline component, so this is a small custom view styled with the
 * admin's own colors (styles.css, `.dp-cal`). Each bar is a real link with a full text
 * label, so the calendar reads the same to a screen reader as it looks.
 */
export function DropCalendar({ drops, now }: { drops: DropSummary[]; now: Date }) {
  const window = useMemo(() => calendarWindow(now), [now]);
  const ticks = useMemo(() => weekTicks(window), [window]);
  const today = percentAt(window, now);
  const showToday = today >= 0 && today <= 100;

  const rows = drops.flatMap((drop) => {
    const bar = placeBar(window, new Date(drop.launchAt), new Date(drop.endAt));
    return bar ? [{ drop, bar }] : [];
  });

  if (rows.length === 0) {
    return (
      <s-stack gap="small-200" padding="base none">
        <s-paragraph>No drops are live or planned in the next 30 days.</s-paragraph>
        <s-stack direction="inline">
          <s-button href="/drops/new">Plan a drop</s-button>
        </s-stack>
      </s-stack>
    );
  }

  return (
    <div className="dp-cal">
      <div className="dp-cal__row dp-cal__axis" aria-hidden="true">
        <span />
        <div className="dp-cal__track">
          {ticks
            // The Today label takes the axis where they would collide.
            .filter((tick) => !showToday || Math.abs(tick.left - today) > TICK_CLEARANCE)
            .map((tick) => (
              <span
                key={tick.left}
                className="dp-cal__tick"
                // Labels near the right edge hang left of their line instead of overflowing.
                style={{
                  left: `${tick.left}%`,
                  ['--dp-tick-shift' as string]: tick.left > 88 ? '-100%' : '0',
                }}
              >
                {tickLabel.format(tick.date)}
              </span>
            ))}
          {showToday ? (
            <span className="dp-cal__today-label" style={{ left: `${today}%` }}>
              Today
            </span>
          ) : null}
        </div>
      </div>

      {showToday ? (
        <div className="dp-cal__row dp-cal__today-layer" aria-hidden="true">
          <span />
          <div className="dp-cal__track">
            <span className="dp-cal__today" style={{ left: `${today}%` }} />
          </div>
        </div>
      ) : null}

      <ul className="dp-cal__rows">
        {rows.map(({ drop, bar }, index) => {
          const alerts =
            drop.openAlerts > 0
              ? `${drop.openAlerts} open alert${drop.openAlerts === 1 ? '' : 's'}`
              : null;
          const label = [
            drop.name,
            DROP_STATUS_LABELS[drop.status],
            formatRange(drop.launchAt, drop.endAt),
            alerts,
          ]
            .filter(Boolean)
            .join(', ');
          return (
            <li key={drop.id} className="dp-cal__row">
              <Link className="dp-cal__name" to={`/drops/${drop.id}`} tabIndex={-1}>
                {drop.name}
              </Link>
              <div className="dp-cal__track">
                {ticks.map((tick) => (
                  <span
                    key={tick.left}
                    className="dp-cal__grid"
                    style={{ left: `${tick.left}%` }}
                  />
                ))}
                <Link
                  to={`/drops/${drop.id}`}
                  aria-label={label}
                  title={label}
                  className="dp-cal__bar"
                  data-status={drop.status}
                  data-clip-start={bar.clippedStart || undefined}
                  data-clip-end={bar.clippedEnd || undefined}
                  style={{
                    left: `${bar.left}%`,
                    width: `${bar.width}%`,
                    animationDelay: `${index * 40}ms`,
                  }}
                >
                  <span className="dp-cal__status">{DROP_STATUS_LABELS[drop.status]}</span>
                  {alerts ? (
                    <span className="dp-cal__alerts">
                      {drop.openAlerts} alert{drop.openAlerts === 1 ? '' : 's'}
                    </span>
                  ) : null}
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
