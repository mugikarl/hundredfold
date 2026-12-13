import type { Config } from '../config';
import { getDb } from '../db/client';
import { forShop, type ShopScope } from '../db/scoped';
import { DrizzleSessionStorage } from '../db/sessionStorage';
import { shopsRepository } from '../db/shops';
import { createOAuthClient, type OAuthClient } from '../services/oauthClient';
import { createTokenCipher, type TokenCipher } from './crypto';
import { createLogger, type Logger } from './logger';
import { createShopify, type Shopify } from './shopify';

/**
 * Everything a request handler, webhook or job may use, built once at startup and
 * passed in explicitly (no module-level singletons in handlers), which is also how
 * tests swap in a fake OAuth client or a fixed clock.
 *
 * Note what is *not* here: the raw database. Tenant data is reached through
 * `scopeFor(shopId)`; the shops table (the tenant root) through `shops`.
 */
export interface AppContext {
  config: Config;
  logger: Logger;
  shopify: Shopify;
  cipher: TokenCipher;
  sessionStorage: DrizzleSessionStorage;
  shops: ReturnType<typeof shopsRepository>;
  scopeFor(shopId: number): ShopScope;
  oauth: OAuthClient;
  now(): Date;
}

export function createContext(config: Config, overrides: Partial<AppContext> = {}): AppContext {
  const logger =
    overrides.logger ?? createLogger(config.logLevel, config.nodeEnv === 'development');
  const cipher = createTokenCipher(config.tokenEncryptionKey);
  const db = getDb();
  return {
    config,
    logger,
    shopify: createShopify(config, logger),
    cipher,
    sessionStorage: new DrizzleSessionStorage(db, cipher),
    shops: shopsRepository(db),
    scopeFor: (shopId) => forShop(shopId, db),
    oauth: createOAuthClient(config.apiKey, config.apiSecret),
    now: () => new Date(),
    ...overrides,
  };
}
