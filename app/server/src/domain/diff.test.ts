import { describe, expect, it } from 'vitest';
import { diffFields, diffItems, type ItemSnapshot } from './diff';

describe('diffFields', () => {
  it('keeps only changed keys', () => {
    expect(
      diffFields({ name: 'A', floor: 'forge', x: 1 }, { name: 'B', floor: 'forge', x: 1 }),
    ).toEqual({
      before: { name: 'A' },
      after: { name: 'B' },
    });
  });

  it('returns null when nothing changed, including nested values', () => {
    expect(diffFields({ w: { a: 1 } }, { w: { a: 1 } })).toBeNull();
  });

  it('treats a missing key as null', () => {
    expect(diffFields({}, { notes: 'hi' })).toEqual({
      before: { notes: null },
      after: { notes: 'hi' },
    });
  });
});

describe('diffItems', () => {
  const item = (key: string, stockCap = 10, extra: Partial<ItemSnapshot> = {}): ItemSnapshot => ({
    key,
    label: `Item ${key}`,
    stockCap,
    preorderEnabled: false,
    preorderCap: 0,
    ...extra,
  });

  it('reports added, removed and changed items', () => {
    expect(diffItems([item('a'), item('b')], [item('b', 20), item('c')])).toEqual({
      added: ['Item c'],
      removed: ['Item a'],
      changed: [{ label: 'Item b', before: { stockCap: 10 }, after: { stockCap: 20 } }],
    });
  });

  it('returns null for an identical list in a different order', () => {
    expect(diffItems([item('a'), item('b')], [item('b'), item('a')])).toBeNull();
  });
});
