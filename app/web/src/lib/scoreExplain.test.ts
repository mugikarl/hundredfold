import { describe, expect, it } from 'vitest';
import type { DemandFactor, DropItemView } from '@drop-planner/shared';
import { describeFactor, formatPoints, missedPoints } from './scoreExplain';

const factor = (
  key: DemandFactor['key'],
  raw: number,
  normalized: number,
  weight: number,
): DemandFactor => ({
  key,
  raw,
  normalized,
  weight,
  contribution: Math.round(weight * normalized * 100) / 100,
});

const item = (patch: Partial<DropItemView> = {}, heroClass: 'vanguard' | null = 'vanguard') =>
  ({
    preorderEnabled: false,
    preorderCap: 0,
    preorders: 0,
    variant: { product: { heroClass } },
    ...patch,
  }) as unknown as DropItemView;

// The seeded Vanguard Guild Hoodie / M: 25.5 + 19.8 + 0 + 15 + 2.9 = 63.
const HOODIE = [
  factor('sellThrough', 0.85, 0.85, 30),
  factor('velocity', 0.2639, 0.7917, 25),
  factor('preorder', 0, 0, 15),
  factor('proximity', 0, 1, 15),
  factor('setPull', 0.1935, 0.1935, 15),
];

describe('describeFactor', () => {
  it('describes each factor in plain words', () => {
    const [sell, velocity, preorder, proximity, setPull] = HOODIE.map((f) =>
      describeFactor(f, item()),
    );
    expect(sell).toBe('85% of sold + in-stock units');
    expect(velocity).toBe('6.3/day · 1.6× the drop median');
    expect(preorder).toBe('Preorders off');
    expect(proximity).toBe('Drop has launched');
    expect(setPull).toBe('19% of its orders were class sets');
  });

  it('covers preorders, upcoming launches and Guild-wide items', () => {
    expect(
      describeFactor(
        factor('preorder', 0.93, 0.93, 15),
        item({ preorderEnabled: true, preorderCap: 60, preorders: 56 }),
      ),
    ).toBe('56 of 60 preorders');
    expect(describeFactor(factor('proximity', 8.4, 0.4, 15), item())).toBe('Launches in 8 days');
    expect(describeFactor(factor('setPull', 0, 0, 15), item({}, null))).toMatch(/Guild-wide/);
    expect(describeFactor(factor('velocity', 2, 1, 25), item())).toMatch(/2× or more/);
  });
});

describe('missedPoints', () => {
  it('names the biggest gaps first', () => {
    expect(missedPoints(HOODIE)).toEqual([
      { label: 'Preorder pressure', points: 15 },
      { label: 'Set pull', points: 12.1 },
    ]);
    expect(formatPoints(25.5)).toBe('25.5');
    expect(formatPoints(15)).toBe('15');
  });
});
