import type { CatalogProduct } from '../db/repositories/catalog';
import { parseCsvRecords } from './csv';

/**
 * Reads the store's product export (repo-root products.csv) into catalog snapshots.
 * Used by db:seed when the real sync has not run yet, and by tests as a realistic
 * fixture. IDs are synthetic but deterministic (the CSV has no Shopify IDs), drawn
 * from a range real Shopify IDs (13+ digits) never use. A real sync later adopts these
 * rows by handle and SKU (catalog repository `upsertProducts`), so anything attached to
 * them, such as seeded drops, survives the switch to the live catalog.
 */
const PLACEHOLDER_MIN = 9_100_000;
const PLACEHOLDER_MAX = 9_399_999;

export function isPlaceholderGid(gid: string): boolean {
  const id = Number(gid.split('/').pop());
  return Number.isInteger(id) && id >= PLACEHOLDER_MIN && id <= PLACEHOLDER_MAX;
}

export function catalogFromCsv(text: string): CatalogProduct[] {
  const products: CatalogProduct[] = [];
  const byHandle = new Map<string, CatalogProduct>();
  let variantSeq = 0;

  for (const record of parseCsvRecords(text)) {
    const handle = record.Handle ?? '';
    if (!handle) continue;
    let product = byHandle.get(handle);
    if (!product && record.Title) {
      product = {
        shopifyProductId: `gid://shopify/Product/${9_100_000 + products.length + 1}`,
        title: record.Title,
        handle,
        tags: (record.Tags ?? '')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        status: (record.Status || 'active').toUpperCase(),
        imageUrl: record['Image Src'] || null,
        variants: [],
      };
      products.push(product);
      byHandle.set(handle, product);
    }
    // Image-only rows have no SKU; they are not variants.
    if (!product || !record['Variant SKU']) continue;
    variantSeq++;
    const option = record['Option1 Value'] ?? '';
    product.variants.push({
      shopifyVariantId: `gid://shopify/ProductVariant/${9_200_000 + variantSeq}`,
      inventoryItemId: `gid://shopify/InventoryItem/${9_300_000 + variantSeq}`,
      title: option === '' ? 'Default Title' : option,
      sku: record['Variant SKU'] ?? null,
      price: Number.parseFloat(record['Variant Price'] ?? '0') || 0,
      available: Number.parseInt(record['Variant Inventory Qty'] ?? '0', 10) || 0,
    });
  }
  return products;
}
