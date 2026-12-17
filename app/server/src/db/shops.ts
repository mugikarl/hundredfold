import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { schema, type DbOrTx } from './client';

const { shops } = schema;
export type ShopRow = typeof shops.$inferSelect;

/** An expiring offline token pair, already encrypted with the token cipher. */
export interface EncryptedTokens {
  accessTokenEnc: string;
  accessTokenExpiresAt: Date;
  refreshTokenEnc: string;
  refreshTokenExpiresAt: Date;
}

const tokenValues = (t: EncryptedTokens) => ({
  accessTokenEnc: t.accessTokenEnc,
  accessTokenExpiresAt: t.accessTokenExpiresAt,
  refreshTokenEnc: t.refreshTokenEnc,
  refreshTokenExpiresAt: t.refreshTokenExpiresAt,
});

const NO_TOKENS = {
  accessTokenEnc: null,
  accessTokenExpiresAt: null,
  refreshTokenEnc: null,
  refreshTokenExpiresAt: null,
};

/**
 * The tenant root. Unlike everything else these lookups are by shop domain, because
 * that is all an OAuth callback, session token `dest` or webhook header gives us.
 */
export function shopsRepository(db: DbOrTx) {
  return {
    async findById(shopId: number): Promise<ShopRow | null> {
      const [row] = await db.select().from(shops).where(eq(shops.id, shopId));
      return row ?? null;
    },

    async findByDomain(shopDomain: string): Promise<ShopRow | null> {
      const [row] = await db.select().from(shops).where(eq(shops.shopDomain, shopDomain));
      return row ?? null;
    },

    async findInstalledByDomain(shopDomain: string): Promise<ShopRow | null> {
      const [row] = await db
        .select()
        .from(shops)
        .where(and(eq(shops.shopDomain, shopDomain), isNull(shops.uninstalledAt)));
      return row ?? null;
    },

    async listInstalled(): Promise<ShopRow[]> {
      return db.select().from(shops).where(isNull(shops.uninstalledAt));
    },

    /** Install or reinstall: store the encrypted tokens and clear any uninstall mark. */
    async upsertInstalled(input: {
      shopDomain: string;
      tokens: EncryptedTokens;
      scopes: string;
      at: Date;
    }): Promise<ShopRow> {
      const tokenColumns = tokenValues(input.tokens);
      await db
        .insert(shops)
        .values({
          shopDomain: input.shopDomain,
          ...tokenColumns,
          scopes: input.scopes,
          installedAt: input.at,
        })
        .onDuplicateKeyUpdate({
          set: {
            ...tokenColumns,
            scopes: input.scopes,
            installedAt: input.at,
            uninstalledAt: null,
          },
        });
      const row = await this.findByDomain(input.shopDomain);
      if (!row) throw new Error('shop row missing after upsert');
      return row;
    },

    /** A refreshed or migrated pair replaces the stored one (refresh tokens rotate). */
    async saveTokens(shopId: number, tokens: EncryptedTokens, scopes: string): Promise<void> {
      await db
        .update(shops)
        .set({ ...tokenValues(tokens), scopes })
        .where(eq(shops.id, shopId));
    },

    /**
     * Shopify refused the stored grant. Dropping it makes the session-token middleware
     * send the merchant back through OAuth on their next request.
     */
    async clearTokens(shopId: number): Promise<void> {
      await db.update(shops).set(NO_TOKENS).where(eq(shops.id, shopId));
    },

    async markUninstalled(shopId: number, at: Date): Promise<void> {
      await db
        .update(shops)
        .set({ uninstalledAt: at, ...NO_TOKENS })
        .where(eq(shops.id, shopId));
    },

    async markSynced(shopId: number, at: Date): Promise<void> {
      await db.update(shops).set({ lastSyncedAt: at }).where(eq(shops.id, shopId));
    },

    /** A webhook or sync wrote products or stock. */
    async markCatalogUpdated(shopId: number, at: Date): Promise<void> {
      await db.update(shops).set({ catalogUpdatedAt: at }).where(eq(shops.id, shopId));
    },

    /** shop/redact: deletes the shop and, through ON DELETE CASCADE, all of its data. */
    async deleteWithAllData(shopId: number): Promise<void> {
      await db.delete(shops).where(eq(shops.id, shopId));
    },

    /**
     * Claims the per-shop recompute lock. Returns false when another run holds it.
     * Atomic: the UPDATE's WHERE is the check, so two callers cannot both succeed.
     */
    async claimRecomputeLock(shopId: number, now: Date, ttlMs: number): Promise<boolean> {
      const [result] = await db
        .update(shops)
        .set({ recomputeLockedUntil: new Date(now.getTime() + ttlMs) })
        .where(
          and(
            eq(shops.id, shopId),
            or(isNull(shops.recomputeLockedUntil), lt(shops.recomputeLockedUntil, now)),
          ),
        );
      return result.affectedRows === 1;
    },

    async releaseRecomputeLock(shopId: number): Promise<void> {
      await db.update(shops).set({ recomputeLockedUntil: null }).where(eq(shops.id, shopId));
    },

    /** Lightweight health probe. */
    async ping(): Promise<void> {
      await db.execute(sql`SELECT 1`);
    },
  };
}
