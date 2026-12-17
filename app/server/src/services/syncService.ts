import type { CatalogProduct, InventoryMode } from '../db/repositories/catalog';
import type { ShopRow } from '../db/shops';
import { moneyToNumber } from '../lib/adminApi';
import type { AppContext } from '../lib/context';

/**
 * Pulls products (with tags), variants and inventory from the Admin GraphQL API into
 * the snapshot tables. Snapshots rather than live queries: scoring runs every 15 minutes
 * over every drop item, and the dashboard must not depend on Shopify being reachable.
 * Webhooks (products/update, inventory_levels/update) keep the snapshot fresh between
 * syncs. See APP_DECISIONS.md, "Snapshots vs live queries".
 */
const PRODUCT_FIELDS = /* GraphQL */ `
  fragment SyncProduct on Product {
    id
    title
    handle
    tags
    status
    featuredMedia {
      preview {
        image {
          url
        }
      }
    }
    variants(first: 100) {
      nodes {
        id
        title
        sku
        price
        inventoryQuantity
        inventoryItem {
          id
        }
      }
    }
  }
`;

export const SYNC_PRODUCTS_QUERY = /* GraphQL */ `
  query SyncProducts($first: Int!, $after: String, $query: String) {
    products(first: $first, after: $after, query: $query) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        ...SyncProduct
      }
    }
  }
  ${PRODUCT_FIELDS}
`;

export interface GqlProduct {
  id: string;
  title: string;
  handle: string;
  tags: string[];
  status: string;
  featuredMedia: { preview: { image: { url: string } | null } | null } | null;
  variants: {
    nodes: {
      id: string;
      title: string;
      sku: string | null;
      price: string;
      inventoryQuantity: number | null;
      inventoryItem: { id: string };
    }[];
  };
}

export interface SyncProductsResponse {
  products: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: GqlProduct[];
  };
}

export function toCatalogProduct(p: GqlProduct): CatalogProduct {
  return {
    shopifyProductId: p.id,
    title: p.title,
    handle: p.handle,
    tags: p.tags,
    status: p.status,
    imageUrl: p.featuredMedia?.preview?.image?.url ?? null,
    variants: p.variants.nodes.map((v) => ({
      shopifyVariantId: v.id,
      inventoryItemId: v.inventoryItem.id,
      title: v.title,
      sku: v.sku,
      price: moneyToNumber(v.price),
      available: v.inventoryQuantity ?? 0,
    })),
  };
}

export interface SyncResult {
  products: number;
  variants: number;
  inventoryChanges: number;
  /** Products deleted locally because a full sync no longer found them in Shopify. */
  removed: number;
}

const PAGE_SIZE = 50;
const MAX_PAGES = 40; // 2,000 products: far above this catalog; guards against a cursor loop.

/**
 * `full`: the whole catalog, real stock replaces seeded stock (install, "Resync catalog").
 * `products`: only the given products, seeded stock kept (on drop create/update).
 */
export async function syncCatalog(
  ctx: AppContext,
  shop: Pick<ShopRow, 'id' | 'shopDomain'>,
  options: { mode: 'full' } | { mode: 'products'; productIds: readonly string[] },
): Promise<SyncResult> {
  if (options.mode === 'products' && options.productIds.length === 0) {
    return { products: 0, variants: 0, inventoryChanges: 0, removed: 0 };
  }
  const admin = await ctx.adminApi(shop.shopDomain);
  const search =
    options.mode === 'products'
      ? options.productIds.map((gid) => `id:${gid.split('/').pop() ?? ''}`).join(' OR ')
      : null;
  const inventory: InventoryMode = options.mode === 'full' ? 'replace' : 'respect-seed';

  const scope = ctx.scopeFor(shop.id);
  const now = ctx.now();
  const totals: SyncResult = { products: 0, variants: 0, inventoryChanges: 0, removed: 0 };
  let after: string | null = null;
  const seen: string[] = [];
  let complete = false;

  for (let page = 0; page < MAX_PAGES; page++) {
    const data: SyncProductsResponse = await admin.request<SyncProductsResponse>(
      SYNC_PRODUCTS_QUERY,
      {
        first: PAGE_SIZE,
        after,
        query: search,
      },
    );
    const result = await scope.catalog.upsertProducts(data.products.nodes.map(toCatalogProduct), {
      inventory,
      at: now,
    });
    totals.products += result.products;
    totals.variants += result.variants;
    totals.inventoryChanges += result.inventoryChanges.length;
    seen.push(...data.products.nodes.map((n) => n.id));
    if (!data.products.pageInfo.hasNextPage) {
      complete = true;
      break;
    }
    after = data.products.pageInfo.endCursor;
  }

  if (options.mode === 'full') {
    // Only a sync that saw every page may conclude a product is gone.
    if (complete) totals.removed = await scope.catalog.pruneProducts(seen);
    await ctx.shops.markSynced(shop.id, now);
  }
  await ctx.shops.markCatalogUpdated(shop.id, now);
  await scope.activity.record({
    actorType: 'system',
    actorId: 'sync',
    entityType: 'shop',
    entityId: shop.id,
    action: options.mode === 'full' ? 'catalog.synced' : 'catalog.products_synced',
    diff: { before: null, after: { ...totals } },
  });
  ctx.logger.info({ shop: shop.shopDomain, mode: options.mode, ...totals }, 'catalog synced');
  // A full sync can change any stock level: scores and set health follow straight away.
  if (options.mode === 'full') {
    await ctx.recomputeQueue.run(shop.id, 'sync', 'After a catalog sync');
  }
  return totals;
}
