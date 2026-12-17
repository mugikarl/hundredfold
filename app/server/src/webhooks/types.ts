import type { z } from 'zod';
import type { ShopScope } from '../db/scoped';
import type { DrizzleSessionStorage } from '../db/sessionStorage';
import type { ShopRow, shopsRepository } from '../db/shops';
import type { AppContext } from '../lib/context';

export interface WebhookMeta {
  topic: string;
  webhookId: string;
  shopDomain: string;
}

/**
 * A webhook handler in two phases:
 * - `prepare` (optional) does network I/O such as an Admin API read, *before* any
 *   database transaction is opened, so a slow Shopify call never holds row locks;
 * - `apply` does all database writes inside the transaction that also records the
 *   webhook id, so "processed" and "its effects" commit or roll back together.
 */
export interface WebhookHandler<TPayload, TPrepared = undefined> {
  schema: z.ZodType<TPayload>;
  /** Still handled after uninstall (app/uninstalled, GDPR topics). */
  allowUninstalled?: boolean;
  prepare?(input: { ctx: AppContext; shop: ShopRow; payload: TPayload }): Promise<TPrepared>;
  apply(input: {
    ctx: AppContext;
    /** Tenant repositories bound to the webhook's transaction. */
    scope: ShopScope;
    /** Tenant-root repository and session storage, bound to the same transaction. */
    shops: ReturnType<typeof shopsRepository>;
    sessionStorage: DrizzleSessionStorage;
    shop: ShopRow;
    payload: TPayload;
    prepared: TPrepared;
    meta: WebhookMeta;
  }): Promise<void | AfterCommit>;
}

/** Work returned by `apply` that must only happen once its transaction has committed. */
export type AfterCommit = () => void;

/** Erases the generics so handlers can live in one lookup table. */
export type AnyWebhookHandler = WebhookHandler<unknown, unknown>;

export function defineHandler<P, R = undefined>(handler: WebhookHandler<P, R>): AnyWebhookHandler {
  // Method parameters are bivariant, so a typed handler fits the erased table type.
  return handler;
}
