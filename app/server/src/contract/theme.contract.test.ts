/**
 * Theme ↔ app contract. Drop Planner mirrors rules the theme states in Liquid and JSON;
 * nothing but these tests would notice one side changing. They read the real files in
 * theme/ and the store's product export, so a rename or a new rule on either side fails.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CLASS_LABELS,
  DEFAULT_SETTINGS,
  FLOORS,
  HERO_CLASSES,
  RARITIES,
  SLOTS,
  parseTags,
  settingsSchema,
  type HeroClass,
} from '@drop-planner/shared';
import { classifyOrderLines } from '../domain/orders';
import {
  THEME_PERCENT_KEY,
  THEME_PIECES_KEY,
  THEME_PREFIX_KEY,
  readThemeSetBonus,
} from '../domain/setBonus';
import { catalogFromCsv } from '../lib/catalogCsv';

const repoFile = (path: string) =>
  readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8');
const theme = (path: string) => repoFile(`theme/${path}`);

const catalog = catalogFromCsv(repoFile('products.csv'));

interface ThemeSetting {
  id?: string;
  default?: unknown;
  min?: number;
  max?: number;
}
const themeSettings = (
  JSON.parse(theme('config/settings_schema.json')) as { settings?: ThemeSetting[] }[]
).flatMap((group) => group.settings ?? []);
const themeSetting = (id: string) => themeSettings.find((s) => s.id === id);

/** `assign name = 'a,b,c' | split: ','` in a Liquid file. */
function liquidList(path: string, name: string): string[] {
  const match = new RegExp(`assign ${name} = '([^']+)'`).exec(theme(path));
  if (!match?.[1]) throw new Error(`${path}: no list ${name}`);
  return match[1].split(',');
}

describe('classes and slots', () => {
  it('the Armory and cart list the same classes and slots, in the same order', () => {
    expect(liquidList('sections/main-armory.liquid', 'class_keys')).toEqual([...HERO_CLASSES]);
    expect(liquidList('snippets/cart-set-rows.liquid', 'class_keys')).toEqual([...HERO_CLASSES]);
    expect(liquidList('sections/main-armory.liquid', 'slot_keys')).toEqual([...SLOTS]);
  });

  it('Quest Board bounties offer exactly the app’s classes', () => {
    const source = theme('sections/quest-board.liquid');
    const schema = /{%-? schema -?%}([\s\S]*?){%-? endschema -?%}/.exec(source)?.[1] ?? '';
    const { blocks } = JSON.parse(schema) as {
      blocks: { settings: { id: string; options?: { value: string }[] }[] }[];
    };
    const options = blocks[0]?.settings.find((s) => s.id === 'class')?.options;
    expect(options?.map((o) => o.value)).toEqual([...HERO_CLASSES]);
  });

  it('class names match the theme’s locale', () => {
    const locale = JSON.parse(theme('locales/en.default.json')) as {
      classes: Record<string, { name: string }>;
    };
    for (const key of HERO_CLASSES) expect(locale.classes[key]?.name).toBe(CLASS_LABELS[key]);
  });
});

describe('set bonus settings', () => {
  it('the app reads setting ids the theme defines', () => {
    for (const id of [THEME_PIECES_KEY, THEME_PERCENT_KEY, THEME_PREFIX_KEY]) {
      expect(themeSetting(id), id).toBeDefined();
    }
  });

  it('the theme’s templates use those same ids', () => {
    const cartRows = theme('snippets/cart-set-rows.liquid');
    const armory = theme('sections/main-armory.liquid');
    expect(cartRows).toContain(`settings.${THEME_PIECES_KEY}`);
    expect(cartRows).toContain(`settings.${THEME_PERCENT_KEY}`);
    expect(armory).toContain(`settings.${THEME_PREFIX_KEY}`);
  });

  it('every piece count the theme allows is a set size the app accepts', () => {
    const range = themeSetting(THEME_PIECES_KEY);
    expect(range?.min).toBe(settingsSchema.shape.setSize.minValue);
    expect(range?.max).toBe(settingsSchema.shape.setSize.maxValue);
    expect(range?.default).toBe(DEFAULT_SETTINGS.setSize);
  });

  it('reads the committed theme settings', () => {
    expect(
      readThemeSetBonus(theme('config/settings_data.json'), theme('config/settings_schema.json')),
    ).toEqual({ pieces: 4, percent: 15, collectionPrefix: 'class-', fromDefaults: false });
  });
});

/** The rule in snippets/product-tags.liquid. */
function themeTags(tags: readonly string[]) {
  const out: Partial<Record<'rarity' | 'class' | 'slot' | 'floor', string>> = {};
  for (const tag of tags) {
    const tg = tag.toLowerCase().trim();
    const key = (['rarity', 'class', 'slot', 'floor'] as const).find((k) => tg.includes(`${k}:`));
    if (key) out[key] = tg.replace(`${key}:`, '').trim();
  }
  return out;
}

const known = (values: readonly string[], value: string | undefined) =>
  value !== undefined && values.includes(value) ? value : null;

describe('product tags', () => {
  it('the tag snippet still parses the way this test assumes', () => {
    const snippet = theme('snippets/product-tags.liquid');
    for (const key of ['rarity', 'class', 'slot', 'floor']) {
      expect(snippet).toContain(`tg contains '${key}:'`);
      expect(snippet).toContain(`remove_first: '${key}:' | strip`);
    }
  });

  it.each([
    ...catalog.map((p) => [p.handle, p.tags] as const),
    ['mixed case and spacing', [' Class: Warden ', 'SLOT:head']] as const,
    ['two classes', ['class:arcanist', 'class:vanguard']] as const,
    ['unknown value', ['class:paladin', 'floor:moon']] as const,
  ])('theme and app read %s alike', (_name, tags) => {
    const fromTheme = themeTags(tags);
    expect(parseTags(tags)).toEqual({
      heroClass: known(HERO_CLASSES, fromTheme.class),
      slot: known(SLOTS, fromTheme.slot),
      rarity: known(RARITIES, fromTheme.rarity),
      floor: known(FLOORS, fromTheme.floor),
    });
  });
});

describe('set counting', () => {
  type Line = [handle: string, quantity: number];
  const product = (handle: string) => {
    const found = catalog.find((p) => p.handle === handle);
    if (!found) throw new Error(`no product ${handle}`);
    return found;
  };

  /** snippets/class-cart-count.liquid: units of items carrying the exact class tag. */
  const themeUnlocked = (cart: Line[], heroClass: HeroClass, threshold: number) =>
    cart.reduce((have, [handle, quantity]) => {
      const tagged = product(handle).tags.some(
        (t) => t.toLowerCase().trim() === `class:${heroClass}`,
      );
      return tagged ? have + quantity : have;
    }, 0) >= threshold;

  const carts: [string, Line[]][] = [
    ['four of one hoodie', [['vanguard-guild-hoodie', 4]]],
    [
      'three and one across slots',
      [
        ['vanguard-guild-hoodie', 3],
        ['vanguard-bulwark-beanie', 1],
      ],
    ],
    [
      'three of a class and Guild-wide items',
      [
        ['vanguard-guild-hoodie', 3],
        ['golden-stair-pin', 2],
      ],
    ],
    [
      'two classes, neither complete',
      [
        ['vanguard-guild-hoodie', 2],
        ['warden-ranger-hoodie', 2],
      ],
    ],
  ];

  it('cart meters still count this way', () => {
    expect(theme('snippets/cart-set-rows.liquid')).toContain("render 'class-cart-count'");
    const snippet = theme('snippets/class-cart-count.liquid');
    expect(snippet).toContain("assign class_tag = 'class:' | append: class_key");
    expect(snippet).toContain('assign have = have | plus: item.quantity');
  });

  it.each(carts)('cart meter and app agree on %s', (_name, cart) => {
    const lines = cart.map(([handle, quantity], index) => ({
      variantId: index,
      heroClass: parseTags(product(handle).tags).heroClass,
      quantity,
      unitPrice: 100,
    }));
    const classified = classifyOrderLines(lines, DEFAULT_SETTINGS.setSize);
    classified.forEach((line, index) => {
      const heroClass = lines[index]!.heroClass;
      expect(line.wasSetPurchase).toBe(
        heroClass !== null && themeUnlocked(cart, heroClass, DEFAULT_SETTINGS.setSize),
      );
    });
  });
});
