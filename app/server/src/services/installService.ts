import { Session } from '@shopify/shopify-api';
import type { AppContext } from '../lib/context';
import { forShop } from '../db/scoped';
import { DrizzleSessionStorage, offlineSessionId } from '../db/sessionStorage';
import { shopsRepository, type ShopRow } from '../db/shops';
import { getDb } from '../db/client';
import { syncCatalog } from './syncService';
import { ensureWebhooks } from './webhookRegistration';
import type { TokenSet } from './oauthClient';
import { encryptTokens } from './tokenService';

/**
 * After the install is persisted: subscribe to webhooks, then pull the catalog.
 * Explicit list (no plugin registry) so the whole install path reads top to bottom.
 */
const postInstallSteps: { name: string; run(ctx: AppContext, shop: ShopRow): Promise<unknown> }[] =
  [
    { name: 'webhooks.register', run: (ctx, shop) => ensureWebhooks(ctx, shop.shopDomain) },
    { name: 'catalog.sync', run: (ctx, shop) => syncCatalog(ctx, shop, { mode: 'full' }) },
  ];

export interface InstallResult {
  shop: ShopRow;
  /** `reauthorized`: already installed and synced, the merchant only signed in again. */
  kind: 'installed' | 'reinstalled' | 'reauthorized';
}

/**
 * Step 6 of the code grant. In one transaction: upsert the shop with the encrypted
 * offline token pair, store the offline session, create default settings (first install
 * only) and log it. Post-install steps then run outside the transaction: a slow or
 * failing catalog sync must not undo a valid install. Failures are logged and can be
 * retried from the app ("Resync catalog").
 *
 * The code grant also runs for a shop that is already installed (new scopes, a refused
 * token). That is not an install: it must not run the full sync, which replaces stock.
 * An install is a new shop, one that uninstalled, or one that never finished a full sync.
 */
export async function completeInstall(
  ctx: AppContext,
  input: { shopDomain: string; tokens: TokenSet },
): Promise<InstallResult> {
  const now = ctx.now();
  const result = await getDb().transaction(async (tx) => {
    const shops = shopsRepository(tx);
    const existing = await shops.findByDomain(input.shopDomain);
    const kind: InstallResult['kind'] = existing?.uninstalledAt
      ? 'reinstalled'
      : existing?.lastSyncedAt
        ? 'reauthorized'
        : 'installed';
    const shop = await shops.upsertInstalled({
      shopDomain: input.shopDomain,
      tokens: encryptTokens(ctx.cipher, input.tokens),
      scopes: input.tokens.scope,
      at: kind === 'reauthorized' && existing ? existing.installedAt : now,
    });
    await new DrizzleSessionStorage(tx, ctx.cipher).storeSession(
      new Session({
        id: offlineSessionId(input.shopDomain),
        shop: input.shopDomain,
        state: '',
        isOnline: false,
        scope: input.tokens.scope,
        accessToken: input.tokens.accessToken,
        expires: input.tokens.expiresAt,
      }),
    );
    const scope = forShop(shop.id, tx);
    await scope.settings.ensureDefaults();
    await scope.activity.record({
      actorType: 'system',
      actorId: 'oauth',
      entityType: 'shop',
      entityId: shop.id,
      action: `app.${kind}`,
      diff: {
        before: existing ? { uninstalledAt: existing.uninstalledAt?.toISOString() ?? null } : null,
        after: { scopes: input.tokens.scope },
      },
    });
    return { shop, kind };
  });

  // Webhooks are reconciled on every sign-in; the catalog is pulled only on an install.
  const steps = postInstallSteps.filter(
    (step) => result.kind !== 'reauthorized' || step.name !== 'catalog.sync',
  );
  for (const step of steps) {
    try {
      await step.run(ctx, result.shop);
    } catch (error) {
      ctx.logger.error(
        { err: error, step: step.name, shop: input.shopDomain },
        'post-install step failed',
      );
      await ctx.scopeFor(result.shop.id).activity.record({
        actorType: 'system',
        actorId: 'oauth',
        entityType: 'shop',
        entityId: result.shop.id,
        action: `${step.name}.failed`,
      });
    }
  }
  return result;
}
