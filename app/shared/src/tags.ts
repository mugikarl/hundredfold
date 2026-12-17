import {
  FLOORS,
  HERO_CLASSES,
  RARITIES,
  SLOTS,
  isOneOf,
  type Floor,
  type HeroClass,
  type Rarity,
  type Slot,
} from './catalog';

export interface ParsedTags {
  heroClass: HeroClass | null;
  slot: Slot | null;
  rarity: Rarity | null;
  floor: Floor | null;
}

/**
 * Shared by the server (catalog sync) and the web app (products picked in the resource
 * picker), so both read a product's class and slot the same way.
 *
 * Reads the catalog's `class:*`, `slot:*`, `rarity:*` and `floor:*` tags. Unknown values
 * are ignored rather than rejected, so a typo in admin degrades to "Guild-wide" instead
 * of breaking sync. A product with no `class:` tag is Guild-wide and never part of a set.
 *
 * With two tags of one kind the last wins, as in the theme's product-tags snippet.
 */
export function parseTags(tags: readonly string[] | string): ParsedTags {
  const list = typeof tags === 'string' ? tags.split(',') : tags;
  const parsed: ParsedTags = { heroClass: null, slot: null, rarity: null, floor: null };

  for (const raw of list) {
    const [prefix, value] = raw
      .trim()
      .toLowerCase()
      .split(':', 2)
      .map((s) => s.trim());
    if (!value) continue;
    switch (prefix) {
      case 'class':
        if (isOneOf(HERO_CLASSES, value)) parsed.heroClass = value;
        break;
      case 'slot':
        if (isOneOf(SLOTS, value)) parsed.slot = value;
        break;
      case 'rarity':
        if (isOneOf(RARITIES, value)) parsed.rarity = value;
        break;
      case 'floor':
        if (isOneOf(FLOORS, value)) parsed.floor = value;
        break;
      default:
        break;
    }
  }
  return parsed;
}
