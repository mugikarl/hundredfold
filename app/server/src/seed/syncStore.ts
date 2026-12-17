/**
 * `db:seed -- --sync-store`: writes the demo stock levels to the real Shopify inventory, so
 * Shopify and the app agree and a sync or webhook keeps the demo story. This is the only
 * code that changes anything in Shopify, and it only runs on a development store.
 */
import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { schema, type Db } from '../db/client';
import { shopsRepository } from '../db/shops';
import type { AdminApiFactory } from '../lib/adminApi';
import { isPlaceholderGid } from '../lib/catalogCsv';
import { missingScopes } from '../lib/scopes';

const TARGETS_QUERY = /* GraphQL */ `
  query SeedStockTargets($ids: [ID!]!) {
    shop {
      plan {
        partnerDevelopment
      }
    }
    nodes(ids: $ids) {
      ... on InventoryItem {
        id
        inventoryLevels(first: 20) {
          nodes {
            location {
              id
            }
          }
        }
      }
    }
  }
`;

const SET_MUTATION = /* GraphQL */ `
  mutation SeedSetStock($input: InventorySetQuantitiesInput!, $idempotencyKey: String!) {
    inventorySetQuantities(input: $input) @idempotent(key: $idempotencyKey) {
      userErrors {
        code
        field
        message
      }
    }
  }
`;

interface TargetsResponse {
  shop: { plan: { partnerDevelopment: boolean } };
  nodes: ({ id: string; inventoryLevels: { nodes: { location: { id: string } }[] } } | null)[];
}

interface SetResponse {
  inventorySetQuantities: { userErrors: { message: string }[] };
}

export interface SyncStoreInput {
  shopDomain: string;
  adminApi: AdminApiFactory;
  nodeEnv: string;
}

/** Returns how many variants were set. Throws before writing anything when it may not run. */
export async function pushDemoStockToStore(db: Db, input: SyncStoreInput): Promise<number> {
  if (input.nodeEnv === 'production') {
    throw new Error('--sync-store changes real Shopify stock and never runs in production.');
  }
  const shop = await shopsRepository(db).findInstalledByDomain(input.shopDomain);
  if (!shop?.accessTokenEnc) {
    throw new Error(`Install the app on ${input.shopDomain} before using --sync-store.`);
  }
  if (missingScopes(['write_inventory'], shop.scopes).length > 0) {
    throw new Error('The app lacks write_inventory. Open it in Shopify admin and approve access.');
  }

  const { variants } = schema;
  const seeded = await db
    .select()
    .from(variants)
    .where(and(eq(variants.shopId, shop.id), eq(variants.seedOverride, true)));
  if (seeded.some((v) => !v.inventoryItemId || isPlaceholderGid(v.shopifyVariantId))) {
    throw new Error('The catalog is still products.csv placeholders. Run "Resync catalog" first.');
  }
  if (seeded.length === 0) return 0;

  const admin = await input.adminApi(shop.shopDomain);
  const targets = await admin.request<TargetsResponse>(TARGETS_QUERY, {
    ids: seeded.map((v) => v.inventoryItemId),
  });
  if (!targets.shop.plan.partnerDevelopment) {
    throw new Error(`${shop.shopDomain} is not a development store; its stock is left alone.`);
  }

  const quantities = seeded.flatMap((variant) => {
    const item = targets.nodes.find((n) => n?.id === variant.inventoryItemId);
    const locations = item?.inventoryLevels.nodes ?? [];
    if (locations.length === 0) {
      throw new Error(`"${variant.sku ?? variant.title}" is not stocked at any location.`);
    }
    // The app tracks the total, so the first location takes all of it.
    return locations.map(({ location }, index) => ({
      inventoryItemId: variant.inventoryItemId,
      locationId: location.id,
      quantity: index === 0 ? variant.availableQty : 0,
      changeFromQuantity: null,
    }));
  });

  const result = await admin.request<SetResponse>(SET_MUTATION, {
    input: { name: 'available', reason: 'correction', quantities },
    idempotencyKey: randomUUID(),
  });
  const errors = result.inventorySetQuantities.userErrors;
  if (errors.length > 0) {
    throw new Error(`Shopify refused the stock update: ${errors.map((e) => e.message).join('; ')}`);
  }

  // Shopify now holds these numbers: they are real stock, and the webhooks they cause are no-ops.
  await db
    .update(variants)
    .set({ seedOverride: false })
    .where(
      and(
        eq(variants.shopId, shop.id),
        inArray(
          variants.id,
          seeded.map((v) => v.id),
        ),
      ),
    );
  return seeded.length;
}
