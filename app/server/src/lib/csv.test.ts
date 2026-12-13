import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTags } from '@drop-planner/shared';
import { catalogFromCsv } from './catalogCsv';
import { parseCsv } from './csv';

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, commas and newlines in fields', () => {
    expect(parseCsv('a,"b, c","say ""hi""","line1\nline2"\r\nx,y,,z\n')).toEqual([
      ['a', 'b, c', 'say "hi"', 'line1\nline2'],
      ['x', 'y', '', 'z'],
    ]);
  });
});

describe('catalogFromCsv (the real products.csv)', () => {
  const catalog = catalogFromCsv(
    readFileSync(new URL('../../../../products.csv', import.meta.url), 'utf8'),
  );

  it('reads all 29 products with their variants', () => {
    expect(catalog).toHaveLength(29);
    const hoodie = catalog.find((p) => p.handle === 'vanguard-guild-hoodie');
    expect(hoodie?.variants.map((v) => v.title)).toEqual(['S', 'M', 'L', 'XL', 'XXL']);
    expect(hoodie?.variants.at(-1)?.available).toBe(0); // XXL starts sold out
    expect(catalog.find((p) => p.handle === 'ironjaw-plush')?.variants).toHaveLength(1);
  });

  it('every class has exactly one product per slot, and 5 products are Guild-wide', () => {
    const parsed = catalog.map((p) => parseTags(p.tags));
    for (const heroClass of ['vanguard', 'arcanist', 'warden', 'chaplain'] as const) {
      const slots = parsed.filter((t) => t.heroClass === heroClass).map((t) => t.slot);
      expect(new Set(slots).size).toBe(6);
    }
    expect(parsed.filter((t) => t.heroClass === null)).toHaveLength(5);
  });

  it('gives deterministic, unique ids', () => {
    const ids = catalog.flatMap((p) => p.variants.map((v) => v.shopifyVariantId));
    expect(new Set(ids).size).toBe(ids.length);
    expect(
      catalogFromCsv(readFileSync(new URL('../../../../products.csv', import.meta.url), 'utf8'))[0]
        ?.shopifyProductId,
    ).toBe(catalog[0]?.shopifyProductId);
  });
});
