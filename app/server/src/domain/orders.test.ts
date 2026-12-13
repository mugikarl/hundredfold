import { describe, expect, it } from 'vitest';
import { classifyOrderLines, type OrderLineInput } from './orders';

const line = (
  variantId: number,
  heroClass: OrderLineInput['heroClass'],
  quantity: number,
): OrderLineInput => ({
  variantId,
  heroClass,
  quantity,
  unitPrice: 100,
});

const setFlags = (lines: OrderLineInput[], setSize = 4) =>
  Object.fromEntries(
    classifyOrderLines(lines, setSize).map((l) => [l.variantId, l.wasSetPurchase]),
  );

describe('classifyOrderLines', () => {
  it('four distinct pieces of one class are a set purchase', () => {
    expect(
      setFlags([
        line(1, 'vanguard', 1),
        line(2, 'vanguard', 1),
        line(3, 'vanguard', 1),
        line(4, 'vanguard', 1),
      ]),
    ).toEqual({
      1: true,
      2: true,
      3: true,
      4: true,
    });
  });

  it('counts units, not distinct pieces (3 hoodies + 1 beanie)', () => {
    expect(setFlags([line(1, 'vanguard', 3), line(2, 'vanguard', 1)])).toEqual({
      1: true,
      2: true,
    });
  });

  it('three of a class plus Guild-wide items is not a set', () => {
    expect(setFlags([line(1, 'warden', 3), line(9, null, 5)])).toEqual({ 1: false, 9: false });
  });

  it('mixed classes are judged per class', () => {
    expect(setFlags([line(1, 'arcanist', 4), line(2, 'chaplain', 2)])).toEqual({
      1: true,
      2: false,
    });
  });

  it('merges a variant that appears on two lines', () => {
    const result = classifyOrderLines([line(1, 'chaplain', 2), line(1, 'chaplain', 2)], 4);
    expect(result).toEqual([{ variantId: 1, quantity: 4, unitPrice: 100, wasSetPurchase: true }]);
  });

  it('drops zero-quantity lines and respects the configured set size', () => {
    expect(classifyOrderLines([line(1, 'vanguard', 0)], 4)).toEqual([]);
    expect(setFlags([line(1, 'vanguard', 4)], 5)).toEqual({ 1: false });
  });
});
