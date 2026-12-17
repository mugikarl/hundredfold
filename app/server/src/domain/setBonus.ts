import {
  CLASS_LABELS,
  HERO_CLASSES,
  type HeroClass,
  type SetBonusCheck,
  type SetBonusDiscount,
  type SetBonusIssue,
} from '@drop-planner/shared';
import type { DesiredAlert } from './alertRules';

/**
 * The class set bonus lives in three places that must agree (see the theme's
 * docs/TODO.md): Theme settings → Set bonus (what the Armory and cart promise), four
 * automatic discounts in admin (what checkout charges), and Drop Planner's own set size
 * (what set health measures). This module parses the theme setting, recognises the
 * discounts, and compares all three. Pure: the service does the fetching.
 */

export const THEME_PIECES_KEY = 'set_bonus_threshold';
export const THEME_PERCENT_KEY = 'set_bonus_percent';
export const THEME_PREFIX_KEY = 'class_collection_prefix';
const DEFAULT_PREFIX = 'class-';

export interface ThemeSetBonus {
  pieces: number;
  percent: number;
  /** The theme's set for a class is the collection with handle `<prefix><class>`. */
  collectionPrefix: string;
  /** True when the merchant never changed the setting and the schema default applies. */
  fromDefaults: boolean;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Shopify writes a comment header above settings_data.json; JSON.parse can't read it. */
function parseThemeJson(text: string): unknown {
  const start = text.indexOf('{');
  const startArray = text.indexOf('[');
  const first = [start, startArray].filter((i) => i >= 0).sort((a, b) => a - b)[0];
  if (first === undefined) throw new Error('not JSON');
  return JSON.parse(text.slice(first));
}

function schemaDefaults(schemaText: string): Json {
  const schema = parseThemeJson(schemaText);
  const defaults: Json = {};
  if (!Array.isArray(schema)) return defaults;
  for (const group of schema) {
    if (!isObject(group) || !Array.isArray(group.settings)) continue;
    for (const setting of group.settings) {
      if (isObject(setting) && typeof setting.id === 'string' && 'default' in setting) {
        defaults[setting.id] = setting.default;
      }
    }
  }
  return defaults;
}

/**
 * The set bonus as the theme applies it: the saved value from settings_data.json
 * (`current` is an object, or the name of a preset), else the schema default. Null when
 * the theme has no such setting at all (a different theme is live).
 */
export function readThemeSetBonus(
  settingsDataText: string,
  schemaText: string,
): ThemeSetBonus | null {
  const defaults = schemaDefaults(schemaText);
  const data = parseThemeJson(settingsDataText);
  let current: Json = {};
  if (isObject(data)) {
    if (isObject(data.current)) current = data.current;
    else if (typeof data.current === 'string' && isObject(data.presets)) {
      const preset = data.presets[data.current];
      if (isObject(preset)) current = preset;
    }
  }
  const pick = (key: string) => {
    const saved = current[key];
    if (typeof saved === 'number') return { value: saved, fromDefault: false };
    const fallback = defaults[key];
    return typeof fallback === 'number' ? { value: fallback, fromDefault: true } : null;
  };
  const pieces = pick(THEME_PIECES_KEY);
  const percent = pick(THEME_PERCENT_KEY);
  if (!pieces || !percent) return null;
  const prefix = current[THEME_PREFIX_KEY] ?? defaults[THEME_PREFIX_KEY];
  return {
    pieces: pieces.value,
    percent: percent.value,
    collectionPrefix: typeof prefix === 'string' ? prefix : DEFAULT_PREFIX,
    fromDefaults: pieces.fromDefault && percent.fromDefault,
  };
}

/** An active automatic basic discount as the Admin API describes it. */
export interface AutomaticDiscountInput {
  title: string;
  /** null when the minimum is a subtotal or there is none. */
  minQuantity: number | null;
  /** As returned: 0–1 (0.15). A value above 1 is read as already in percent. */
  percentage: number | null;
  collectionTitles: string[];
  collectionHandles: string[];
}

const SET_WORD = /\bsets?\b/i;

function classNamed(text: string): HeroClass | null {
  const lower = text.toLowerCase();
  return HERO_CLASSES.find((c) => lower.includes(CLASS_LABELS[c].toLowerCase())) ?? null;
}

/**
 * A discount is a class set bonus when it has the set bonus's shape (percentage off,
 * minimum item quantity) and says so: its title or collections name a class or "set".
 * The name test keeps an unrelated "buy 2, save 10%" from being read as drift.
 * A targeted class collection (by the theme's handle) decides the class over any name.
 */
export function recogniseSetBonusDiscounts(
  discounts: readonly AutomaticDiscountInput[],
  collectionPrefix: string = DEFAULT_PREFIX,
): SetBonusDiscount[] {
  return discounts.flatMap((d): SetBonusDiscount[] => {
    if (d.minQuantity === null || d.percentage === null) return [];
    const texts = [d.title, ...d.collectionTitles];
    const targeted = HERO_CLASSES.find((c) =>
      d.collectionHandles.includes(`${collectionPrefix}${c}`),
    );
    const heroClass = targeted ?? texts.map(classNamed).find((c) => c !== null) ?? null;
    if (heroClass === null && !texts.some((t) => SET_WORD.test(t))) return [];
    const percent = d.percentage <= 1 ? Math.round(d.percentage * 1000) / 10 : d.percentage;
    return [
      {
        title: d.title,
        minQuantity: d.minQuantity,
        percent,
        heroClass,
        collectionHandles: d.collectionHandles,
      },
    ];
  });
}

export function compareSetBonus(input: {
  theme: (ThemeSetBonus & { name: string }) | null;
  discounts: SetBonusDiscount[];
  appSetSize: number;
  now: Date;
}): SetBonusCheck {
  const base = {
    checkedAt: input.now.toISOString(),
    discounts: input.discounts,
    appSetSize: input.appSetSize,
  };
  if (!input.theme) {
    return {
      ...base,
      state: 'unavailable',
      reason: 'The live theme has no Set bonus settings, so there is nothing to compare against.',
      theme: null,
      issues: [],
    };
  }
  const { pieces, percent } = input.theme;
  const promise = `${pieces} pieces for ${percent}% off`;
  const issues: SetBonusIssue[] = [];

  if (input.discounts.length === 0) {
    issues.push({
      severity: 'critical',
      message: `No active set-bonus discount found. The Set Builder promises ${promise}, but checkout won’t apply it.`,
    });
  } else {
    const named = input.discounts.every((d) => d.heroClass !== null);
    if (named) {
      const missing = HERO_CLASSES.filter((c) => !input.discounts.some((d) => d.heroClass === c));
      if (missing.length > 0) {
        issues.push({
          severity: 'critical',
          message: `No active set-bonus discount for ${missing.map((c) => CLASS_LABELS[c]).join(', ')}. Those sets won’t get ${percent}% off at checkout.`,
        });
      }
    } else if (input.discounts.length < HERO_CLASSES.length) {
      issues.push({
        severity: 'critical',
        message: `Only ${input.discounts.length} of ${HERO_CLASSES.length} set-bonus discounts are active, so some classes won’t get ${percent}% off at checkout.`,
      });
    }
    for (const d of input.discounts) {
      const handle = d.heroClass && `${input.theme.collectionPrefix}${d.heroClass}`;
      if (handle && !d.collectionHandles.includes(handle)) {
        issues.push({
          severity: 'critical',
          message: `“${d.title}” doesn’t apply to the “${handle}” collection, which the theme counts as that set.`,
        });
      }
      if (d.minQuantity !== pieces) {
        issues.push({
          severity: 'critical',
          message: `“${d.title}” needs ${d.minQuantity} items, but the theme promises the bonus at ${pieces}.`,
        });
      }
      if (d.percent !== percent) {
        issues.push({
          severity: 'critical',
          message: `“${d.title}” takes ${d.percent}% off, but the theme promises ${percent}%.`,
        });
      }
    }
  }
  if (input.appSetSize !== pieces) {
    issues.push({
      severity: 'warning',
      message: `Drop Planner measures sets of ${input.appSetSize}, but the theme’s set bonus is ${pieces} pieces. Change Set bonus size in Settings.`,
    });
  }

  return {
    ...base,
    state: issues.length > 0 ? 'drift' : 'in_sync',
    reason: null,
    theme: input.theme,
    issues,
  };
}

export const SET_BONUS_DEDUPE_KEY = 'SET_BONUS_DRIFT';

/** One shop-wide alert while anything disagrees, worded with every issue. */
export function setBonusAlert(check: SetBonusCheck): DesiredAlert | null {
  if (check.state !== 'drift') return null;
  return {
    type: 'SET_BONUS_DRIFT',
    severity: check.issues.some((i) => i.severity === 'critical') ? 'critical' : 'warning',
    dedupeKey: SET_BONUS_DEDUPE_KEY,
    message: `Set bonus out of step: ${check.issues.map((i) => i.message).join(' ')}`,
    subject: 'Set bonus drift',
    dropId: null,
    variantId: null,
    heroClass: null,
  };
}
