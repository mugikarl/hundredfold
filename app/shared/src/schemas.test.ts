import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  allowedTransitions,
  canTransition,
  dropInputSchema,
  settingsSchema,
  tierForScore,
  toFieldErrors,
  type DropInputDraft,
} from './index';

const variant = (n: number) => `gid://shopify/ProductVariant/${n}`;

function validDrop(overrides: Partial<DropInputDraft> = {}): DropInputDraft {
  return {
    name: 'The Ashen Forge Update',
    eventName: 'The Ashen Forge update',
    floor: 'forge',
    launchAt: '2026-12-20T10:00:00+08:00',
    endAt: '2026-12-27T10:00:00+08:00',
    items: [{ shopifyVariantId: variant(1), stockCap: 40, preorderEnabled: false, preorderCap: 0 }],
    ...overrides,
  };
}

function fieldsOf(input: DropInputDraft) {
  const result = dropInputSchema.safeParse(input);
  return result.success ? {} : toFieldErrors(result.error);
}

describe('dropInputSchema', () => {
  it('accepts a valid drop and defaults notes', () => {
    const parsed = dropInputSchema.parse(validDrop());
    expect(parsed.notes).toBe('');
  });

  it('rejects an end that is not after launch', () => {
    const fields = fieldsOf(validDrop({ endAt: '2026-12-20T10:00:00+08:00' }));
    expect(fields.endAt).toEqual(['End must be after launch']);
  });

  it('compares instants, not strings, across offsets', () => {
    // 10:00 +08:00 == 02:00Z, so an end at 03:00Z is one hour later and valid.
    expect(fieldsOf(validDrop({ endAt: '2026-12-20T03:00:00Z' }))).toEqual({});
  });

  it('rejects negative caps with field paths that match the form rows', () => {
    const fields = fieldsOf(
      validDrop({
        items: [
          { shopifyVariantId: variant(1), stockCap: -1, preorderEnabled: false, preorderCap: -2 },
        ],
      }),
    );
    expect(fields['items.0.stockCap']).toBeDefined();
    expect(fields['items.0.preorderCap']).toBeDefined();
  });

  it('accepts a zero stock cap (preorder-only drop)', () => {
    const items = [
      { shopifyVariantId: variant(1), stockCap: 0, preorderEnabled: true, preorderCap: 10 },
    ];
    expect(fieldsOf(validDrop({ items }))).toEqual({});
  });

  it('requires a preorder cap when preorders are on', () => {
    const items = [
      { shopifyVariantId: variant(1), stockCap: 5, preorderEnabled: true, preorderCap: 0 },
    ];
    expect(fieldsOf(validDrop({ items }))['items.0.preorderCap']).toBeDefined();
  });

  it('flags the duplicate row, not the first one', () => {
    const row = {
      shopifyVariantId: variant(7),
      stockCap: 1,
      preorderEnabled: false,
      preorderCap: 0,
    };
    const fields = fieldsOf(
      validDrop({ items: [row, { ...row, shopifyVariantId: variant(8) }, row] }),
    );
    expect(Object.keys(fields)).toEqual(['items.2.shopifyVariantId']);
  });

  it('rejects non-variant IDs', () => {
    const items = [
      {
        shopifyVariantId: 'gid://shopify/Product/1',
        stockCap: 1,
        preorderEnabled: false,
        preorderCap: 0,
      },
    ];
    expect(fieldsOf(validDrop({ items }))['items.0.shopifyVariantId']).toBeDefined();
  });
});

describe('settingsSchema', () => {
  it('accepts the defaults', () => {
    expect(settingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
  });

  it('rejects weights that do not total 100', () => {
    const result = settingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      weights: { ...DEFAULT_SETTINGS.weights, velocity: 30 },
    });
    expect(result.success).toBe(false);
    if (!result.success) expect(toFieldErrors(result.error)['weights.total']).toBeDefined();
  });

  it('allows all weight on one factor', () => {
    const weights = { sellThrough: 0, velocity: 100, preorder: 0, proximity: 0, setPull: 0 };
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, weights }).success).toBe(true);
  });

  it('caps set size at the six slots a class has', () => {
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, setSize: 7 }).success).toBe(false);
  });
});

describe('drop status table', () => {
  it('allows cancel from every non-terminal state only', () => {
    expect(canTransition('draft', 'cancelled')).toBe(true);
    expect(canTransition('live', 'cancelled')).toBe(true);
    expect(canTransition('ended', 'cancelled')).toBe(false);
    expect(allowedTransitions('cancelled')).toEqual([]);
  });

  it('cannot skip or reverse steps', () => {
    expect(canTransition('draft', 'live')).toBe(false);
    expect(canTransition('ended', 'live')).toBe(false);
    expect(canTransition('live', 'scheduled')).toBe(false);
  });
});

describe('tierForScore', () => {
  it.each([
    [100, 'hot'],
    [75, 'hot'],
    [74, 'watch'],
    [50, 'watch'],
    [49, 'steady'],
    [25, 'steady'],
    [24, 'cold'],
    [0, 'cold'],
  ] as const)('%i → %s', (score, tier) => {
    expect(tierForScore(score)).toBe(tier);
  });
});
