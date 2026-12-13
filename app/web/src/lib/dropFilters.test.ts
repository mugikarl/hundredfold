import { describe, expect, it } from 'vitest';
import {
  apiParamsFromFilters,
  filtersFromSearch,
  hasActiveFilters,
  searchFromFilters,
} from './dropFilters';

describe('filtersFromSearch', () => {
  it('reads valid values', () => {
    const f = filtersFromSearch(
      new URLSearchParams(
        'status=live&floor=forge&q=%20ash%20&from=2026-12-01&to=2026-12-31&page=3',
      ),
    );
    expect(f).toEqual({
      status: 'live',
      floor: 'forge',
      q: 'ash',
      from: '2026-12-01',
      to: '2026-12-31',
      page: 3,
    });
  });

  it('drops anything invalid instead of sending it to the API', () => {
    const f = filtersFromSearch(
      new URLSearchParams('status=bogus&floor=moon&from=yesterday&page=-2'),
    );
    expect(f).toEqual({ status: null, floor: null, q: '', from: null, to: null, page: 1 });
    expect(hasActiveFilters(f)).toBe(false);
  });
});

describe('searchFromFilters', () => {
  it('round-trips and leaves defaults out of the URL', () => {
    const search = new URLSearchParams('q=ash&status=draft&page=2');
    expect(searchFromFilters(filtersFromSearch(search)).toString()).toBe(
      'q=ash&status=draft&page=2',
    );
    expect(
      searchFromFilters({
        status: null,
        floor: null,
        q: '',
        from: null,
        to: null,
        page: 1,
      }).toString(),
    ).toBe('');
  });
});

describe('apiParamsFromFilters', () => {
  it('turns days into the start and end of that local day', () => {
    const params = apiParamsFromFilters(
      filtersFromSearch(new URLSearchParams('from=2026-12-01&to=2026-12-31')),
    );
    expect(new Date(params.from ?? '').getTime()).toBe(new Date(2026, 11, 1).getTime());
    expect(new Date(params.to ?? '').getTime()).toBe(
      new Date(2026, 11, 31, 23, 59, 59, 999).getTime(),
    );
    expect(params.page).toBe(1);
  });
});
