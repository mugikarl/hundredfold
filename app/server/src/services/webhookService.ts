import { eq } from 'drizzle-orm';
import { getDb, isDuplicateKeyError, schema } from '../db/client';
import { forShop } from '../db/scoped';
import { DrizzleSessionStorage } from '../db/sessionStorage';
import { shopsRepository } from '../db/shops';
import type { AppContext } from '../lib/context';
import { AppError } from '../lib/errors';
import { WEBHOOK_HANDLERS } from '../webhooks';
import type { WebhookMeta } from '../webhooks/types';

export type WebhookOutcome = 'processed' | 'duplicate' | 'ignored';

class AlreadyProcessed extends Error {}

/**
 * Processes one verified webhook exactly once.
 *
 *   1. pick the handler by topic; validate the payload (only the fields we use)
 *   2. find the shop; skip shops we do not know, and non-lifecycle topics for
 *      uninstalled shops
 *   3. cheap duplicate check (most retries stop here, before any Admin API call)
 *   4. handler.prepare: network I/O, outside any transaction
 *   5. one transaction: INSERT processed_webhooks(webhook_id) + handler.apply.
 *      A concurrent duplicate loses on the primary key and rolls back; a handler
 *      failure rolls back the id too, so Shopify's retry is processed normally.
 */
export async function processWebhook(
  ctx: AppContext,
  meta: WebhookMeta,
  rawBody: Buffer,
): Promise<WebhookOutcome> {
  const handler = WEBHOOK_HANDLERS[meta.topic];
  if (!handler) return 'ignored';

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody.toString('utf8'));
  } catch {
    throw new AppError('VALIDATION_FAILED', 'Webhook body is not JSON.');
  }
  const payload = handler.schema.parse(parsedJson);

  const shop = await ctx.shops.findByDomain(meta.shopDomain);
  if (!shop || (shop.uninstalledAt && !handler.allowUninstalled)) return 'ignored';

  const db = getDb();
  const [seen] = await db
    .select({ id: schema.processedWebhooks.webhookId })
    .from(schema.processedWebhooks)
    .where(eq(schema.processedWebhooks.webhookId, meta.webhookId));
  if (seen) return 'duplicate';

  const prepared = handler.prepare ? await handler.prepare({ ctx, shop, payload }) : undefined;

  try {
    await db.transaction(async (tx) => {
      try {
        await tx.insert(schema.processedWebhooks).values({
          webhookId: meta.webhookId,
          shopDomain: meta.shopDomain,
          topic: meta.topic,
        });
      } catch (error) {
        if (isDuplicateKeyError(error)) throw new AlreadyProcessed();
        throw error;
      }
      await handler.apply({
        ctx,
        scope: forShop(shop.id, tx),
        shops: shopsRepository(tx),
        sessionStorage: new DrizzleSessionStorage(tx, ctx.cipher),
        shop,
        payload,
        prepared,
        meta,
      });
    });
  } catch (error) {
    if (error instanceof AlreadyProcessed) return 'duplicate';
    throw error;
  }
  return 'processed';
}
