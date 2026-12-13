/**
 * DATETIME values from raw `db.execute(sql…)` queries.
 *
 * Drizzle's mysql2 driver has DATETIME columns come back as strings
 * ("2026-12-14 06:44:58") so its own column mappers can convert them. Typed
 * `select()` queries do that conversion; raw queries do not, and `new Date(string)`
 * reads that format as *local* time, which is wrong by the host's UTC offset
 * (8 hours on a Manila laptop). Every DATETIME is stored in UTC (client.ts), so parse
 * it as UTC here.
 */
export function fromDbDate(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === 'string') {
    const iso = value.includes('T') ? value : value.replace(' ', 'T');
    return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  }
  throw new TypeError(`Not a DATETIME value: ${String(value)}`);
}

export function fromDbDateOrNull(value: unknown): Date | null {
  return value === null || value === undefined ? null : fromDbDate(value);
}
