import { Session } from '@shopify/shopify-api';
import type { SessionStorage } from '@shopify/shopify-app-session-storage';
import { eq, inArray } from 'drizzle-orm';
import type { TokenCipher } from '../lib/crypto';
import { schema, type DbOrTx } from './client';

const { sessions, shops } = schema;

/**
 * Drizzle-backed implementation of the library's SessionStorage interface.
 *
 * One secret, one place: an offline session's access token lives (encrypted) in
 * `shops.access_token_enc`, the tenant record; the `sessions` row holds only metadata
 * (scope, state, expiry). loadSession joins the two. This app only requests offline
 * tokens; the online-token column exists for completeness and is also encrypted.
 */
export class DrizzleSessionStorage implements SessionStorage {
  constructor(
    private readonly db: DbOrTx,
    private readonly cipher: TokenCipher,
  ) {}

  async storeSession(session: Session): Promise<boolean> {
    const token = session.accessToken ? this.cipher.encrypt(session.accessToken) : null;
    if (!session.isOnline && token) {
      const [result] = await this.db
        .update(shops)
        .set({ accessTokenEnc: token, scopes: session.scope ?? '' })
        .where(eq(shops.shopDomain, session.shop));
      // The install service creates the shop first; no shop row means nothing to attach to.
      if (result.affectedRows === 0) return false;
    }
    const values = {
      shopDomain: session.shop,
      state: session.state,
      isOnline: session.isOnline,
      scope: session.scope ?? null,
      expiresAt: session.expires ?? null,
      accessTokenEnc: session.isOnline ? token : null,
    };
    await this.db
      .insert(sessions)
      .values({ id: session.id, ...values })
      .onDuplicateKeyUpdate({ set: values });
    return true;
  }

  async loadSession(id: string): Promise<Session | undefined> {
    const [row] = await this.db
      .select({ session: sessions, shopToken: shops.accessTokenEnc })
      .from(sessions)
      .leftJoin(shops, eq(shops.shopDomain, sessions.shopDomain))
      .where(eq(sessions.id, id));
    if (!row) return undefined;
    const encrypted = row.session.isOnline ? row.session.accessTokenEnc : row.shopToken;
    // An uninstalled shop has no token: treat the session as gone.
    if (!encrypted) return undefined;
    return new Session({
      id: row.session.id,
      shop: row.session.shopDomain,
      state: row.session.state,
      isOnline: row.session.isOnline,
      ...(row.session.scope ? { scope: row.session.scope } : {}),
      ...(row.session.expiresAt ? { expires: row.session.expiresAt } : {}),
      accessToken: this.cipher.decrypt(encrypted),
    });
  }

  async deleteSession(id: string): Promise<boolean> {
    await this.db.delete(sessions).where(eq(sessions.id, id));
    return true;
  }

  async deleteSessions(ids: string[]): Promise<boolean> {
    if (ids.length > 0) await this.db.delete(sessions).where(inArray(sessions.id, ids));
    return true;
  }

  async findSessionsByShop(shop: string): Promise<Session[]> {
    const rows = await this.db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.shopDomain, shop));
    const loaded = await Promise.all(rows.map((r) => this.loadSession(r.id)));
    return loaded.filter((s): s is Session => s !== undefined);
  }
}

/** Offline session id convention used by @shopify/shopify-api. */
export const offlineSessionId = (shopDomain: string) => `offline_${shopDomain}`;
