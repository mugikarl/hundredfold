import { and, eq, type SQL } from 'drizzle-orm';
import type { MySqlColumn, MySqlTable } from 'drizzle-orm/mysql-core';

/** Any table that belongs to a tenant. */
export type ShopOwnedTable = MySqlTable & { shopId: MySqlColumn };

/**
 * `WHERE shop_id = ? AND …conditions`. Every repository read, update and delete builds its
 * filter with this, so the tenant condition cannot be left out by accident.
 */
export function shopWhere(
  table: ShopOwnedTable,
  shopId: number,
  ...conditions: (SQL | undefined)[]
): SQL {
  const scoped = and(eq(table.shopId, shopId), ...conditions);
  if (!scoped) throw new Error('unreachable: and() with a shop condition is never empty');
  return scoped;
}
