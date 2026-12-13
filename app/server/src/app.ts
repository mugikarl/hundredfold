import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import type { AppContext } from './lib/context';
import { errorHandler } from './middleware/errorHandler';
import { frameAncestors } from './middleware/frameAncestors';
import { requestLogger } from './middleware/requestLogger';
import { devPreviewAuth } from './middleware/devPreview';
import { sessionTokenAuth } from './middleware/sessionToken';
import { authRouter } from './routes/auth';
import { catalogRouter } from './routes/catalog';
import { activityRouter } from './routes/activity';
import { alertsRouter } from './routes/alerts';
import { dashboardRouter, jobsRouter } from './routes/dashboard';
import { dropsRouter } from './routes/drops';
import { settingsRouter } from './routes/settings';
import { sessionRouter } from './routes/session';
import { webRouter } from './routes/web';
import { webhooksRouter } from './routes/webhooks';

/**
 * Express app factory (no `listen`), so integration tests drive it with supertest.
 *
 * Order matters:
 *   1. request id + logging, frame-ancestors CSP
 *   2. /api/health and /api/auth/*: no session token (OAuth precedes any token)
 *   3. /api/webhooks/*: raw body for HMAC, mounted before the JSON parser
 *   4. everything else under /api: JSON body + session-token auth
 *   5. JSON 404 for unknown /api routes, the built web app (production), then the
 *      central error handler
 */
export function createApp(ctx: AppContext): Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind the CLI tunnel / a load balancer: trust X-Forwarded-* for protocol and IP.
  app.set('trust proxy', true);

  app.use(requestLogger(ctx.logger));
  app.use((req, res, next) => {
    res.locals.requestId = typeof req.id === 'string' ? req.id : undefined;
    next();
  });
  app.use(frameAncestors);

  app.get('/api/health', async (_req, res) => {
    await ctx.shops.ping();
    res.json({ data: { ok: true } });
  });

  app.use('/api/auth', cookieParser(ctx.config.cookieSecret), authRouter(ctx));
  app.use('/api/webhooks', webhooksRouter(ctx));

  const api = express.Router();
  api.use(express.json({ limit: '1mb' }));
  // Local UI preview only; config refuses it in production (middleware/devPreview.ts).
  if (ctx.config.devPreviewShop) api.use(devPreviewAuth(ctx));
  api.use(sessionTokenAuth(ctx));
  api.use('/session', sessionRouter(ctx));
  api.use('/catalog', catalogRouter(ctx));
  api.use('/drops', dropsRouter(ctx));
  api.use('/dashboard', dashboardRouter(ctx));
  api.use('/alerts', alertsRouter(ctx));
  api.use('/activity', activityRouter());
  api.use('/settings', settingsRouter(ctx));
  api.use('/jobs', jobsRouter(ctx));
  app.use('/api', api);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No such API route.' } });
  });
  const web = webRouter(ctx);
  if (web) app.use(web);
  app.use(errorHandler);
  return app;
}
