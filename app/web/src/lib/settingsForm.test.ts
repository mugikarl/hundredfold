import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@drop-planner/shared';
import { fromForm, isDirty, toForm, validateSettings, weightTotal } from './settingsForm';

describe('settings form', () => {
  it('round-trips saved settings and starts clean', () => {
    const form = toForm(DEFAULT_SETTINGS);
    expect(fromForm(form)).toEqual(DEFAULT_SETTINGS);
    expect(validateSettings(form)).toEqual({});
    expect(isDirty(form, DEFAULT_SETTINGS)).toBe(false);
  });

  it('totals the weights as typed and requires exactly 100', () => {
    const form = toForm(DEFAULT_SETTINGS);
    form.weights.velocity = '35';
    expect(weightTotal(form)).toBe(110);
    expect(validateSettings(form)['weights.total']).toBe('Weights must add up to 100');
    expect(isDirty(form, DEFAULT_SETTINGS)).toBe(true);
  });

  it('reports blank, fractional and out-of-range values on their field', () => {
    const form = toForm(DEFAULT_SETTINGS);
    form.weights.preorder = '';
    form.setSize = '9';
    form.lowStockPct = '12.5';
    const errors = validateSettings(form);
    expect(errors['weights.preorder']).toBe('Enter a whole number');
    expect(errors.setSize).toBe('Use 6 or less');
    expect(errors.lowStockPct).toBe('Enter a whole number');
    expect(weightTotal(form)).toBe(85);
  });
});
