import { readFileSync } from 'node:fs';
import type { CatalogProduct } from '../../../src/db/repositories/catalog';
import type { AdminApi, AdminApiFactory } from '../../../src/lib/adminApi';
import { catalogFromCsv } from '../../../src/lib/catalogCsv';
import type { SetBonusQueryResult } from '../../../src/services/setBonusService';
import type { GqlProduct } from '../../../src/services/syncService';

/**
 * In-memory stand-in for the Admin GraphQL API, answering the operations the app sends
 * (matched by operation name). Backed by the real products.csv so tests see the real
 * catalog shape.
 */
export interface FakeAdmin {
  factory: AdminApiFactory;
  calls: { operation: string; variables: Record<string, unknown> }[];
  subscriptions: Map<string, { id: string; uri: string }>;
  products: GqlProduct[];
  /** Total available per inventory item gid; defaults to the product snapshot. */
  inventory: Map<string, number>;
  failWith?: Error;
  /** Topics Shopify refuses to subscribe, as it does orders/create without protected data access. */
  refusedTopics: Set<string>;
  /** Theme files and automatic discounts. Unset = the app lacks read_themes access. */
  setBonus?: SetBonusQueryResult;
  /** Locations each inventory item is stocked at. */
  locations: string[];
  /** What shop.plan.partnerDevelopment answers. */
  developmentStore: boolean;
  /** userErrors returned by inventorySetQuantities. */
  stockErrors: { message: string }[];
}

export function loadCsvCatalog(): CatalogProduct[] {
  return catalogFromCsv(
    readFileSync(new URL('../../../../../products.csv', import.meta.url), 'utf8'),
  );
}

export function toGqlProduct(p: CatalogProduct): GqlProduct {
  return {
    id: p.shopifyProductId,
    title: p.title,
    handle: p.handle,
    tags: [...p.tags],
    status: p.status,
    featuredMedia: p.imageUrl ? { preview: { image: { url: p.imageUrl } } } : null,
    variants: {
      nodes: p.variants.map((v) => ({
        id: v.shopifyVariantId,
        title: v.title,
        sku: v.sku,
        price: v.price.toFixed(2),
        inventoryQuantity: v.available,
        inventoryItem: { id: v.inventoryItemId ?? '' },
      })),
    },
  };
}

export function fakeAdmin(products: CatalogProduct[] = []): FakeAdmin {
  const fake: FakeAdmin = {
    calls: [],
    subscriptions: new Map(),
    refusedTopics: new Set(),
    products: products.map(toGqlProduct),
    inventory: new Map(),
    locations: ['gid://shopify/Location/1'],
    developmentStore: true,
    stockErrors: [],
    factory: () => Promise.resolve(api),
  };
  let subSeq = 0;

  const api: AdminApi = {
    request<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
      const operation = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? 'anonymous';
      fake.calls.push({ operation, variables });
      if (fake.failWith) return Promise.reject(fake.failWith);
      return Promise.resolve(answer(operation, variables) as T);
    },
  };

  function answer(operation: string, v: Record<string, unknown>): unknown {
    switch (operation) {
      case 'WebhookSubscriptions':
        return {
          webhookSubscriptions: {
            nodes: [...fake.subscriptions].map(([topic, s]) => ({ id: s.id, topic, uri: s.uri })),
          },
        };
      case 'CreateWebhook': {
        if (fake.refusedTopics.has(String(v.topic))) {
          return {
            webhookSubscriptionCreate: {
              webhookSubscription: null,
              userErrors: [{ message: 'This app is not approved to subscribe to this topic.' }],
            },
          };
        }
        const id = `gid://shopify/WebhookSubscription/${++subSeq}`;
        const input = v.webhookSubscription as { uri: string };
        fake.subscriptions.set(String(v.topic), { id, uri: input.uri });
        return { webhookSubscriptionCreate: { webhookSubscription: { id }, userErrors: [] } };
      }
      case 'UpdateWebhook': {
        const input = v.webhookSubscription as { uri: string };
        for (const [topic, s] of fake.subscriptions) {
          if (s.id === v.id) fake.subscriptions.set(topic, { id: s.id, uri: input.uri });
        }
        return { webhookSubscriptionUpdate: { webhookSubscription: { id: v.id }, userErrors: [] } };
      }
      case 'SyncProducts': {
        const search = typeof v.query === 'string' ? v.query : null;
        const ids = search ? new Set(search.split(' OR ').map((s) => s.replace('id:', ''))) : null;
        const pool = ids
          ? fake.products.filter((p) => ids.has(p.id.split('/').pop() ?? ''))
          : fake.products;
        const start = typeof v.after === 'string' ? Number(v.after) : 0;
        const first = Number(v.first);
        const page = pool.slice(start, start + first);
        const end = start + page.length;
        return {
          products: {
            pageInfo: { hasNextPage: end < pool.length, endCursor: String(end) },
            nodes: page,
          },
        };
      }
      case 'InventoryItemTotal': {
        const id = String(v.id);
        for (const p of fake.products) {
          for (const variant of p.variants.nodes) {
            if (variant.inventoryItem.id === id) {
              const total = fake.inventory.get(id) ?? variant.inventoryQuantity;
              return {
                inventoryItem: {
                  variants: { nodes: [{ id: variant.id, inventoryQuantity: total }] },
                },
              };
            }
          }
        }
        return { inventoryItem: null };
      }
      case 'VariantProducts': {
        const ids = (v.ids as string[]) ?? [];
        return {
          nodes: ids.map((id) => {
            const product = fake.products.find((p) => p.variants.nodes.some((n) => n.id === id));
            return product ? { id, product: { id: product.id } } : null;
          }),
        };
      }
      case 'SeedStockTargets':
        return {
          shop: { plan: { partnerDevelopment: fake.developmentStore } },
          nodes: (v.ids as string[]).map((id) => ({
            id,
            inventoryLevels: { nodes: fake.locations.map((loc) => ({ location: { id: loc } })) },
          })),
        };
      case 'SeedSetStock': {
        const { quantities } = v.input as {
          quantities: { inventoryItemId: string; quantity: number }[];
        };
        if (fake.stockErrors.length === 0) {
          const totals = new Map<string, number>();
          for (const q of quantities) {
            totals.set(q.inventoryItemId, (totals.get(q.inventoryItemId) ?? 0) + q.quantity);
          }
          for (const variant of fake.products.flatMap((p) => p.variants.nodes)) {
            variant.inventoryQuantity =
              totals.get(variant.inventoryItem.id) ?? variant.inventoryQuantity;
          }
        }
        return { inventorySetQuantities: { userErrors: fake.stockErrors } };
      }
      case 'SetBonusCheck':
        if (!fake.setBonus) throw new Error('Access denied for themes field.');
        return fake.setBonus;
      default:
        throw new Error(`fakeAdmin: unhandled operation ${operation}`);
    }
  }

  return fake;
}
