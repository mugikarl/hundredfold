/**
 * Enumerations that mirror the Hundredfold catalog's tag scheme
 * (`class:*`, `slot:*`, `rarity:*`, `floor:*`) and the app's own state machines.
 * Kept as `as const` tuples so they feed zod enums, Drizzle mysqlEnum and UI labels.
 */

export const HERO_CLASSES = ['vanguard', 'arcanist', 'warden', 'chaplain'] as const;
export type HeroClass = (typeof HERO_CLASSES)[number];

/** Order matches the theme's Armory equip screen. */
export const SLOTS = ['head', 'body', 'cloak', 'weapon', 'trinket', 'companion'] as const;
export type Slot = (typeof SLOTS)[number];

export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
export type Rarity = (typeof RARITIES)[number];

/** Spire floor tiers, lowest to highest. */
export const FLOORS = ['verdant', 'archive', 'forge', 'frost', 'summit'] as const;
export type Floor = (typeof FLOORS)[number];

export const TIERS = ['hot', 'watch', 'steady', 'cold'] as const;
export type Tier = (typeof TIERS)[number];

export const DROP_STATUSES = ['draft', 'scheduled', 'live', 'ended', 'cancelled'] as const;
export type DropStatus = (typeof DROP_STATUSES)[number];

export const ALERT_TYPES = [
  'SELLOUT_RISK',
  'UNDERPERFORMING',
  'LOW_STOCK',
  'PREORDER_CAP_NEAR',
  'SET_AT_RISK',
  'SET_BROKEN',
  'SET_BONUS_DRIFT',
] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

/** Ordered most to least severe; the index doubles as a sort key. */
export const ALERT_SEVERITIES = ['critical', 'warning', 'info'] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export const ALERT_STATUSES = ['open', 'acknowledged', 'resolved'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

export const ACTOR_TYPES = ['staff', 'webhook', 'system'] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

export const SET_HEALTH_STATUSES = ['healthy', 'at_risk', 'broken'] as const;
export type SetHealthStatus = (typeof SET_HEALTH_STATUSES)[number];

/** Per-slot stock state inside a class set. `missing` = no product carries this slot. */
export const SLOT_STATES = ['ok', 'low', 'out', 'missing'] as const;
export type SlotState = (typeof SLOT_STATES)[number];

export const FACTOR_KEYS = ['sellThrough', 'velocity', 'preorder', 'proximity', 'setPull'] as const;
export type FactorKey = (typeof FACTOR_KEYS)[number];

export const CLASS_LABELS: Record<HeroClass, string> = {
  vanguard: 'Vanguard',
  arcanist: 'Arcanist',
  warden: 'Warden',
  chaplain: 'Chaplain',
};

export const SLOT_LABELS: Record<Slot, string> = {
  head: 'Head',
  body: 'Body',
  cloak: 'Cloak',
  weapon: 'Weapon',
  trinket: 'Trinket',
  companion: 'Companion',
};

export const RARITY_LABELS: Record<Rarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
};

export const FLOOR_LABELS: Record<Floor, string> = {
  verdant: 'Verdant Halls',
  archive: 'Sunken Archive',
  forge: 'Ashen Forge',
  frost: 'Frostcrown',
  summit: 'Summit',
};

export const TIER_LABELS: Record<Tier, string> = {
  hot: 'Hot',
  watch: 'Watch',
  steady: 'Steady',
  cold: 'Cold',
};

/** Lower bound (inclusive) of each tier on the 0–100 score. */
export const TIER_THRESHOLDS = { hot: 75, watch: 50, steady: 25 } as const;

export function tierForScore(score: number): Tier {
  if (score >= TIER_THRESHOLDS.hot) return 'hot';
  if (score >= TIER_THRESHOLDS.watch) return 'watch';
  if (score >= TIER_THRESHOLDS.steady) return 'steady';
  return 'cold';
}

export const DROP_STATUS_LABELS: Record<DropStatus, string> = {
  draft: 'Draft',
  scheduled: 'Scheduled',
  live: 'Live',
  ended: 'Ended',
  cancelled: 'Cancelled',
};

export const FACTOR_LABELS: Record<FactorKey, string> = {
  sellThrough: 'Sell-through',
  velocity: 'Velocity',
  preorder: 'Preorder pressure',
  proximity: 'Event proximity',
  setPull: 'Set pull',
};

export const ALERT_TYPE_LABELS: Record<AlertType, string> = {
  SELLOUT_RISK: 'Sellout risk',
  UNDERPERFORMING: 'Underperforming',
  LOW_STOCK: 'Low stock',
  PREORDER_CAP_NEAR: 'Preorder cap near',
  SET_AT_RISK: 'Set at risk',
  SET_BROKEN: 'Set broken',
  SET_BONUS_DRIFT: 'Set bonus drift',
};

export function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}
