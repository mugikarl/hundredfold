/**
 * Geometry for the dashboard's drop calendar. Pure, so it is unit-tested without a DOM.
 *
 * The window opens a week back (so a live drop shows where it started) and runs 30 days
 * ahead, matching the server's "upcoming" query. Positions are percentages of the
 * track, so the calendar is fluid at any iframe width.
 */
const DAY_MS = 86_400_000;

export interface CalendarWindow {
  start: Date;
  end: Date;
  days: number;
}

export interface BarPlacement {
  /** Percent from the track's start. */
  left: number;
  /** Percent of the track's width (at least a sliver, so short drops stay visible). */
  width: number;
  /** The drop runs past the window on that side; the bar is cut flat there. */
  clippedStart: boolean;
  clippedEnd: boolean;
}

export const MIN_BAR_PERCENT = 1.5;

/** Local midnight `pastDays` before `now`, through `futureDays` after it. */
export function calendarWindow(now: Date, pastDays = 7, futureDays = 30): CalendarWindow {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - pastDays);
  const days = pastDays + futureDays;
  const end = new Date(start);
  end.setDate(end.getDate() + days);
  return { start, end, days };
}

export function percentAt(window: CalendarWindow, at: Date): number {
  const span = window.end.getTime() - window.start.getTime();
  return ((at.getTime() - window.start.getTime()) / span) * 100;
}

/** Where a drop's bar sits, or null when it falls entirely outside the window. */
export function placeBar(window: CalendarWindow, launchAt: Date, endAt: Date): BarPlacement | null {
  if (endAt <= window.start || launchAt >= window.end || endAt <= launchAt) return null;
  const from = Math.max(0, percentAt(window, launchAt));
  const to = Math.min(100, percentAt(window, endAt));
  const width = Math.max(MIN_BAR_PERCENT, to - from);
  return {
    left: Math.min(from, 100 - width),
    width,
    clippedStart: launchAt < window.start,
    clippedEnd: endAt > window.end,
  };
}

/** One tick per week from the window's start, for date labels and gridlines. */
export function weekTicks(window: CalendarWindow): { date: Date; left: number }[] {
  const ticks: { date: Date; left: number }[] = [];
  for (let day = 0; day < window.days; day += 7) {
    const date = new Date(window.start.getTime() + day * DAY_MS);
    ticks.push({ date, left: percentAt(window, date) });
  }
  return ticks;
}
