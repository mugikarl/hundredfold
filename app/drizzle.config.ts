import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

// drizzle-kit does not read .env on its own; Node's built-in loader does.
if (existsSync('.env')) process.loadEnvFile('.env');

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set (copy .env.example to .env)');

export default defineConfig({
  dialect: 'mysql',
  schema: './drizzle/schema.ts',
  // Generated SQL migrations are committed; `npm run db:migrate` applies them.
  out: './drizzle/migrations',
  dbCredentials: { url },
  strict: true,
  verbose: true,
});
