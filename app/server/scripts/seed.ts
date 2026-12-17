/**
 * npm run db:seed -- --shop <store>.myshopify.com [--sync-store]
 *
 * Loads SYNTHETIC demo data (see src/seed/demoData.ts): five drops, 21 days of invented
 * orders, score history and a broken class set. Not real sales. Safe to re-run: it
 * replaces its own previous output and never touches the merchant's own drops or orders.
 * With --sync-store it also sets the demo stock levels in Shopify (development stores only).
 */
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { parseConfig } from '../src/config';
import { closeDb, getDb } from '../src/db/client';
import { createContext } from '../src/lib/context';
import { createLogger } from '../src/lib/logger';
import { seedDemoData } from '../src/seed/demoData';
import { pushDemoStockToStore } from '../src/seed/syncStore';

const envFile = new URL('../../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { values } = parseArgs({
  options: { shop: { type: 'string' }, 'sync-store': { type: 'boolean', default: false } },
});
const shopDomain = values.shop ?? process.env.SEED_SHOP;

console.log(`
  ┌──────────────────────────────────────────────────────────────┐
  │  Drop Planner · SYNTHETIC DEMO DATA                          │
  │  Every order, sale and score written here is generated.      │
  │  None of it is a real sale or a real customer.               │
  └──────────────────────────────────────────────────────────────┘
`);

try {
  // Read the app credentials first, so a missing one fails before anything is written.
  const config = values['sync-store']
    ? // The CLI's tunnel URL isn't needed here, but the config requires one.
      parseConfig({ ...process.env, HOST: process.env.HOST || 'https://localhost' })
    : null;
  if (config?.nodeEnv === 'production') {
    throw new Error('--sync-store changes real Shopify stock and never runs in production.');
  }
  const summary = await seedDemoData(getDb(), {
    ...(shopDomain ? { shopDomain } : {}),
    catalogCsv: () => readFileSync(new URL('../../../products.csv', import.meta.url), 'utf8'),
    logger: createLogger('warn', false),
  });
  console.log(
    `  Shop      ${summary.shopDomain}${summary.createdShop ? ' (placeholder row; install the app to connect it)' : ''}`,
  );
  console.log(
    `  Catalog   ${summary.usedCsvCatalog ? 'products.csv (placeholder ids until the first real sync)' : 'synced store catalog'}`,
  );
  console.table(summary.drops);
  console.log(
    `  ${summary.orders} synthetic orders · ${summary.salesEvents} sales lines · ${summary.scoreSnapshots} backfilled scores`,
  );
  console.log(
    `  Recompute: ${summary.recompute.scoredItems} items scored, ${summary.recompute.alertsOpened} alerts opened\n`,
  );
  if (config) {
    const count = await pushDemoStockToStore(getDb(), {
      shopDomain: summary.shopDomain,
      adminApi: createContext(config).adminApi,
      nodeEnv: config.nodeEnv,
    });
    console.log(`  Store     ${count} variants set to their demo stock in Shopify\n`);
    console.log(
      '  Re-running replaces this data. Shopify keeps the demo stock until you change it.\n',
    );
  } else {
    console.log('  Stock is changed in this app only; "Resync catalog" restores the store\'s.');
    console.log('  To write it to the dev store as well, add --sync-store.\n');
  }
} catch (error) {
  console.error(`  Seed failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  await closeDb();
}
