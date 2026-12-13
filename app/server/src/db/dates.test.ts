import { describe, expect, it } from 'vitest';
import { fromDbDate, fromDbDateOrNull } from './dates';

describe('fromDbDate', () => {
  it('reads a MySQL DATETIME string as UTC, whatever the host timezone', () => {
    expect(fromDbDate('2026-12-14 06:44:58').toISOString()).toBe('2026-12-14T06:44:58.000Z');
    expect(fromDbDate('2026-12-14 06:44:58.123').toISOString()).toBe('2026-12-14T06:44:58.123Z');
  });

  it('keeps explicit offsets and Date objects as they are', () => {
    expect(fromDbDate('2026-12-14T06:44:58+08:00').toISOString()).toBe('2026-12-13T22:44:58.000Z');
    const date = new Date('2026-12-14T00:00:00Z');
    expect(fromDbDate(date)).toBe(date);
  });

  it('maps null and rejects anything else', () => {
    expect(fromDbDateOrNull(null)).toBeNull();
    expect(() => fromDbDate(42)).toThrow(TypeError);
  });
});
