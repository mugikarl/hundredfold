import { z } from 'zod';
import { AppError } from '../lib/errors';

/** Step 5 of the code grant: swap the one-time code for an offline access token. */
export interface OAuthClient {
  exchangeCode(shopDomain: string, code: string): Promise<{ accessToken: string; scope: string }>;
}

const tokenResponse = z.object({ access_token: z.string().min(1), scope: z.string() });

export function createOAuthClient(apiKey: string, apiSecret: string): OAuthClient {
  return {
    async exchangeCode(shopDomain, code) {
      const response = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ client_id: apiKey, client_secret: apiSecret, code }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        throw new AppError(
          'SHOPIFY_UPSTREAM',
          `Shopify rejected the authorization code (HTTP ${response.status}).`,
        );
      }
      const parsed = tokenResponse.safeParse(await response.json());
      if (!parsed.success) {
        throw new AppError('SHOPIFY_UPSTREAM', 'Unexpected token response from Shopify.');
      }
      return { accessToken: parsed.data.access_token, scope: parsed.data.scope };
    },
  };
}
