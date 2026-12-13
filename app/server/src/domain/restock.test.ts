import { describe, expect, it } from 'vitest';
import { recommendRestock, sellingHoursLeft, type RestockInput } from './restock';
import { HOUR_MS } from './stats';

const now = new Date('2026-12-14T12:00:00Z');
const at = (h: number) => new Date(now.getTime() + h * HOUR_MS);

const input = (overrides: Partial<RestockInput> = {}): RestockInput => ({
  velocityPerHour: 2,
  available: 0,
  launchAt: at(-24),
  endAt: at(10),
  now,
  safetyBufferPct: 15,
  heroClass: null,
  setSize: 4,
  ...overrides,
});

describe('recommendRestock', () => {
  it('ceil(velocity × hours left × (1 + buffer)) − available', () => {
    // 2 × 10 × 1.15 = 23 (exactly, after removing float dust) − 5 = 18
    expect(recommendRestock(input({ available: 5 }))).toBe(18);
  });

  it('does not over-recommend because of floating-point dust', () => {
    // 2 × 10 × 1.15 is 23.000000000000004 in IEEE-754.
    expect(recommendRestock(input())).toBe(23);
  });

  it('floors at 0 when stock already covers demand', () => {
    expect(recommendRestock(input({ available: 500 }))).toBe(0);
  });

  it('is 0 with zero velocity', () => {
    expect(recommendRestock(input({ velocityPerHour: 0 }))).toBe(0);
  });

  it('is 0 for a drop that has already ended', () => {
    expect(recommendRestock(input({ endAt: at(-1) }))).toBe(0);
  });

  it('rounds class products up to a multiple of the set size', () => {
    // 18 → 20 for a Vanguard item with set size 4
    expect(recommendRestock(input({ available: 5, heroClass: 'vanguard' }))).toBe(20);
    expect(recommendRestock(input({ available: 5, heroClass: 'vanguard', setSize: 6 }))).toBe(18);
  });

  it('never rounds a zero shortfall up to a set', () => {
    expect(recommendRestock(input({ available: 500, heroClass: 'warden' }))).toBe(0);
  });

  it('Guild-wide products are not rounded', () => {
    expect(recommendRestock(input({ available: 5, heroClass: null }))).toBe(18);
  });
});

describe('sellingHoursLeft', () => {
  it('counts the whole window before launch, the remainder while live, 0 after', () => {
    expect(sellingHoursLeft(at(24), at(48), now)).toBe(24);
    expect(sellingHoursLeft(at(-5), at(10), now)).toBe(10);
    expect(sellingHoursLeft(at(-48), at(-24), now)).toBe(0);
  });
});
