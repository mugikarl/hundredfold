import { describe, expect, it } from 'vitest';
import { MIN_BAR_PERCENT, calendarWindow, percentAt, placeBar, weekTicks } from './calendar';

const NOW = new Date(2026, 11, 14, 15, 30); // Dec 14, local time
const win = calendarWindow(NOW);
const day = (d: number, h = 0) => new Date(2026, 11, d, h);

describe('calendarWindow', () => {
  it('starts at local midnight a week back and spans 37 days', () => {
    expect(win.start).toEqual(day(7));
    expect(win.days).toBe(37);
    expect(win.end).toEqual(new Date(2027, 0, 13));
  });
});

describe('placeBar', () => {
  it('places a drop inside the window proportionally', () => {
    const bar = placeBar(win, day(9, 18), day(16, 18));
    expect(bar?.left).toBeCloseTo(percentAt(win, day(9, 18)));
    expect(bar?.width).toBeCloseTo((7 / 37) * 100);
    expect(bar?.clippedStart).toBe(false);
  });

  it('clips a drop that started before the window', () => {
    const bar = placeBar(win, day(1), day(10));
    expect(bar?.left).toBe(0);
    expect(bar?.clippedStart).toBe(true);
  });

  it('clips a drop that ends after the window', () => {
    const bar = placeBar(win, new Date(2027, 0, 10), new Date(2027, 0, 20));
    expect(bar?.clippedEnd).toBe(true);
    expect((bar?.left ?? 0) + (bar?.width ?? 0)).toBeCloseTo(100);
  });

  it('keeps very short drops visible and inside the track', () => {
    const bar = placeBar(win, new Date(2027, 0, 12, 23), new Date(2027, 0, 12, 23, 30));
    expect(bar?.width).toBe(MIN_BAR_PERCENT);
    expect((bar?.left ?? 0) + (bar?.width ?? 0)).toBeLessThanOrEqual(100);
  });

  it('returns null outside the window or for an empty range', () => {
    expect(placeBar(win, day(1), day(5))).toBeNull();
    expect(placeBar(win, new Date(2027, 1, 1), new Date(2027, 1, 5))).toBeNull();
    expect(placeBar(win, day(10), day(10))).toBeNull();
  });
});

describe('weekTicks', () => {
  it('ticks every 7 days from the start', () => {
    const ticks = weekTicks(win);
    expect(ticks.map((t) => t.date.getDate())).toEqual([7, 14, 21, 28, 4, 11]);
    expect(ticks[0]?.left).toBe(0);
  });
});
