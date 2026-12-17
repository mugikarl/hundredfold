import { describe, expect, it } from 'vitest';
import {
  compareSetBonus,
  readThemeSetBonus,
  recogniseSetBonusDiscounts,
  setBonusAlert,
  type AutomaticDiscountInput,
} from './setBonus';

const SCHEMA = JSON.stringify([
  { name: 'theme_info' },
  {
    name: 'Set bonus',
    settings: [
      { type: 'range', id: 'set_bonus_threshold', default: 4 },
      { type: 'range', id: 'set_bonus_percent', default: 15 },
    ],
  },
]);
const HEADER = '/*\n * IMPORTANT: The contents of this file are auto-generated.\n */\n';
const NOW = new Date('2026-12-14T00:00:00Z');

const discount = (
  title: string,
  patch: Partial<AutomaticDiscountInput> = {},
): AutomaticDiscountInput => ({
  title,
  minQuantity: 4,
  percentage: 0.15,
  collectionTitles: [],
  collectionHandles: [`class-${title.split(' ')[0]!.toLowerCase()}`],
  ...patch,
});
const FOUR = ['Vanguard', 'Arcanist', 'Warden', 'Chaplain'].map((c) => discount(`${c} set bonus`));
const THEME = {
  name: 'Hundredfold',
  pieces: 4,
  percent: 15,
  collectionPrefix: 'class-',
  fromDefaults: false,
};

describe('readThemeSetBonus', () => {
  it('reads saved values under the comment header', () => {
    const data = `${HEADER}${JSON.stringify({ current: { set_bonus_threshold: 5, set_bonus_percent: 20 } })}`;
    expect(readThemeSetBonus(data, SCHEMA)).toEqual({
      pieces: 5,
      percent: 20,
      collectionPrefix: 'class-',
      fromDefaults: false,
    });
  });

  it('falls back to schema defaults and follows a named preset', () => {
    const preset = JSON.stringify({ current: 'Default', presets: { Default: {} } });
    expect(readThemeSetBonus(preset, SCHEMA)).toEqual({
      pieces: 4,
      percent: 15,
      collectionPrefix: 'class-',
      fromDefaults: true,
    });
  });

  it('returns null for a theme without the setting', () => {
    expect(readThemeSetBonus('{"current":{}}', '[]')).toBeNull();
  });
});

describe('recogniseSetBonusDiscounts', () => {
  it('keeps percentage-off, minimum-quantity discounts that name a class or set', () => {
    const found = recogniseSetBonusDiscounts([
      discount('Set bonus: Vanguard'),
      discount('Armory bonus', { collectionTitles: ['Warden collection'] }),
      discount('Full set 15%'),
      discount('Buy 2, save 10%', { minQuantity: 2, percentage: 0.1 }),
      discount('Chaplain over ₱2,000', { minQuantity: null }),
    ]);
    expect(found.map((d) => [d.title, d.heroClass, d.percent])).toEqual([
      ['Set bonus: Vanguard', 'vanguard', 15],
      ['Armory bonus', 'warden', 15],
      ['Full set 15%', null, 15],
    ]);
  });
});

describe('compareSetBonus', () => {
  const run = (discounts: AutomaticDiscountInput[], appSetSize = 4, theme = THEME) =>
    compareSetBonus({
      theme,
      discounts: recogniseSetBonusDiscounts(discounts),
      appSetSize,
      now: NOW,
    });

  it('is in sync when all three agree', () => {
    const check = run(FOUR);
    expect(check.state).toBe('in_sync');
    expect(setBonusAlert(check)).toBeNull();
  });

  it('names the class whose discount is missing', () => {
    const check = run(FOUR.slice(0, 3));
    expect(check.issues).toHaveLength(1);
    expect(check.issues[0]?.severity).toBe('critical');
    expect(check.issues[0]?.message).toContain('for Chaplain');
    expect(setBonusAlert(check)?.severity).toBe('critical');
  });

  it('flags a discount whose quantity or percent differs from the theme', () => {
    const check = run([
      ...FOUR.slice(0, 3),
      discount('Chaplain set bonus', { minQuantity: 3, percentage: 0.1 }),
    ]);
    expect(check.issues.map((i) => i.message)).toEqual([
      expect.stringContaining('needs 3 items'),
      expect.stringContaining('takes 10% off'),
    ]);
  });

  it('warns when only Drop Planner’s set size is off', () => {
    const check = run(FOUR, 5);
    expect(check.state).toBe('drift');
    expect(setBonusAlert(check)).toEqual(
      expect.objectContaining({ type: 'SET_BONUS_DRIFT', severity: 'warning' }),
    );
  });

  it('is critical when no set-bonus discount exists', () => {
    expect(run([]).issues[0]?.message).toContain('No active set-bonus discount');
  });

  it('cannot compare without the theme setting', () => {
    const check = compareSetBonus({ theme: null, discounts: [], appSetSize: 4, now: NOW });
    expect(check.state).toBe('unavailable');
    expect(setBonusAlert(check)).toBeNull();
  });
});
