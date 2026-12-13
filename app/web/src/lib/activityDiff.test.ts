import { describe, expect, it } from 'vitest';
import { describeDiff, fieldLabel, formatValue, hasDiff } from './activityDiff';

describe('describeDiff', () => {
  it('turns a drop edit into field rows and item changes', () => {
    const result = describeDiff({
      before: { name: 'Old', floor: 'forge' },
      after: {
        name: 'New',
        floor: null,
        items: {
          added: ['Warden Fletcher Cap'],
          removed: [],
          changed: [
            {
              label: 'Vanguard Guild Hoodie / M',
              before: { stockCap: 30, preorderEnabled: false },
              after: { stockCap: 40, preorderEnabled: true },
            },
          ],
        },
      },
    });
    expect(result.rows).toEqual([
      { field: 'Name', before: 'Old', after: 'New' },
      { field: 'Floor', before: 'Ashen Forge', after: '—' },
    ]);
    expect(result.items?.added).toEqual(['Warden Fletcher Cap']);
    expect(result.items?.changed[0]?.rows).toEqual([
      { field: 'Stock cap', before: '30', after: '40' },
      { field: 'Preorders', before: 'Off', after: 'On' },
    ]);
  });

  it('labels flattened settings weights and unknown keys', () => {
    expect(fieldLabel('weights.setPull')).toBe('Weight: Set pull');
    expect(fieldLabel('somethingNew')).toBe('Something new');
  });

  it('formats statuses, dates and empties', () => {
    expect(formatValue('status', 'live')).toBe('Live');
    expect(formatValue('notes', '')).toBe('—');
    expect(formatValue('launchAt', '2026-12-22T10:00:00.000Z')).not.toContain('T10');
  });

  it('knows when there is nothing to show', () => {
    expect(hasDiff(null)).toBe(false);
    expect(hasDiff({ before: null, after: { units: 2 } })).toBe(true);
  });
});
