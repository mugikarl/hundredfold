import { Session, type Shopify } from '@shopify/shopify-api';
import { offlineSessionId } from '../db/sessionStorage';
import type { AccessTokenProvider } from '../services/tokenService';
import { AppError } from './errors';

/**
 * The slice of the Admin GraphQL API the app uses. Behind an interface so services and
 * webhook handlers can be tested with a fake that answers canned responses.
 */
export interface AdminApi {
  request<T>(query: string, variables?: Record<string, unknown>): Promise<T>;
}

export type AdminApiFactory = (shopDomain: string) => Promise<AdminApi>;

interface GraphqlErrorLike {
  message?: string;
  response?: unknown;
  body?: { errors?: unknown };
}

export function createAdminApiFactory(
  shopify: Shopify,
  accessToken: AccessTokenProvider,
): AdminApiFactory {
  return async (shopDomain) => {
    // A fresh token per client: the provider refreshes it when it is about to expire.
    const session = new Session({
      id: offlineSessionId(shopDomain),
      shop: shopDomain,
      state: '',
      isOnline: false,
      accessToken: await accessToken(shopDomain),
    });
    const client = new shopify.clients.Graphql({ session });

    return {
      async request<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
        try {
          // The client retries throttled (429) and 5xx responses itself.
          const response = await client.request<T>(query, {
            ...(variables ? { variables } : {}),
            retries: 2,
          });
          if (!response.data) throw new Error('empty GraphQL response');
          return response.data;
        } catch (error) {
          const detail = (error as GraphqlErrorLike).message ?? 'unknown error';
          throw new AppError('SHOPIFY_UPSTREAM', `Shopify Admin API request failed: ${detail}`);
        }
      },
    };
  };
}

/** Numeric id → GraphQL GID (webhook payloads use numeric REST ids). */
export const toGid = (
  type: 'Product' | 'ProductVariant' | 'InventoryItem' | 'Order',
  id: number | string,
) => `gid://shopify/${type}/${id}`;

/** GraphQL Money scalars arrive as decimal strings. */
export const moneyToNumber = (value: string | number | null | undefined): number => {
  const n = typeof value === 'number' ? value : Number.parseFloat(value ?? '0');
  return Number.isFinite(n) ? n : 0;
};
