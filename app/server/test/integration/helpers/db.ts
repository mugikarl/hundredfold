import { sql } from 'drizzle-orm';
import { getDb, schema } from '../../../src/db/client';
import { TEST_SCOPES } from './app';

/** Deletes all rows between tests (cascades from shops clear nearly everything). */
export async function resetData(): Promise<void> {
  const db = getDb();
  await db.delete(schema.shops);
  await db.delete(schema.processedWebhooks);
  await db.delete(schema.sessions);
}

let counter = 0;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Inserts an installed shop and returns its id. It holds a (placeholder) expiring token
 * pair, as a real install does; tests never reach Shopify with it.
 */
export async function createShop(domain?: string, scopes = TEST_SCOPES): Promise<number> {
  const db = getDb();
  const shopDomain = domain ?? `test-shop-${++counter}-${Date.now()}.myshopify.com`;
  const [row] = await db
    .insert(schema.shops)
    .values({
      shopDomain,
      accessTokenEnc: 'v1:test-access-token',
      accessTokenExpiresAt: new Date(Date.now() + DAY_MS),
      refreshTokenEnc: 'v1:test-refresh-token',
      refreshTokenExpiresAt: new Date(Date.now() + 90 * DAY_MS),
      scopes,
      installedAt: new Date(),
    })
    .$returningId();
  if (!row) throw new Error('shop insert failed');
  return row.id;
}

/** A product + one variant, returning both ids. */
export async function createVariant(
  shopId: number,
  overrides: Partial<typeof schema.products.$inferInsert> = {},
): Promise<{ productId: number; variantId: number }> {
  const db = getDb();
  const n = ++counter;
  const [product] = await db
    .insert(schema.products)
    .values({
      shopId,
      shopifyProductId: `gid://shopify/Product/${n}`,
      title: `Product ${n}`,
      handle: `product-${n}`,
      tagsRaw: '',
      ...overrides,
    })
    .$returningId();
  if (!product) throw new Error('product insert failed');
  const [variant] = await db
    .insert(schema.variants)
    .values({
      shopId,
      productId: product.id,
      shopifyVariantId: `gid://shopify/ProductVariant/${n}`,
      title: 'Default Title',
      availableQty: 25,
    })
    .$returningId();
  if (!variant) throw new Error('variant insert failed');
  return { productId: product.id, variantId: variant.id };
}

export async function countRows(table: keyof typeof tables): Promise<number> {
  const [rows] = await getDb().execute<{ n: number }>(
    sql`SELECT COUNT(*) AS n FROM ${sql.identifier(tables[table])}`,
  );
  return Number((rows as unknown as { n: number }[])[0]?.n ?? 0);
}

const tables = {
  products: 'products',
  variants: 'variants',
  drops: 'drops',
  dropItems: 'drop_items',
  alerts: 'alerts',
  activity: 'activity_log',
  settings: 'shop_settings',
  sales: 'sales_events',
} as const;
