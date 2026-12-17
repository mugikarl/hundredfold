/**
 * Drop Planner database schema (MySQL 8, Drizzle ORM).
 *
 * Conventions
 * - Every tenant table carries `shop_id` (even children such as variants and drop_items),
 *   so each query can filter on its own table's shop_id without a join, and the
 *   shop-scoped repositories in server/src/db can enforce it uniformly.
 * - All child rows cascade from `shops`, so `shop/redact` is a single DELETE.
 * - Times are DATETIME(3) stored in UTC (the pool runs with timezone 'Z').
 * - Shopify IDs are kept as GraphQL GIDs (varchar), never parsed into numbers.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  datetime,
  decimal,
  double,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import {
  ACTOR_TYPES,
  ALERT_SEVERITIES,
  ALERT_STATUSES,
  ALERT_TYPES,
  DROP_STATUSES,
  FLOORS,
  HERO_CLASSES,
  RARITIES,
  SET_HEALTH_STATUSES,
  SLOTS,
  TIERS,
  type ActivityDiff,
  type DemandFactor,
  type SetSlotView,
  type Slot,
} from '@drop-planner/shared';

const timestamp = (name: string) => datetime(name, { mode: 'date', fsp: 3 });
const createdAt = () =>
  timestamp('created_at')
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP(3))`);
const updatedAt = () =>
  timestamp('updated_at')
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .$onUpdate(() => new Date());
const shopFk = () =>
  int('shop_id')
    .notNull()
    .references(() => shops.id, { onDelete: 'cascade' });
const gid = (name: string) => varchar(name, { length: 64 });

/* ───────────────────────── Shops, sessions, settings ───────────────────────── */

export const shops = mysqlTable('shops', {
  id: int('id').autoincrement().primaryKey(),
  shopDomain: varchar('shop_domain', { length: 255 }).notNull().unique(),
  /** Offline access token, AES-256-GCM encrypted (server/src/lib/crypto.ts). Null once uninstalled. */
  accessTokenEnc: text('access_token_enc'),
  /**
   * Expiring offline tokens (Shopify rejects non-expiring ones): the access token lasts
   * about an hour and is renewed with the rotating refresh token. A null expiry marks a
   * legacy non-expiring token that still has to be migrated (services/tokenService.ts).
   */
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenEnc: text('refresh_token_enc'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scopes: varchar('scopes', { length: 1024 }).notNull().default(''),
  installedAt: timestamp('installed_at').notNull(),
  uninstalledAt: timestamp('uninstalled_at'),
  lastSyncedAt: timestamp('last_synced_at'),
  /** Last time a webhook or a sync wrote products or stock ("Updated … ago"). */
  catalogUpdatedAt: timestamp('catalog_updated_at'),
  /**
   * Single-flight lock for the recompute job: a run claims the shop with an atomic
   * UPDATE … WHERE recompute_locked_until IS NULL OR < NOW(), so a cron tick and a
   * "Recalculate now" click never overlap. The expiry frees the lock if a run crashes.
   */
  recomputeLockedUntil: timestamp('recompute_locked_until'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Backing store for @shopify/shopify-api's SessionStorage (offline sessions only). */
export const sessions = mysqlTable(
  'sessions',
  {
    id: varchar('id', { length: 255 }).primaryKey(),
    shopDomain: varchar('shop_domain', { length: 255 }).notNull(),
    state: varchar('state', { length: 255 }).notNull().default(''),
    isOnline: boolean('is_online').notNull().default(false),
    scope: varchar('scope', { length: 1024 }),
    expiresAt: timestamp('expires_at'),
    accessTokenEnc: text('access_token_enc'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('sessions_shop_idx').on(t.shopDomain)],
);

export const shopSettings = mysqlTable(
  'shop_settings',
  {
    shopId: int('shop_id')
      .primaryKey()
      .references(() => shops.id, { onDelete: 'cascade' }),
    weightSellThrough: int('weight_sell_through').notNull(),
    weightVelocity: int('weight_velocity').notNull(),
    weightPreorder: int('weight_preorder').notNull(),
    weightProximity: int('weight_proximity').notNull(),
    weightSetPull: int('weight_set_pull').notNull(),
    lowStockPct: int('low_stock_pct').notNull(),
    underperformSellThroughPct: int('underperform_sell_through_pct').notNull(),
    preorderNearPct: int('preorder_near_pct').notNull(),
    setLowStockThreshold: int('set_low_stock_threshold').notNull(),
    safetyBufferPct: int('safety_buffer_pct').notNull(),
    setSize: int('set_size').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Weights are columns (not JSON) so the database can enforce the total too.
    check(
      'shop_settings_weights_total',
      sql`${t.weightSellThrough} + ${t.weightVelocity} + ${t.weightPreorder} + ${t.weightProximity} + ${t.weightSetPull} = 100`,
    ),
    check('shop_settings_set_size', sql`${t.setSize} BETWEEN 2 AND 6`),
  ],
);

/* ───────────────────────── Catalog snapshots ───────────────────────── */

export const products = mysqlTable(
  'products',
  {
    id: int('id').autoincrement().primaryKey(),
    shopId: shopFk(),
    shopifyProductId: gid('shopify_product_id').notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    handle: varchar('handle', { length: 255 }).notNull(),
    /** Raw tag snapshot; the four columns below are parsed from it (domain/tags.ts). */
    tagsRaw: text('tags_raw').notNull(),
    heroClass: mysqlEnum('class', HERO_CLASSES),
    slot: mysqlEnum('slot', SLOTS),
    rarity: mysqlEnum('rarity', RARITIES),
    floor: mysqlEnum('floor', FLOORS),
    status: varchar('status', { length: 16 }).notNull().default('ACTIVE'),
    imageUrl: varchar('image_url', { length: 1024 }),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('products_shop_gid_uq').on(t.shopId, t.shopifyProductId),
    index('products_shop_class_idx').on(t.shopId, t.heroClass),
    index('products_shop_handle_idx').on(t.shopId, t.handle),
  ],
);

export const variants = mysqlTable(
  'variants',
  {
    id: int('id').autoincrement().primaryKey(),
    shopId: shopFk(),
    productId: int('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    shopifyVariantId: gid('shopify_variant_id').notNull(),
    /** inventory_levels/update webhooks identify stock by inventory item, not variant. */
    inventoryItemId: gid('inventory_item_id'),
    title: varchar('title', { length: 255 }).notNull(),
    sku: varchar('sku', { length: 255 }),
    price: decimal('price', { precision: 12, scale: 2, mode: 'number' }).notNull().default(0),
    /** Available units summed across locations. */
    availableQty: int('available_qty').notNull().default(0),
    /**
     * Set by db:seed when it overrides stock with synthetic numbers (e.g. to break the
     * Chaplain set). Drop-create sync leaves these alone; a full "Resync catalog"
     * restores real store stock and clears the flag.
     */
    seedOverride: boolean('seed_override').notNull().default(false),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('variants_shop_gid_uq').on(t.shopId, t.shopifyVariantId),
    index('variants_shop_inventory_item_idx').on(t.shopId, t.inventoryItemId),
    index('variants_product_idx').on(t.productId),
  ],
);

export const inventorySnapshots = mysqlTable(
  'inventory_snapshots',
  {
    id: bigint('id', { mode: 'number' }).autoincrement().primaryKey(),
    shopId: shopFk(),
    variantId: int('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    availableQty: int('available_qty').notNull(),
    capturedAt: timestamp('captured_at').notNull(),
  },
  (t) => [index('inventory_snapshots_variant_time_idx').on(t.variantId, t.capturedAt)],
);

/* ───────────────────────── Drops ───────────────────────── */

export const drops = mysqlTable(
  'drops',
  {
    id: int('id').autoincrement().primaryKey(),
    shopId: shopFk(),
    name: varchar('name', { length: 120 }).notNull(),
    eventName: varchar('event_name', { length: 120 }).notNull(),
    floor: mysqlEnum('floor', FLOORS),
    status: mysqlEnum('status', DROP_STATUSES).notNull().default('draft'),
    launchAt: timestamp('launch_at').notNull(),
    endAt: timestamp('end_at').notNull(),
    notes: text('notes').notNull(),
    /** Created by db:seed (synthetic demo data); re-seeding replaces only these. */
    isSeed: boolean('is_seed').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('drops_shop_status_launch_idx').on(t.shopId, t.status, t.launchAt),
    index('drops_shop_launch_idx').on(t.shopId, t.launchAt),
    check('drops_window', sql`${t.endAt} > ${t.launchAt}`),
  ],
);

export const dropItems = mysqlTable(
  'drop_items',
  {
    id: int('id').autoincrement().primaryKey(),
    shopId: shopFk(),
    dropId: int('drop_id')
      .notNull()
      .references(() => drops.id, { onDelete: 'cascade' }),
    // Cascade, not restrict: variants are only ever deleted through their shop
    // (shop/redact), and a restrict here could abort that cascade mid-way.
    variantId: int('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    stockCap: int('stock_cap').notNull(),
    preorderEnabled: boolean('preorder_enabled').notNull().default(false),
    preorderCap: int('preorder_cap').notNull().default(0),
  },
  (t) => [
    uniqueIndex('drop_items_drop_variant_uq').on(t.dropId, t.variantId),
    // The overlap check looks up every drop holding a variant.
    index('drop_items_variant_idx').on(t.variantId),
    check('drop_items_caps', sql`${t.stockCap} >= 0 AND ${t.preorderCap} >= 0`),
  ],
);

/* ───────────────────────── Sales & scoring ───────────────────────── */

export const salesEvents = mysqlTable(
  'sales_events',
  {
    id: bigint('id', { mode: 'number' }).autoincrement().primaryKey(),
    shopId: shopFk(),
    variantId: int('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    /** Order GID. No customer data is stored, by design (see compliance webhooks). */
    orderId: gid('order_id').notNull(),
    quantity: int('quantity').notNull(),
    unitPrice: decimal('unit_price', { precision: 12, scale: 2, mode: 'number' })
      .notNull()
      .default(0),
    /** The order held ≥ set_size units of this product's class (the theme's set bonus rule). */
    wasSetPurchase: boolean('was_set_purchase').notNull().default(false),
    /** Placed before the launch of a preorder-enabled drop holding this variant. */
    isPreorder: boolean('is_preorder').notNull().default(false),
    occurredAt: timestamp('occurred_at').notNull(),
  },
  (t) => [
    // Idempotency for orders/create, on top of processed_webhooks.
    uniqueIndex('sales_events_order_variant_uq').on(t.orderId, t.variantId),
    index('sales_events_variant_time_idx').on(t.variantId, t.occurredAt),
    index('sales_events_shop_time_idx').on(t.shopId, t.occurredAt),
  ],
);

export const demandScores = mysqlTable(
  'demand_scores',
  {
    id: bigint('id', { mode: 'number' }).autoincrement().primaryKey(),
    shopId: shopFk(),
    dropItemId: int('drop_item_id')
      .notNull()
      .references(() => dropItems.id, { onDelete: 'cascade' }),
    score: int('score').notNull(),
    tier: mysqlEnum('tier', TIERS).notNull(),
    /** Full "Why this score?" breakdown, kept per run so trends can be explained later. */
    factors: json('factors').$type<DemandFactor[]>().notNull(),
    velocityPerHour: double('velocity_per_hour').notNull(),
    projectedSelloutAt: timestamp('projected_sellout_at'),
    recommendedRestock: int('recommended_restock').notNull(),
    computedAt: timestamp('computed_at').notNull(),
  },
  (t) => [
    index('demand_scores_item_time_idx').on(t.dropItemId, t.computedAt),
    index('demand_scores_shop_time_idx').on(t.shopId, t.computedAt),
  ],
);

export const setHealthSnapshots = mysqlTable(
  'set_health_snapshots',
  {
    id: bigint('id', { mode: 'number' }).autoincrement().primaryKey(),
    shopId: shopFk(),
    heroClass: mysqlEnum('class', HERO_CLASSES).notNull(),
    status: mysqlEnum('status', SET_HEALTH_STATUSES).notNull(),
    slots: json('slots').$type<SetSlotView[]>().notNull(),
    blockingSlots: json('blocking_slots').$type<Slot[]>().notNull(),
    stockedSlots: int('stocked_slots').notNull(),
    anyStockSlots: int('any_stock_slots').notNull(),
    setSize: int('set_size').notNull(),
    computedAt: timestamp('computed_at').notNull(),
  },
  (t) => [index('set_health_shop_class_time_idx').on(t.shopId, t.heroClass, t.computedAt)],
);

/* ───────────────────────── Alerts, activity, jobs ───────────────────────── */

export const alerts = mysqlTable(
  'alerts',
  {
    id: int('id').autoincrement().primaryKey(),
    shopId: shopFk(),
    dropId: int('drop_id').references(() => drops.id, { onDelete: 'set null' }),
    variantId: int('variant_id').references(() => variants.id, { onDelete: 'set null' }),
    heroClass: mysqlEnum('class', HERO_CLASSES),
    type: mysqlEnum('type', ALERT_TYPES).notNull(),
    severity: mysqlEnum('severity', ALERT_SEVERITIES).notNull(),
    message: varchar('message', { length: 1000 }).notNull(),
    /** What the alert is about, as named when it opened; activity rows repeat it. */
    subject: varchar('subject', { length: 255 }),
    status: mysqlEnum('status', ALERT_STATUSES).notNull().default('open'),
    /** Condition identity, e.g. "LOW_STOCK:drop:7:variant:10" (domain/alertRules.ts). */
    dedupeKey: varchar('dedupe_key', { length: 191 }).notNull(),
    /**
     * dedupe_key while the alert is open or acknowledged, NULL once resolved. The unique
     * index on (shop_id, open_key) makes "one open alert per condition" a database
     * guarantee, not just an application check, even if two recomputes race.
     */
    openKey: varchar('open_key', { length: 191 }).generatedAlwaysAs(
      sql`(CASE WHEN status <> 'resolved' THEN dedupe_key ELSE NULL END)`,
      { mode: 'stored' },
    ),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    acknowledgedAt: timestamp('acknowledged_at'),
    resolvedAt: timestamp('resolved_at'),
    resolvedBy: mysqlEnum('resolved_by', ACTOR_TYPES),
  },
  (t) => [
    index('alerts_shop_status_idx').on(t.shopId, t.status),
    index('alerts_drop_idx').on(t.dropId),
    uniqueIndex('alerts_shop_open_key_uq').on(t.shopId, t.openKey),
  ],
);

export const activityLog = mysqlTable(
  'activity_log',
  {
    id: bigint('id', { mode: 'number' }).autoincrement().primaryKey(),
    shopId: shopFk(),
    actorType: mysqlEnum('actor_type', ACTOR_TYPES).notNull(),
    /** Staff user id from the session token `sub`, the webhook topic, or the job name. */
    actorId: varchar('actor_id', { length: 255 }),
    entityType: varchar('entity_type', { length: 32 }).notNull(),
    entityId: varchar('entity_id', { length: 64 }),
    action: varchar('action', { length: 64 }).notNull(),
    /** What the entry is about, as named at the time: a deleted product still reads right. */
    subject: varchar('subject', { length: 255 }),
    diff: json('diff').$type<ActivityDiff>(),
    createdAt: createdAt(),
  },
  (t) => [
    index('activity_shop_time_idx').on(t.shopId, t.createdAt),
    index('activity_shop_entity_idx').on(t.shopId, t.entityType, t.entityId),
  ],
);

/**
 * Webhook idempotency: X-Shopify-Webhook-Id is inserted in the same transaction as the
 * handler's writes. Not FK'd to shops: rows must survive uninstall/redact so a late
 * retry is still recognised as already processed.
 */
export const processedWebhooks = mysqlTable(
  'processed_webhooks',
  {
    webhookId: varchar('webhook_id', { length: 255 }).primaryKey(),
    shopDomain: varchar('shop_domain', { length: 255 }).notNull(),
    topic: varchar('topic', { length: 64 }).notNull(),
    processedAt: createdAt(),
  },
  (t) => [index('processed_webhooks_time_idx').on(t.processedAt)],
);

export const schedulerRuns = mysqlTable(
  'scheduler_runs',
  {
    id: int('id').autoincrement().primaryKey(),
    shopId: shopFk(),
    trigger: mysqlEnum('trigger', ['cron', 'manual', 'webhook', 'seed', 'sync']).notNull(),
    status: mysqlEnum('status', ['running', 'succeeded', 'failed']).notNull(),
    startedAt: timestamp('started_at').notNull(),
    finishedAt: timestamp('finished_at'),
    stats: json('stats').$type<Record<string, number>>(),
    error: text('error'),
  },
  (t) => [index('scheduler_runs_shop_time_idx').on(t.shopId, t.startedAt)],
);
