import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/**
 * Environment, validated once at startup so a missing secret fails fast with a clear
 * message instead of a confusing OAuth error later.
 *
 * `shopify app dev` injects SHOPIFY_API_KEY, SHOPIFY_API_SECRET, SCOPES, HOST and the
 * ports. app/.env fills in the rest; Node's loader never overrides variables that are
 * already set, so the CLI's values win.
 */
const appEnvFile = fileURLToPath(new URL('../../.env', import.meta.url));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  SHOPIFY_API_KEY: z.string().min(1, 'SHOPIFY_API_KEY is required (Dev Dashboard → Client ID)'),
  SHOPIFY_API_SECRET: z
    .string()
    .min(1, 'SHOPIFY_API_SECRET is required (Dev Dashboard → Client secret)'),
  SCOPES: z.string().min(1).default('read_products,read_inventory,read_orders'),
  /** Public https URL of the app. The CLI sets HOST (and APP_URL) to the tunnel. */
  HOST: z.url({ protocol: /^https?$/ }),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  TOKEN_ENCRYPTION_KEY: z.string().min(1, 'TOKEN_ENCRYPTION_KEY is required'),
  COOKIE_SECRET: z.string().min(16, 'COOKIE_SECRET must be at least 16 characters'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  SCHEDULER_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
});

export interface Config {
  nodeEnv: 'development' | 'test' | 'production';
  apiKey: string;
  apiSecret: string;
  scopes: string[];
  appUrl: string;
  port: number;
  databaseUrl: string;
  tokenEncryptionKey: string;
  cookieSecret: string;
  logLevel: z.infer<typeof envSchema>['LOG_LEVEL'];
  schedulerEnabled: boolean;
}

export function parseConfig(env: NodeJS.ProcessEnv): Config {
  const result = envSchema.safeParse({
    ...env,
    HOST: env.HOST ?? env.APP_URL,
    PORT: env.BACKEND_PORT ?? env.PORT,
  });
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${problems.join('\n')}`);
  }
  const e = result.data;
  return {
    nodeEnv: e.NODE_ENV,
    apiKey: e.SHOPIFY_API_KEY,
    apiSecret: e.SHOPIFY_API_SECRET,
    scopes: e.SCOPES.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    appUrl: e.HOST.replace(/\/$/, ''),
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    tokenEncryptionKey: e.TOKEN_ENCRYPTION_KEY,
    cookieSecret: e.COOKIE_SECRET,
    logLevel: e.LOG_LEVEL,
    schedulerEnabled: e.SCHEDULER_ENABLED,
  };
}

export function loadConfig(): Config {
  if (existsSync(appEnvFile)) process.loadEnvFile(appEnvFile);
  return parseConfig(process.env);
}
