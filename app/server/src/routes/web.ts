import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import express, { Router } from 'express';
import type { AppContext } from '../lib/context';

/**
 * Serves the built web app (production; in development Vite serves it and proxies /api).
 *
 * The API key goes into the App Bridge meta tag at serve time, so one build works for
 * any app config. Hashed assets are cached for a year; index.html never is, so a deploy
 * is picked up on the next load. Every non-API GET returns index.html and the client
 * router takes over. Returns null when there is no build (dev, tests).
 */
export function webRouter(ctx: AppContext): Router | null {
  const indexFile = join(ctx.config.webDistDir, 'index.html');
  if (!existsSync(indexFile)) return null;
  const html = readFileSync(indexFile, 'utf8').replaceAll('%SHOPIFY_API_KEY%', ctx.config.apiKey);

  const router = Router();
  router.use(
    '/assets',
    express.static(join(ctx.config.webDistDir, 'assets'), { immutable: true, maxAge: '365d' }),
    // A missing hashed asset is a stale page asking for an old build: 404, never index.html.
    (_req, res) => {
      res.status(404).end();
    },
  );
  router.use(express.static(ctx.config.webDistDir, { index: false }));
  router.get(/^\/(?!api(?:\/|$)).*/, (_req, res) => {
    res.set('Cache-Control', 'no-store').type('html').send(html);
  });
  return router;
}
