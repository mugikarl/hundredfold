import type { TokenCipher } from '../lib/crypto';
import { AppError } from '../lib/errors';
import type { Logger } from '../lib/logger';
import type { EncryptedTokens, ShopRow, shopsRepository } from '../db/shops';
import { TokenRevokedError, type OAuthClient, type TokenSet } from './oauthClient';

/** Renew this long before expiry, so a slow request never starts with a dying token. */
export const REFRESH_MARGIN_MS = 5 * 60 * 1000;

export type AccessTokenProvider = (shopDomain: string) => Promise<string>;

export const encryptTokens = (cipher: TokenCipher, t: TokenSet): EncryptedTokens => ({
  accessTokenEnc: cipher.encrypt(t.accessToken),
  accessTokenExpiresAt: t.expiresAt,
  refreshTokenEnc: cipher.encrypt(t.refreshToken),
  refreshTokenExpiresAt: t.refreshTokenExpiresAt,
});

/**
 * Hands out a usable offline access token for a shop, renewing it first when needed:
 *
 * - valid for more than REFRESH_MARGIN_MS → used as is
 * - expiring soon → refreshed with the refresh token (which rotates: the new pair is saved)
 * - no expiry recorded → a legacy non-expiring token from before `expiring=1`; migrated
 *   once by token exchange, no reinstall needed
 * - Shopify refuses the refresh or migration → the stored grant is cleared, so the next
 *   admin request sends the merchant through OAuth again
 *
 * Renewals are single-flight per shop: Shopify retires a pair when another one is
 * issued, so two concurrent refreshes would invalidate each other. The lock is
 * in-process, which matches this app's single server process.
 */
export function createAccessTokenProvider(deps: {
  shops: ReturnType<typeof shopsRepository>;
  cipher: TokenCipher;
  oauth: OAuthClient;
  logger: Logger;
  now: () => Date;
}): AccessTokenProvider {
  const inFlight = new Map<string, Promise<string>>();

  async function renew(shop: ShopRow): Promise<string> {
    const legacy = shop.accessTokenExpiresAt === null;
    try {
      const tokens = legacy
        ? await deps.oauth.migrateLegacyToken(shop.shopDomain, decrypt(shop.accessTokenEnc))
        : await deps.oauth.refresh(shop.shopDomain, decrypt(shop.refreshTokenEnc));
      await deps.shops.saveTokens(shop.id, encryptTokens(deps.cipher, tokens), tokens.scope);
      deps.logger.info(
        { shop: shop.shopDomain, expiresAt: tokens.expiresAt.toISOString() },
        legacy ? 'oauth: migrated to an expiring offline token' : 'oauth: refreshed offline token',
      );
      return tokens.accessToken;
    } catch (error) {
      if (error instanceof TokenRevokedError) {
        deps.logger.warn(
          { shop: shop.shopDomain, err: error },
          'oauth: grant revoked; reauth needed',
        );
        await deps.shops.clearTokens(shop.id);
      }
      throw error;
    }
  }

  function decrypt(value: string | null): string {
    if (!value) throw new TokenRevokedError('No stored token to renew.');
    return deps.cipher.decrypt(value);
  }

  return async (shopDomain) => {
    const shop = await deps.shops.findInstalledByDomain(shopDomain);
    if (!shop?.accessTokenEnc) {
      throw new AppError(
        'FORBIDDEN',
        `No offline token for ${shopDomain}; open the app to reconnect.`,
      );
    }
    const expiresAt = shop.accessTokenExpiresAt?.getTime();
    if (expiresAt !== undefined && expiresAt - deps.now().getTime() > REFRESH_MARGIN_MS) {
      return deps.cipher.decrypt(shop.accessTokenEnc);
    }

    const pending = inFlight.get(shopDomain);
    if (pending) return pending;
    const renewal = renew(shop).finally(() => inFlight.delete(shopDomain));
    inFlight.set(shopDomain, renewal);
    return renewal;
  };
}
