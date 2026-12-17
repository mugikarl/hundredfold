import {
  allowedTransitions,
  isTerminal,
  type DropDetail,
  type DropInput,
  type DropListQuery,
  type DropStatus,
  type DropSummary,
  type FieldErrors,
  type ItemHistory,
  type Page,
} from '@drop-planner/shared';
import type { ShopScope } from '../db/scoped';
import type { DropRow } from '../db/repositories/drops';
import { diffFields, diffItems, type ItemSnapshot } from '../domain/diff';
import {
  bucketHoursFor,
  bucketUnits,
  fillBuckets,
  isAttributed,
  preorderWindow,
  trendOf,
} from '../domain/dropMetrics';
import { assertTransition } from '../domain/dropStatus';
import { DAY_MS } from '../domain/stats';
import type { AppContext } from '../lib/context';
import { AppError, notFound } from '../lib/errors';
import type { AuthContext } from '../middleware/locals';
import { staffActor } from './activityService';
import { syncCatalog } from './syncService';
import { toDropSummary, toScoreSnapshot, toVariantRef, topTierOf, variantLabel } from './views';

/* ───────────────────────── Reads ───────────────────────── */

export async function listDrops(
  scope: ShopScope,
  query: DropListQuery,
): Promise<Page<DropSummary>> {
  const { rows, total } = await scope.drops.list(query);
  const summaries = await summarize(scope, rows, new Date());
  return { items: summaries, page: query.page, pageSize: query.pageSize, total };
}

/** Item counts, units, open alerts and top tier for a page of drops, in four queries. */
export async function summarize(scope: ShopScope, rows: readonly DropRow[], now: Date) {
  const ids = rows.map((d) => d.id);
  const [items, units, alertCounts] = await Promise.all([
    scope.drops.listItemsForDrops(ids),
    scope.drops.unitsByItem(ids),
    scope.drops.openAlertCounts(ids),
  ]);
  const scores = await scope.scores.latestForItems(
    items.map((i) => i.item.id),
    new Date(now.getTime() - DAY_MS),
  );
  return rows.map((drop) => {
    const dropItems = items.filter((i) => i.item.dropId === drop.id);
    const tiers = dropItems.flatMap((i) => {
      const s = scores.get(i.item.id);
      return s ? [s.latest.tier] : [];
    });
    return toDropSummary(drop, {
      itemCount: dropItems.length,
      unitsSold: units.filter((u) => u.dropId === drop.id).reduce((n, u) => n + u.unitsSold, 0),
      openAlerts: alertCounts.get(drop.id) ?? 0,
      topTier: topTierOf(tiers),
    });
  });
}

export async function getDropDetail(
  scope: ShopScope,
  dropId: number,
  now: Date,
): Promise<DropDetail> {
  const drop = await scope.drops.findById(dropId);
  if (!drop) throw notFound('Drop');
  const [[summary], items, units, activity] = await Promise.all([
    summarize(scope, [drop], now),
    scope.drops.listItems(drop.id),
    scope.drops.unitsByItem([drop.id]),
    scope.activity.list({ entityType: 'drop', entityId: String(drop.id), limit: 50 }),
  ]);
  if (!summary) throw notFound('Drop');
  const scores = await scope.scores.latestForItems(
    items.map((i) => i.item.id),
    new Date(now.getTime() - DAY_MS),
  );
  const unitsByItem = new Map(units.map((u) => [u.dropItemId, u]));

  return {
    ...summary,
    notes: drop.notes,
    createdAt: drop.createdAt.toISOString(),
    updatedAt: drop.updatedAt.toISOString(),
    allowedTransitions: [...allowedTransitions(drop.status)],
    activity: activity.items,
    items: items.map(({ item, variant, product }) => {
      const score = scores.get(item.id);
      return {
        id: item.id,
        variant: toVariantRef(variant, product),
        stockCap: item.stockCap,
        preorderEnabled: item.preorderEnabled,
        preorderCap: item.preorderCap,
        unitsSold: unitsByItem.get(item.id)?.unitsSold ?? 0,
        preorders: unitsByItem.get(item.id)?.preorders ?? 0,
        latestScore: score ? toScoreSnapshot(score.latest) : null,
        trend: score ? trendOf(score.latest.score, score.previousScore) : null,
      };
    }),
  };
}

export async function getItemHistory(
  scope: ShopScope,
  dropId: number,
  itemId: number,
  now: Date,
): Promise<ItemHistory> {
  const drop = await scope.drops.findById(dropId);
  if (!drop) throw notFound('Drop');
  const item = (await scope.drops.listItems(drop.id)).find((i) => i.item.id === itemId);
  if (!item) throw notFound('Drop item');

  const from = preorderWindow(drop).from;
  const to = now < drop.endAt ? now : drop.endAt;
  const bucketHours = bucketHoursFor(from, to > from ? to : drop.endAt);
  const [scores, sales] = await Promise.all([
    scope.scores.history(item.item.id),
    to > from ? scope.sales.listForVariant(item.variant.id, from, to) : Promise.resolve([]),
  ]);
  const buckets = bucketUnits(
    sales.filter((sale) => isAttributed(sale, drop)),
    bucketHours,
  );
  return {
    scores: scores.map((s) => ({
      computedAt: s.computedAt.toISOString(),
      score: s.score,
      tier: s.tier,
    })),
    velocity: to > from ? fillBuckets(from, to, bucketHours, buckets) : [],
    bucketHours,
  };
}

/* ───────────────────────── Writes ───────────────────────── */

const VARIANT_PRODUCTS_QUERY = /* GraphQL */ `
  query VariantProducts($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant {
        id
        product {
          id
        }
      }
    }
  }
`;

interface VariantProductsResponse {
  nodes: ({ id: string; product: { id: string } } | null)[];
}

/**
 * Maps the form's Shopify variant ids to local variants. Variants the app has not seen
 * (picked from a product created after the last sync) are fetched and synced on the
 * spot; anything still unknown becomes a field error on its row.
 */
async function resolveVariants(ctx: AppContext, auth: AuthContext, input: DropInput) {
  const gids = input.items.map((i) => i.shopifyVariantId);
  let known = await auth.scope.catalog.findVariantsByShopifyIds(gids);
  const missing = gids.filter((gid) => !known.some((v) => v.shopifyVariantId === gid));

  if (missing.length > 0) {
    const admin = await ctx.adminApi(auth.shopDomain);
    const data = await admin.request<VariantProductsResponse>(VARIANT_PRODUCTS_QUERY, {
      ids: missing,
    });
    const productIds = [...new Set(data.nodes.flatMap((n) => (n ? [n.product.id] : [])))];
    await syncCatalog(
      ctx,
      { id: auth.shopId, shopDomain: auth.shopDomain },
      { mode: 'products', productIds },
    );
    known = await auth.scope.catalog.findVariantsByShopifyIds(gids);
  }

  const byGid = new Map(known.map((v) => [v.shopifyVariantId, v]));
  const fields: FieldErrors = {};
  input.items.forEach((item, index) => {
    if (!byGid.has(item.shopifyVariantId)) {
      fields[`items.${index}.shopifyVariantId`] = ['This variant no longer exists in Shopify.'];
    }
  });
  if (Object.keys(fields).length > 0) {
    throw new AppError('VALIDATION_FAILED', 'Some products could not be found.', fields);
  }
  return byGid;
}

type ResolvedVariants = Awaited<ReturnType<typeof resolveVariants>>;

function itemRows(input: DropInput, variants: ResolvedVariants) {
  return input.items.map((item) => {
    const variant = variants.get(item.shopifyVariantId);
    if (!variant) throw new Error('unreachable: unresolved variant');
    return {
      variantId: variant.id,
      stockCap: item.stockCap,
      preorderEnabled: item.preorderEnabled,
      preorderCap: item.preorderEnabled ? item.preorderCap : 0,
    };
  });
}

/**
 * "The same variant cannot be in two drops whose dates overlap." Runs inside the save
 * transaction after locking the variant rows; conflicts are reported on the exact form
 * row, naming the other drop.
 */
async function assertNoOverlap(
  scope: ShopScope,
  input: DropInput,
  variants: ResolvedVariants,
  excludeDropId?: number,
): Promise<void> {
  const ids = [...variants.values()].map((v) => v.id);
  await scope.catalog.lockVariants(ids);
  const overlaps = await scope.drops.findOverlaps({
    variantIds: ids,
    launchAt: new Date(input.launchAt),
    endAt: new Date(input.endAt),
    ...(excludeDropId ? { excludeDropId } : {}),
  });
  if (overlaps.length === 0) return;

  const fields: FieldErrors = {};
  input.items.forEach((item, index) => {
    const variant = variants.get(item.shopifyVariantId);
    const clash = overlaps.find((o) => o.variantId === variant?.id);
    if (clash) {
      fields[`items.${index}.shopifyVariantId`] = [
        `Already in “${clash.dropName}”, whose dates overlap this drop.`,
      ];
    }
  });
  const names = [...new Set(overlaps.map((o) => `“${o.dropName}”`))].join(', ');
  throw new AppError(
    'VARIANT_OVERLAP',
    `${overlaps.length === 1 ? 'A product is' : `${overlaps.length} products are`} already in ${names} during these dates.`,
    fields,
  );
}

function dropFields(input: DropInput) {
  return {
    name: input.name,
    eventName: input.eventName,
    floor: input.floor,
    launchAt: new Date(input.launchAt),
    endAt: new Date(input.endAt),
    notes: input.notes,
  };
}

const loggable = (d: ReturnType<typeof dropFields>) => ({
  ...d,
  launchAt: d.launchAt.toISOString(),
  endAt: d.endAt.toISOString(),
});

/** Best-effort refresh of the drop's products after a save (tags, titles, stock). */
async function refreshDropProducts(
  ctx: AppContext,
  auth: AuthContext,
  dropId: number,
): Promise<void> {
  try {
    const items = await auth.scope.drops.listItems(dropId);
    const productIds = await auth.scope.catalog.productIdsForVariants(
      items.map((i) => i.variant.id),
    );
    await syncCatalog(
      ctx,
      { id: auth.shopId, shopDomain: auth.shopDomain },
      { mode: 'products', productIds },
    );
  } catch (error) {
    ctx.logger.warn(
      { err: error, dropId },
      'drop product refresh failed; data stays as last synced',
    );
  }
}

export async function createDrop(
  ctx: AppContext,
  auth: AuthContext,
  input: DropInput,
): Promise<DropDetail> {
  const variants = await resolveVariants(ctx, auth, input);
  const fields = dropFields(input);

  const dropId = await auth.scope.transaction(async (tx) => {
    await assertNoOverlap(tx, input, variants);
    const id = await tx.drops.insert(fields);
    await tx.drops.syncItems(id, itemRows(input, variants));
    await tx.activity.record({
      ...staffActor(auth),
      entityType: 'drop',
      entityId: id,
      action: 'drop.created',
      subject: fields.name,
      diff: {
        before: null,
        after: {
          ...loggable(fields),
          status: 'draft',
          items: [...variants.values()].map((v) => variantLabel(v.productTitle, v.title)),
        },
      },
    });
    return id;
  });

  await refreshDropProducts(ctx, auth, dropId);
  return getDropDetail(auth.scope, dropId, ctx.now());
}

export async function updateDrop(
  ctx: AppContext,
  auth: AuthContext,
  dropId: number,
  input: DropInput,
): Promise<DropDetail> {
  const existing = await auth.scope.drops.findById(dropId);
  if (!existing) throw notFound('Drop');
  if (isTerminal(existing.status)) {
    throw new AppError(
      'DROP_LOCKED',
      `This drop is ${existing.status} and can no longer be edited.`,
    );
  }
  const variants = await resolveVariants(ctx, auth, input);
  const fields = dropFields(input);

  await auth.scope.transaction(async (tx) => {
    // Re-read inside the transaction: the drop may have ended or been cancelled meanwhile.
    const current = await tx.drops.findById(dropId);
    if (!current || isTerminal(current.status)) {
      throw new AppError('DROP_LOCKED', 'This drop can no longer be edited.');
    }
    await assertNoOverlap(tx, input, variants, dropId);

    const beforeItems = await tx.drops.listItems(dropId);
    await tx.drops.update(dropId, fields);
    await tx.drops.syncItems(dropId, itemRows(input, variants));
    const afterItems = await tx.drops.listItems(dropId);

    const snapshot = (rows: typeof beforeItems): ItemSnapshot[] =>
      rows.map(({ item, variant, product }) => ({
        key: variant.shopifyVariantId,
        label: variantLabel(product.title, variant.title),
        stockCap: item.stockCap,
        preorderEnabled: item.preorderEnabled,
        preorderCap: item.preorderCap,
      }));
    // Compare only what the form can change, not ids or timestamps.
    const fieldDiff = diffFields(
      loggable({
        name: current.name,
        eventName: current.eventName,
        floor: current.floor,
        launchAt: current.launchAt,
        endAt: current.endAt,
        notes: current.notes,
      }),
      loggable(fields),
    );
    const itemDiff = diffItems(snapshot(beforeItems), snapshot(afterItems));
    if (fieldDiff || itemDiff) {
      await tx.activity.record({
        ...staffActor(auth),
        entityType: 'drop',
        entityId: dropId,
        action: 'drop.updated',
        subject: fields.name,
        diff: {
          before: fieldDiff?.before ?? {},
          after: { ...(fieldDiff?.after ?? {}), ...(itemDiff ? { items: itemDiff } : {}) },
        },
      });
    }
  });

  await refreshDropProducts(ctx, auth, dropId);
  return getDropDetail(auth.scope, dropId, ctx.now());
}

/**
 * Server-side state machine. The table in @drop-planner/shared decides what is legal
 * (InvalidTransitionError → 409); these guards add the business preconditions.
 */
export async function transitionDrop(
  ctx: AppContext,
  auth: AuthContext,
  dropId: number,
  to: DropStatus,
): Promise<DropDetail> {
  const drop = await auth.scope.drops.findById(dropId);
  if (!drop) throw notFound('Drop');
  assertTransition(drop.status, to);

  const now = ctx.now();
  if (to === 'scheduled' || to === 'live') {
    const items = await auth.scope.drops.listItems(dropId);
    if (items.length === 0) {
      throw new AppError(
        'INVALID_TRANSITION',
        'Add at least one product before scheduling this drop.',
      );
    }
    if (drop.endAt <= now) {
      throw new AppError(
        'INVALID_TRANSITION',
        'This drop’s end date has passed. Move the dates first.',
      );
    }
  }

  await auth.scope.transaction(async (tx) => {
    if (!(await tx.drops.setStatus(dropId, drop.status, to))) {
      throw new AppError(
        'INVALID_TRANSITION',
        'This drop changed while you were looking at it. Reload and try again.',
      );
    }
    await tx.activity.record({
      ...staffActor(auth),
      entityType: 'drop',
      entityId: dropId,
      action: 'drop.status_changed',
      subject: drop.name,
      diff: { before: { status: drop.status }, after: { status: to } },
    });
  });
  return getDropDetail(auth.scope, dropId, now);
}
