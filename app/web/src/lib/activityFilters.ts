import { ACTOR_TYPES, ENTITY_TYPES, type ActorType, type EntityType } from '@drop-planner/shared';
import type { ActivityParams } from './endpoints';
import { dayToIso } from './dropFilters';

/**
 * Activity filters live in the URL like the drops list (?actor=staff&entityType=drop
 * &entityId=6&from=…), so the drop page can link straight to its own history.
 */
export interface ActivityFilters {
  actor: ActorType | null;
  entityType: EntityType | null;
  entityId: string | null;
  action: string | null;
  from: string | null;
  to: string | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ACTION = /^[a-z_]+(\.[a-z_]+)*$/;
const oneOf = <T extends string>(values: readonly T[], value: string | null): T | null =>
  value !== null && (values as readonly string[]).includes(value) ? (value as T) : null;

export function activityFiltersFromSearch(search: URLSearchParams): ActivityFilters {
  const day = (key: string) => {
    const value = search.get(key);
    return value && DAY.test(value) ? value : null;
  };
  const entityType = oneOf(ENTITY_TYPES, search.get('entityType'));
  const entityId = search.get('entityId');
  const action = search.get('action');
  return {
    actor: oneOf(ACTOR_TYPES, search.get('actor')),
    entityType,
    // An id means nothing without its type.
    entityId: entityType && entityId && /^[\w-]{1,64}$/.test(entityId) ? entityId : null,
    action: action && ACTION.test(action) && action.length <= 64 ? action : null,
    from: day('from'),
    to: day('to'),
  };
}

export function searchFromActivityFilters(filters: ActivityFilters): URLSearchParams {
  const search = new URLSearchParams();
  for (const key of ['actor', 'entityType', 'entityId', 'action', 'from', 'to'] as const) {
    const value = filters[key];
    if (value) search.set(key, value);
  }
  return search;
}

export function hasActiveActivityFilters(filters: ActivityFilters): boolean {
  return Object.values(filters).some(Boolean);
}

export function apiParamsFromActivityFilters(
  filters: ActivityFilters,
): Omit<ActivityParams, 'cursor'> {
  return {
    ...(filters.actor ? { actor: filters.actor } : {}),
    ...(filters.entityType ? { entityType: filters.entityType } : {}),
    ...(filters.entityId ? { entityId: filters.entityId } : {}),
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.from ? { from: dayToIso(filters.from, false) } : {}),
    ...(filters.to ? { to: dayToIso(filters.to, true) } : {}),
  };
}
