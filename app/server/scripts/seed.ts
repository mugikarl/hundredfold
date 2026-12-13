/**
 * npm run db:seed -- --shop <store>.myshopify.com
 *
 * Loads SYNTHETIC demo data (see src/seed/demoData.ts): five drops, 21 days of invented
 * orders, score history and a broken class set. Not real sales. Safe to re-run: it
 * replaces its own previous output and never touches the merchant's own drops or orders.
 */
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { closeDb, getDb } from '../src/db/client';
import { createLogger } from '../src/lib/logger';
import { seedDemoData } from '../src/seed/demoData';

const envFile = new URL('../../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { values } = parseArgs({ options: { shop: { type: 'string' } } });
const shopDomain = values.shop ?? process.env.SEED_SHOP;

console.log(`
  ┌──────────────────────────────────────────────────────────────┐
  │  Drop Planner · SYNTHETIC DEMO DATA                          │
  │  Every order, sale and score written here is generated.      │
  │  None of it is a real sale or a real customer.               │
  └──────────────────────────────────────────────────────────────┘
`);

try {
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
  console.log('  Undo: "Resync catalog" restores real stock; re-running replaces this data.\n');
} catch (error) {
  console.error(`  Seed failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  await closeDb();
}
