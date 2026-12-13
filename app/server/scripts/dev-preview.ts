/**
 * npm run dev:preview -- --shop <store>.myshopify.com
 *
 * Runs the app locally WITHOUT Shopify: the API server with DEV_PREVIEW_SHOP set and
 * Vite with VITE_DEV_PREVIEW=1, so http://127.0.0.1:5174 shows the real screens on the
 * shop's local (seeded) data. For building and auditing the UI before the app exists
 * in the Dev Dashboard. See server/src/middleware/devPreview.ts for how it is fenced in;
 * it cannot be turned on in production.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { shop: { type: 'string' } } });
const shop = values.shop ?? process.env.DEV_PREVIEW_SHOP;
if (!shop) {
  console.error(
    'Usage: npm run dev:preview -- --shop <store>.myshopify.com  (seed it first: npm run db:seed)',
  );
  process.exit(1);
}

const appRoot = fileURLToPath(new URL('../..', import.meta.url));
const FRONTEND_PORT = '5174';
const BACKEND_PORT = '3901';
const url = `http://127.0.0.1:${FRONTEND_PORT}`;

const { HOST: _host, APP_URL: _appUrl, ...baseEnv } = process.env;
const children: ChildProcess[] = [
  spawn('npm', ['run', 'dev', '-w', 'server'], {
    cwd: appRoot,
    stdio: 'inherit',
    env: {
      ...baseEnv,
      NODE_ENV: 'development',
      // Placeholders: the preview never talks to Shopify.
      SHOPIFY_API_KEY: 'dev-preview',
      SHOPIFY_API_SECRET: 'dev-preview',
      HOST: url,
      BACKEND_PORT,
      DEV_PREVIEW_SHOP: shop,
    },
  }),
  spawn('npm', ['run', 'dev', '-w', 'web'], {
    cwd: appRoot,
    stdio: 'inherit',
    env: {
      ...baseEnv,
      FRONTEND_PORT,
      BACKEND_PORT,
      VITE_DEV_PREVIEW: '1',
      SHOPIFY_API_KEY: 'dev-preview',
    },
  }),
];

console.log(
  `\n  Drop Planner dev preview for ${shop}: ${url}\n  (local only, seeded data, no Shopify session)\n`,
);

const stop = () => {
  for (const child of children) child.kill('SIGTERM');
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) {
  child.on('exit', (code) => {
    stop();
    process.exitCode = code ?? 0;
  });
}
