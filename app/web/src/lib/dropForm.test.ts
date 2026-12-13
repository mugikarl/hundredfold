import { describe, expect, it } from 'vitest';
import type { VariantRef } from '@drop-planner/shared';
import {
  classCoverage,
  emptyForm,
  fromApiFieldErrors,
  groupBySlot,
  itemFromVariant,
  itemsFromPicker,
  mergeItems,
  rowErrors,
  timeOptions,
  toDraft,
  toIso,
  validate,
  type DropFormState,
  type FormItem,
} from './dropForm';

const NOW = new Date(2026, 11, 14, 9, 30);
const gid = (n: number) => `gid://shopify/ProductVariant/${n}`;

const variant = (n: number, product: Partial<VariantRef['product']> = {}): VariantRef => ({
  id: n,
  shopifyVariantId: gid(n),
  title: 'Default Title',
  sku: null,
  available: 12,
  product: {
    id: n,
    shopifyProductId: `gid://shopify/Product/${n}`,
    title: `Product ${n}`,
    handle: `product-${n}`,
    heroClass: 'vanguard',
    slot: 'head',
    rarity: null,
    floor: null,
    imageUrl: null,
    ...product,
  },
});

const filled = (items: FormItem[] = [itemFromVariant(variant(1))]): DropFormState => ({
  ...emptyForm(NOW),
  name: 'The Ashen Forge Update',
  eventName: 'Forge update',
  items,
});

describe('emptyForm and toIso', () => {
  it('defaults to tomorrow 6 PM for a week', () => {
    const form = emptyForm(NOW);
    expect([form.launchDate, form.launchTime, form.endDate]).toEqual([
      '2026-12-15',
      '18:00',
      '2026-12-22',
    ]);
    expect(new Date(toIso(form.launchDate, form.launchTime))).toEqual(new Date(2026, 11, 15, 18));
  });

  it('gives "" for incomplete dates', () => {
    expect(toIso('', '18:00')).toBe('');
    expect(toIso('2026-12-15', '')).toBe('');
  });
});

describe('items', () => {
  it('maps a catalog variant, defaulting the cap to current stock', () => {
    const item = itemFromVariant(variant(1));
    expect(item).toMatchObject({ variantTitle: null, stockCap: '12', preorderEnabled: false });
  });

  it('reads class and slot from picked product tags', () => {
    const [item, second] = itemsFromPicker([
      {
        title: 'Warden Fletcher Cap',
        tags: ['class:warden', 'slot:head', 'rarity:rare'],
        images: [{ url: 'https://cdn/x.png' }],
        variants: [
          { id: gid(5), title: 'Default Title', inventoryQuantity: 3 },
          { title: 'no id is skipped' },
        ],
      },
    ]);
    expect(item).toMatchObject({
      heroClass: 'warden',
      slot: 'head',
      stockCap: '3',
      imageUrl: 'https://cdn/x.png',
    });
    expect(second).toBeUndefined();
  });

  it('merges without duplicating existing rows or their edits', () => {
    const edited = { ...itemFromVariant(variant(1)), stockCap: '40' };
    const result = mergeItems([edited], [itemFromVariant(variant(1)), itemFromVariant(variant(2))]);
    expect(result.added).toBe(1);
    expect(result.items.map((i) => i.stockCap)).toEqual(['40', '12']);
  });
});

describe('toDraft and validate', () => {
  it('passes a complete form', () => {
    expect(validate(filled())).toEqual({});
  });

  it('sends preorderCap 0 when preorders are off, whatever the field says', () => {
    const item = { ...itemFromVariant(variant(1)), preorderCap: '50' };
    expect(toDraft(filled([item])).items[0]?.preorderCap).toBe(0);
  });

  it('reports empty numbers and required text with API-style keys', () => {
    const item = {
      ...itemFromVariant(variant(1)),
      stockCap: '',
      preorderEnabled: true,
      preorderCap: '0',
    };
    const errors = validate({ ...filled([item]), name: ' ' });
    expect(errors.name).toBe('Name is required');
    expect(errors['items.0.stockCap']).toBe('Stock cap must be a whole number');
    expect(errors['items.0.preorderCap']).toMatch(/preorder cap above 0/);
    expect(rowErrors(errors, 0)).toHaveLength(2);
  });

  it('explains missing dates and an end before launch', () => {
    expect(validate({ ...filled(), launchDate: '' }).launchAt).toBe('Pick a launch date and time');
    expect(validate({ ...filled(), endDate: '2026-12-01' }).endAt).toBe('End must be after launch');
  });
});

describe('groupBySlot and classCoverage', () => {
  const items = [
    itemFromVariant(variant(1, { slot: 'body' })),
    itemFromVariant(variant(2, { slot: 'head' })),
    itemFromVariant(variant(3, { heroClass: null, slot: null, title: 'OST' })),
    itemFromVariant(variant(4, { heroClass: 'warden', slot: 'head' })),
  ];

  it('groups in Armory slot order with Guild-wide last, keeping item indexes', () => {
    const groups = groupBySlot(items);
    expect(groups.map((g) => g.slot)).toEqual([
      'head',
      'body',
      'cloak',
      'weapon',
      'trinket',
      'companion',
      null,
    ]);
    expect(groups[0]?.rows).toEqual([1, 3]);
    expect(groups.at(-1)?.rows).toEqual([2]);
  });

  it('omits the Guild-wide group when there is none', () => {
    expect(groupBySlot(items.slice(0, 2)).at(-1)?.slot).toBe('companion');
  });

  it('reports covered and missing slots per class', () => {
    const coverage = classCoverage(items);
    expect(coverage.map((c) => [c.heroClass, c.covered.length])).toEqual([
      ['vanguard', 2],
      ['warden', 1],
    ]);
    expect(coverage[0]?.missing).toEqual(['cloak', 'weapon', 'trinket', 'companion']);
  });
});

describe('timeOptions', () => {
  it('offers every half hour and keeps an off-grid current time', () => {
    expect(timeOptions('18:00')).toHaveLength(48);
    const options = timeOptions('18:15');
    expect(options).toHaveLength(49);
    expect(options.indexOf('18:15')).toBe(options.indexOf('18:00') + 1);
  });
});

describe('fromApiFieldErrors', () => {
  it('keeps the first message per field', () => {
    expect(
      fromApiFieldErrors({
        'items.2.shopifyVariantId': ['Already in Frostcrown Preorder', 'x'],
        name: [],
      }),
    ).toEqual({ 'items.2.shopifyVariantId': 'Already in Frostcrown Preorder' });
  });
});
