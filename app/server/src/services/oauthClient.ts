import { z } from 'zod';
import { AppError } from '../lib/errors';

/**
 * Shopify's token endpoint (POST /admin/oauth/access_token), used three ways:
 *
 * - `exchangeCode`: step 5 of the code grant, the one-time code for an offline token.
 * - `refresh`: a new access token from the refresh token, before the old one expires.
 * - `migrateLegacyToken`: a token exchange that trades a non-expiring offline token
 *   (issued before this app asked for `expiring=1`) for an expiring pair, no reinstall.
 *
 * All three ask for an EXPIRING offline token: Shopify's Admin API no longer accepts
 * non-expiring ones. The access token lasts ~1 hour; the refresh token ~90 days and
 * rotates on every refresh.
 */
export interface TokenSet {
  accessToken: string;
  scope: string;
  expiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

export interface OAuthClient {
  exchangeCode(shopDomain: string, code: string): Promise<TokenSet>;
  refresh(shopDomain: string, refreshToken: string): Promise<TokenSet>;
  migrateLegacyToken(shopDomain: string, legacyToken: string): Promise<TokenSet>;
}

const tokenResponse = z.object({
  access_token: z.string().min(1),
  scope: z.string(),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1),
  refresh_token_expires_in: z.number().int().positive(),
});

const OFFLINE_TOKEN_TYPE = 'urn:shopify:params:oauth:token-type:offline-access-token';

/** The stored grant can't be used any more: the merchant has to go through OAuth again. */
export class TokenRevokedError extends AppError {
  constructor(message: string) {
    super('UNAUTHORIZED', message);
    this.name = 'TokenRevokedError';
  }
}

export function createOAuthClient(
  apiKey: string,
  apiSecret: string,
  now: () => Date = () => new Date(),
): OAuthClient {
  async function requestToken(
    shopDomain: string,
    params: Record<string, string>,
    what: string,
  ): Promise<TokenSet> {
    const response = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ client_id: apiKey, client_secret: apiSecret, ...params }),
      signal: AbortSignal.timeout(10_000),
    });
    // 400/401 mean the code, refresh token or legacy token is no longer valid. Retrying
    // the same request won't help, so the caller sends the merchant back through OAuth.
    if (response.status === 400 || response.status === 401) {
      throw new TokenRevokedError(`Shopify rejected the ${what} (HTTP ${response.status}).`);
    }
    if (!response.ok) {
      throw new AppError(
        'SHOPIFY_UPSTREAM',
        `Shopify rejected the ${what} (HTTP ${response.status}).`,
      );
    }
    const parsed = tokenResponse.safeParse(await response.json());
    if (!parsed.success) {
      throw new AppError('SHOPIFY_UPSTREAM', 'Unexpected token response from Shopify.');
    }
    const at = now().getTime();
    return {
      accessToken: parsed.data.access_token,
      scope: parsed.data.scope,
      expiresAt: new Date(at + parsed.data.expires_in * 1000),
      refreshToken: parsed.data.refresh_token,
      refreshTokenExpiresAt: new Date(at + parsed.data.refresh_token_expires_in * 1000),
    };
  }

  return {
    exchangeCode: (shopDomain, code) =>
      requestToken(shopDomain, { code, expiring: '1' }, 'authorization code'),

    refresh: (shopDomain, refreshToken) =>
      requestToken(
        shopDomain,
        { grant_type: 'refresh_token', refresh_token: refreshToken },
        'refresh token',
      ),

    migrateLegacyToken: (shopDomain, legacyToken) =>
      requestToken(
        shopDomain,
        {
          grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
          subject_token: legacyToken,
          subject_token_type: OFFLINE_TOKEN_TYPE,
          requested_token_type: OFFLINE_TOKEN_TYPE,
          expiring: '1',
        },
        'stored access token',
      ),
  };
}
