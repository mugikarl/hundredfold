import { loadConfig } from './config';
import { createApp } from './app';
import { closeDb } from './db/client';
import { createContext } from './lib/context';

const config = loadConfig();
const ctx = createContext(config);
const app = createApp(ctx);

const server = app.listen(config.port, () => {
  ctx.logger.info({ port: config.port, appUrl: config.appUrl }, 'Drop Planner API listening');
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  ctx.logger.info({ signal }, 'shutting down');
  server.close();
  await closeDb();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
