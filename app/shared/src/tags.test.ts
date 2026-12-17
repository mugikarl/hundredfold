import { describe, expect, it } from 'vitest';
import { parseTags } from './tags';

describe('parseTags', () => {
  it('parses the catalog tag string', () => {
    expect(parseTags('class:vanguard, slot:body, rarity:rare, floor:forge')).toEqual({
      heroClass: 'vanguard',
      slot: 'body',
      rarity: 'rare',
      floor: 'forge',
    });
  });

  it('treats a product without class: as Guild-wide', () => {
    expect(parseTags(['slot:trinket', 'rarity:legendary', 'floor:summit']).heroClass).toBeNull();
  });

  it('ignores unknown values, other tags and case/spacing noise', () => {
    expect(parseTags([' Class: Warden ', 'class:paladin', 'sale', 'floor:moon'])).toEqual({
      heroClass: 'warden',
      slot: null,
      rarity: null,
      floor: null,
    });
  });

  it('keeps the last valid value when a prefix repeats, as the theme does', () => {
    expect(parseTags('class:arcanist, class:chaplain, class:paladin').heroClass).toBe('chaplain');
  });
});
