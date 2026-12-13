import { describe, expect, it } from 'vitest';
import {
  activityFiltersFromSearch,
  apiParamsFromActivityFilters,
  hasActiveActivityFilters,
  searchFromActivityFilters,
} from './activityFilters';

describe('activity filters', () => {
  it('round-trips valid values through the URL', () => {
    const search = new URLSearchParams(
      'actor=staff&entityType=drop&entityId=6&action=drop.updated&from=2026-12-01',
    );
    const filters = activityFiltersFromSearch(search);
    expect(filters).toEqual({
      actor: 'staff',
      entityType: 'drop',
      entityId: '6',
      action: 'drop.updated',
      from: '2026-12-01',
      to: null,
    });
    expect(searchFromActivityFilters(filters).toString()).toBe(search.toString());
  });

  it('drops invalid values and an id without its type', () => {
    const filters = activityFiltersFromSearch(
      new URLSearchParams('actor=robot&entityId=6&action=DROP;x&from=yesterday'),
    );
    expect(hasActiveActivityFilters(filters)).toBe(false);
  });

  it('sends whole local days to the API', () => {
    const params = apiParamsFromActivityFilters({
      actor: null,
      entityType: null,
      entityId: null,
      action: null,
      from: '2026-12-01',
      to: '2026-12-01',
    });
    expect(Date.parse(params.to!) - Date.parse(params.from!)).toBe(86_399_999);
  });
});
