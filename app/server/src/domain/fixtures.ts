import type { HeroClass, Slot } from '@drop-planner/shared';
import type { SetProductInput } from './setHealth';

/**
 * The real Hundredfold class products (handles and slots from products.csv), used by the
 * domain tests. Stock values are set per test.
 */
export const CLASS_PRODUCTS: readonly [HeroClass, Slot, string, string][] = [
  ['vanguard', 'body', 'vanguard-guild-hoodie', 'Vanguard Guild Hoodie'],
  ['vanguard', 'head', 'vanguard-bulwark-beanie', 'Vanguard Bulwark Beanie'],
  ['vanguard', 'weapon', 'oathsword-keycap-set', 'Oathsword Keycap Set'],
  ['vanguard', 'companion', 'ironjaw-plush', 'Ironjaw Plush'],
  ['vanguard', 'cloak', 'forgeguard-cape', 'Forgeguard Cape'],
  ['vanguard', 'trinket', 'anvil-oath-keychain', 'Anvil Oath Keychain'],
  ['arcanist', 'body', 'arcanist-sigil-tee', 'Arcanist Sigil Tee'],
  ['arcanist', 'weapon', 'drowned-index-deskmat', 'Drowned Index Deskmat'],
  ['arcanist', 'cloak', 'starweave-cloak', 'Starweave Cloak'],
  ['arcanist', 'trinket', 'inkwisp-pin-set', 'Inkwisp Pin Set'],
  ['arcanist', 'head', 'drowned-scholar-bucket-hat', 'Drowned Scholar Bucket Hat'],
  ['arcanist', 'companion', 'bookmoth-plush', 'Bookmoth Plush'],
  ['warden', 'body', 'warden-ranger-hoodie', 'Warden Ranger Hoodie'],
  ['warden', 'head', 'warden-fletcher-cap', 'Warden Fletcher Cap'],
  ['warden', 'weapon', 'longbow-pin-set', 'Longbow Pin Set'],
  ['warden', 'companion', 'thornback-stag-plush', 'Thornback Stag Plush'],
  ['warden', 'cloak', 'mossweave-field-cloak', 'Mossweave Field Cloak'],
  ['warden', 'trinket', 'waymark-compass-pendant', 'Waymark Compass Pendant'],
  ['chaplain', 'companion', 'pip-plush', 'Pip Plush'],
  ['chaplain', 'weapon', 'chaplain-replica-lantern', 'Chaplain Replica Lantern'],
  ['chaplain', 'cloak', 'vigil-cloak', 'Vigil Cloak'],
  ['chaplain', 'body', 'chaplain-hymnal-tee', 'Chaplain Hymnal Tee'],
  ['chaplain', 'head', 'candlehood-beanie', 'Candlehood Beanie'],
  ['chaplain', 'trinket', 'vigil-bead-bracelet', 'Vigil Bead Bracelet'],
];

/** Guild-wide products: no class tag. Two of them even carry a slot tag. */
export const GUILD_WIDE: readonly [Slot | null, string, string][] = [
  [null, 'hundredfold-ost-vinyl', 'Hundredfold OST Vinyl'],
  [null, 'spire-ascendant-art-book', 'Spire Ascendant Art Book'],
  [null, 'frostcrown-wyrm-plush', 'Frostcrown Wyrm Plush'],
  ['trinket', 'sealed-summit-cache', 'Sealed Summit Cache'],
  ['trinket', 'golden-stair-pin', 'Golden Stair Pin'],
];

/** Full catalog at `available` units each, with per-handle overrides. */
export function catalog(
  available: number,
  overrides: Record<string, number> = {},
): SetProductInput[] {
  let id = 0;
  const classRows = CLASS_PRODUCTS.map(([heroClass, slot, handle, title]) => ({
    id: ++id,
    title,
    handle,
    heroClass,
    slot,
    available: overrides[handle] ?? available,
  }));
  const guildRows = GUILD_WIDE.map(([slot, handle, title]) => ({
    id: ++id,
    title,
    handle,
    heroClass: null,
    slot,
    available: overrides[handle] ?? available,
  }));
  return [...classRows, ...guildRows];
}
