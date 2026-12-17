import { and, eq, inArray, notInArray } from 'drizzle-orm';
import type { HeroClass } from '@drop-planner/shared';
import { parseTags } from '@drop-planner/shared';
import { isPlaceholderGid } from '../../lib/catalogCsv';
import { schema, type DbOrTx } from '../client';
import { shopWhere } from '../scope';

const { products, variants, inventorySnapshots } = schema;

/**
 * Sync and product webhooks carry at most this many variants. A list this long may be
 * cut off, so a variant missing from it is not evidence that it was removed.
 */
const VARIANT_LIST_CAP = 100;

/** A product as read from Shopify (GraphQL sync or products/* webhooks). */
export interface CatalogProduct {
  shopifyProductId: string;
  title: string;
  handle: string;
  tags: readonly string[];
  status: string;
  imageUrl: string | null;
  variants: CatalogVariant[];
}

export interface CatalogVariant {
  shopifyVariantId: string;
  inventoryItemId: string | null;
  title: string;
  sku: string | null;
  price: number;
  /** null = this source does not carry stock (products/update); keep what we have. */
  available: number | null;
  /** Stock for a variant being inserted when `available` is null. */
  initialAvailable?: number;
}

/**
 * How incoming stock numbers are applied:
 * - `replace`: take Shopify's number and clear seed overrides (full "Resync catalog").
 * - `respect-seed`: take Shopify's number except where db:seed set synthetic stock
 *   (drop-create sync), so the seeded demo scenario survives everyday use.
 */
export type InventoryMode = 'replace' | 'respect-seed';

export interface InventoryChange {
  variantId: number;
  before: number;
  after: number;
}

export interface VariantWithProduct {
  id: number;
  shopifyVariantId: string;
  title: string;
  availableQty: number;
  productId: number;
  productTitle: string;
  heroClass: HeroClass | null;
}

export function catalogRepository(db: DbOrTx, shopId: number) {
  async function snapshot(changes: readonly InventoryChange[], at: Date): Promise<void> {
    if (changes.length === 0) return;
    await db.insert(inventorySnapshots).values(
      changes.map((c) => ({
        shopId,
        variantId: c.variantId,
        availableQty: c.after,
        capturedAt: at,
      })),
    );
  }

  /**
   * A product synced from Shopify for the first time may already exist locally as a CSV
   * placeholder (db:seed before install). Re-key the placeholder to the real ids instead
   * of inserting a twin, so drops that reference its variants keep working.
   */
  async function adoptPlaceholder(item: CatalogProduct): Promise<void> {
    if (isPlaceholderGid(item.shopifyProductId)) return;
    const [known] = await db
      .select({ id: products.id })
      .from(products)
      .where(shopWhere(products, shopId, eq(products.shopifyProductId, item.shopifyProductId)));
    if (known) return;
    const [placeholder] = await db
      .select({ id: products.id, gid: products.shopifyProductId })
      .from(products)
      .where(shopWhere(products, shopId, eq(products.handle, item.handle)));
    if (!placeholder || !isPlaceholderGid(placeholder.gid)) return;

    await db
      .update(products)
      .set({ shopifyProductId: item.shopifyProductId })
      .where(shopWhere(products, shopId, eq(products.id, placeholder.id)));
    const locals = await db
      .select({
        id: variants.id,
        gid: variants.shopifyVariantId,
        sku: variants.sku,
        title: variants.title,
      })
      .from(variants)
      .where(shopWhere(variants, shopId, eq(variants.productId, placeholder.id)));
    for (const variant of item.variants) {
      const index = locals.findIndex(
        (l) =>
          isPlaceholderGid(l.gid) &&
          (variant.sku ? l.sku === variant.sku : l.title === variant.title),
      );
      const match = locals[index];
      if (!match) continue;
      locals.splice(index, 1);
      await db
        .update(variants)
        .set({ shopifyVariantId: variant.shopifyVariantId })
        .where(shopWhere(variants, shopId, eq(variants.id, match.id)));
    }
  }

  /**
   * A variant removed in Shopify keeps its row (drop items and sales reference it) but
   * must not go on stocking a set slot.
   */
  async function emptyRemovedVariants(
    productId: number,
    keepGids: readonly string[],
    mode: InventoryMode,
    changes: InventoryChange[],
  ): Promise<void> {
    const rows = await db
      .select({
        id: variants.id,
        gid: variants.shopifyVariantId,
        availableQty: variants.availableQty,
        seedOverride: variants.seedOverride,
      })
      .from(variants)
      .where(shopWhere(variants, shopId, eq(variants.productId, productId)));
    for (const row of rows) {
      if (keepGids.includes(row.gid) || row.availableQty === 0) continue;
      if (mode === 'respect-seed' && row.seedOverride) continue;
      await db
        .update(variants)
        .set({ availableQty: 0, seedOverride: false })
        .where(shopWhere(variants, shopId, eq(variants.id, row.id)));
      changes.push({ variantId: row.id, before: row.availableQty, after: 0 });
    }
  }

  return {
    /** Upserts products and their variants; returns stock changes (also snapshotted). */
    async upsertProducts(
      items: readonly CatalogProduct[],
      options: { inventory: InventoryMode; at: Date },
    ): Promise<{ products: number; variants: number; inventoryChanges: InventoryChange[] }> {
      const changes: InventoryChange[] = [];
      let variantCount = 0;

      for (const item of items) {
        await adoptPlaceholder(item);
        const parsed = parseTags(item.tags);
        const productValues = {
          title: item.title,
          handle: item.handle,
          tagsRaw: item.tags.join(', '),
          heroClass: parsed.heroClass,
          slot: parsed.slot,
          rarity: parsed.rarity,
          floor: parsed.floor,
          status: item.status,
          imageUrl: item.imageUrl,
        };
        await db
          .insert(products)
          .values({ shopId, shopifyProductId: item.shopifyProductId, ...productValues })
          .onDuplicateKeyUpdate({ set: productValues });
        const [product] = await db
          .select({ id: products.id })
          .from(products)
          .where(shopWhere(products, shopId, eq(products.shopifyProductId, item.shopifyProductId)));
        if (!product) throw new Error(`product ${item.shopifyProductId} missing after upsert`);

        const gids = item.variants.map((v) => v.shopifyVariantId);
        const existing = gids.length
          ? await db
              .select({
                id: variants.id,
                gid: variants.shopifyVariantId,
                availableQty: variants.availableQty,
                seedOverride: variants.seedOverride,
              })
              .from(variants)
              .where(shopWhere(variants, shopId, inArray(variants.shopifyVariantId, gids)))
          : [];
        const byGid = new Map(existing.map((v) => [v.gid, v]));

        for (const variant of item.variants) {
          variantCount++;
          const current = byGid.get(variant.shopifyVariantId);
          const keepSeeded = options.inventory === 'respect-seed' && current?.seedOverride === true;
          const takeStock = variant.available !== null && !keepSeeded;
          const base = {
            productId: product.id,
            inventoryItemId: variant.inventoryItemId,
            title: variant.title,
            sku: variant.sku,
            price: variant.price,
          };
          const stock = takeStock
            ? { availableQty: variant.available ?? 0, seedOverride: false }
            : {};

          if (current) {
            await db
              .update(variants)
              .set({ ...base, ...stock })
              .where(shopWhere(variants, shopId, eq(variants.id, current.id)));
            if (takeStock && current.availableQty !== variant.available) {
              changes.push({
                variantId: current.id,
                before: current.availableQty,
                after: variant.available ?? 0,
              });
            }
          } else {
            const initial = variant.available ?? variant.initialAvailable ?? 0;
            const [inserted] = await db
              .insert(variants)
              .values({
                shopId,
                shopifyVariantId: variant.shopifyVariantId,
                ...base,
                availableQty: initial,
              })
              .$returningId();
            if (inserted) changes.push({ variantId: inserted.id, before: 0, after: initial });
          }
        }

        if (gids.length < VARIANT_LIST_CAP) {
          await emptyRemovedVariants(product.id, gids, options.inventory, changes);
        }
      }

      await snapshot(changes, options.at);
      return { products: items.length, variants: variantCount, inventoryChanges: changes };
    },

    async findVariantsByShopifyIds(gids: readonly string[]): Promise<VariantWithProduct[]> {
      if (gids.length === 0) return [];
      return db
        .select({
          id: variants.id,
          shopifyVariantId: variants.shopifyVariantId,
          title: variants.title,
          availableQty: variants.availableQty,
          productId: products.id,
          productTitle: products.title,
          heroClass: products.heroClass,
        })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .where(shopWhere(variants, shopId, inArray(variants.shopifyVariantId, [...gids])));
    },

    async findVariantByInventoryItem(inventoryItemGid: string) {
      const [row] = await db
        .select({
          id: variants.id,
          availableQty: variants.availableQty,
          title: variants.title,
          productId: variants.productId,
          productTitle: products.title,
        })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .where(shopWhere(variants, shopId, eq(variants.inventoryItemId, inventoryItemGid)));
      return row ?? null;
    },

    /** Applies a real stock reading. Real stock always wins over a seeded number. */
    async setAvailable(
      variantId: number,
      available: number,
      at: Date,
    ): Promise<InventoryChange | null> {
      const [current] = await db
        .select({ availableQty: variants.availableQty, seedOverride: variants.seedOverride })
        .from(variants)
        .where(shopWhere(variants, shopId, eq(variants.id, variantId)));
      if (!current) return null;
      if (current.availableQty === available && !current.seedOverride) return null;
      await db
        .update(variants)
        .set({ availableQty: available, seedOverride: false })
        .where(shopWhere(variants, shopId, eq(variants.id, variantId)));
      const change = { variantId, before: current.availableQty, after: available };
      await snapshot([change], at);
      return change;
    },

    async findProductByShopifyId(gid: string) {
      const [row] = await db
        .select()
        .from(products)
        .where(shopWhere(products, shopId, eq(products.shopifyProductId, gid)));
      return row ?? null;
    },

    /** Returns the product as it was, or null if unknown or already marked. */
    async markProductDeleted(gid: string) {
      const [row] = await db
        .select({ id: products.id, title: products.title, status: products.status })
        .from(products)
        .where(shopWhere(products, shopId, eq(products.shopifyProductId, gid)));
      if (!row || row.status === 'DELETED') return null;
      await db
        .update(products)
        .set({ status: 'DELETED' })
        .where(shopWhere(products, shopId, eq(products.id, row.id)));
      return row;
    },

    /**
     * Row locks on the variants a drop save touches (inside a transaction). Two saves
     * that share a variant are serialised, so the overlap check cannot be raced.
     */
    async lockVariants(variantIds: readonly number[]): Promise<void> {
      if (variantIds.length === 0) return;
      await db
        .select({ id: variants.id })
        .from(variants)
        .where(shopWhere(variants, shopId, inArray(variants.id, [...variantIds])))
        .for('update');
    },

    /** Every variant of the active products tagged with this class ("Add whole class set"). */
    async listClassVariants(heroClass: HeroClass) {
      return db
        .select({ variant: variants, product: products })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .where(
          shopWhere(
            variants,
            shopId,
            eq(products.heroClass, heroClass),
            eq(products.status, 'ACTIVE'),
          ),
        );
    },

    /**
     * After a complete full sync: drop products Shopify no longer has (deleted, or CSV
     * placeholders with no live counterpart). Never runs on an empty result, so an API
     * hiccup cannot wipe the catalog.
     */
    async pruneProducts(keepGids: readonly string[]): Promise<number> {
      if (keepGids.length === 0) return 0;
      const [result] = await db
        .delete(products)
        .where(
          and(shopWhere(products, shopId), notInArray(products.shopifyProductId, [...keepGids])),
        );
      return result.affectedRows;
    },

    async countProducts(): Promise<number> {
      const rows = await db
        .select({ id: products.id })
        .from(products)
        .where(shopWhere(products, shopId));
      return rows.length;
    },

    /** Shopify product ids behind the given variants, e.g. to sync just a drop's products. */
    async productIdsForVariants(variantIds: readonly number[]): Promise<string[]> {
      if (variantIds.length === 0) return [];
      const rows = await db
        .selectDistinct({ gid: products.shopifyProductId })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .where(shopWhere(variants, shopId, inArray(variants.id, [...variantIds])));
      return rows.map((r) => r.gid);
    },
  };
}
