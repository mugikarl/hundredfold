import { DROP_STATUSES, FLOORS, type DropStatus, type Floor } from '@drop-planner/shared';
import type { DropListParams } from './endpoints';

/**
 * Drops-list filters live in the URL (?status=live&floor=forge&q=…&page=2), so a
 * filtered view survives reloads, works with Back, and can be shared. These two
 * functions are the only translation between the URL and the API's query.
 *
 * Dates in the URL are plain days (2026-12-20) as the date fields produce them; the
 * API gets the start or end of that day in the viewer's time zone.
 */
export interface DropFilters {
  status: DropStatus | null;
  floor: Floor | null;
  q: string;
  from: string | null;
  to: string | null;
  page: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const oneOf = <T extends string>(values: readonly T[], value: string | null): T | null =>
  value !== null && (values as readonly string[]).includes(value) ? (value as T) : null;

export function filtersFromSearch(search: URLSearchParams): DropFilters {
  const day = (key: string) => {
    const value = search.get(key);
    return value && DAY.test(value) ? value : null;
  };
  const page = Number(search.get('page'));
  return {
    status: oneOf(DROP_STATUSES, search.get('status')),
    floor: oneOf(FLOORS, search.get('floor')),
    q: (search.get('q') ?? '').trim().slice(0, 120),
    from: day('from'),
    to: day('to'),
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/** Only non-default values appear, so the plain list has a plain URL. */
export function searchFromFilters(filters: DropFilters): URLSearchParams {
  const search = new URLSearchParams();
  if (filters.q) search.set('q', filters.q);
  if (filters.status) search.set('status', filters.status);
  if (filters.floor) search.set('floor', filters.floor);
  if (filters.from) search.set('from', filters.from);
  if (filters.to) search.set('to', filters.to);
  if (filters.page > 1) search.set('page', String(filters.page));
  return search;
}

export function hasActiveFilters(filters: DropFilters): boolean {
  return Boolean(filters.q || filters.status || filters.floor || filters.from || filters.to);
}

/** A plain day (2026-12-20) as the start or end of that day in the viewer's time zone. */
export function dayToIso(day: string, endOfDay: boolean): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const date = endOfDay ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d);
  return date.toISOString();
}

export function apiParamsFromFilters(filters: DropFilters): DropListParams {
  return {
    ...(filters.q ? { q: filters.q } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.floor ? { floor: filters.floor } : {}),
    ...(filters.from ? { from: dayToIso(filters.from, false) } : {}),
    ...(filters.to ? { to: dayToIso(filters.to, true) } : {}),
    page: filters.page,
  };
}
