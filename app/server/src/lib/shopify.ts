import '@shopify/shopify-api/adapters/node';
import { ApiVersion, LogSeverity, shopifyApi, type Shopify } from '@shopify/shopify-api';
import type { Config } from '../config';
import type { Logger } from './logger';

export type { Shopify };

/** Admin API version used for GraphQL and webhooks (keep in step with shopify.app.toml). */
export const API_VERSION = ApiVersion.October26;

/**
 * The library is used for primitives only (HMAC checks, shop-domain sanitising, the
 * GraphQL client, webhook validation). The OAuth flow itself is written out in
 * routes/auth.ts so each step is visible.
 */
export function createShopify(config: Config, logger: Logger): Shopify {
  return shopifyApi({
    apiKey: config.apiKey,
    apiSecretKey: config.apiSecret,
    scopes: config.scopes,
    hostName: new URL(config.appUrl).host,
    hostScheme: new URL(config.appUrl).protocol === 'http:' ? 'http' : 'https',
    apiVersion: API_VERSION,
    isEmbeddedApp: true,
    logger: {
      level: LogSeverity.Warning,
      log: (severity, message) => {
        if (severity === LogSeverity.Error) logger.error({ source: 'shopify-api' }, message);
        else logger.warn({ source: 'shopify-api' }, message);
        return Promise.resolve();
      },
    },
  });
}
