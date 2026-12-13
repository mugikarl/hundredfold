import { describe, expect, it } from 'vitest';
import { parseConfig } from './config';

const base = {
  SHOPIFY_API_KEY: 'k',
  SHOPIFY_API_SECRET: 's',
  HOST: 'https://abc.trycloudflare.com/',
  DATABASE_URL: 'mysql://x',
  TOKEN_ENCRYPTION_KEY: 'key',
  COOKIE_SECRET: '0123456789abcdef',
};

describe('parseConfig', () => {
  it('normalises the app URL and scopes, and prefers the CLI backend port', () => {
    const config = parseConfig({
      ...base,
      SCOPES: 'read_products, read_orders',
      BACKEND_PORT: '4567',
    });
    expect(config.appUrl).toBe('https://abc.trycloudflare.com');
    expect(config.scopes).toEqual(['read_products', 'read_orders']);
    expect(config.port).toBe(4567);
    expect(config.schedulerEnabled).toBe(true);
  });

  it('falls back to APP_URL when HOST is absent', () => {
    const { HOST: _host, ...rest } = base;
    expect(parseConfig({ ...rest, APP_URL: 'https://x.example' }).appUrl).toBe('https://x.example');
  });

  it('lists every missing variable at once', () => {
    expect(() => parseConfig({})).toThrow(
      /SHOPIFY_API_KEY[\s\S]*SHOPIFY_API_SECRET[\s\S]*DATABASE_URL/,
    );
  });
});
