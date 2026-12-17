import { loadConfig } from './config';
import { createApp } from './app';
import { closeDb } from './db/client';
import { createContext } from './lib/context';
import { recomputeAllShops, startScheduler, type Scheduler } from './jobs/scheduler';
import { ensureWebhooks } from './services/webhookRegistration';

const config = loadConfig();
const ctx = createContext(config);
const app = createApp(ctx);
let scheduler: Scheduler | null = null;

const server = app.listen(config.port, () => {
  ctx.logger.info({ port: config.port, appUrl: config.appUrl }, 'Drop Planner API listening');
  if (config.devPreviewShop) {
    ctx.logger.warn(
      { shop: config.devPreviewShop },
      'DEV PREVIEW is on: localhost requests may act as this shop without a session token',
    );
  } else {
    void reconcileWebhooks();
  }
  if (config.schedulerEnabled) {
    scheduler = startScheduler(ctx);
    // Fresh numbers right after a restart instead of up to 15 minutes later.
    void recomputeAllShops(ctx);
  }
});

/**
 * The app URL can change between runs (a new `shopify app dev` tunnel), so re-point
 * every installed shop's webhook subscriptions at startup. Failures are logged, not
 * fatal: the shop may have uninstalled while we were down.
 */
async function reconcileWebhooks(): Promise<void> {
  for (const shop of await ctx.shops.listInstalled()) {
    try {
      await ensureWebhooks(ctx, shop.shopDomain);
    } catch (error) {
      ctx.logger.warn({ err: error, shop: shop.shopDomain }, 'webhook reconcile failed');
    }
  }
}

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  ctx.logger.info({ signal }, 'shutting down');
  server.close();
  ctx.recomputeQueue.stop();
  await scheduler?.stop();
  await closeDb();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
