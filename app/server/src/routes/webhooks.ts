import express, { Router } from 'express';
import type { AppContext } from '../lib/context';
import { processWebhook } from '../services/webhookService';
import { verifyWebhookHmac } from '../webhooks/verify';

/**
 * POST /api/webhooks/:path. Mounted before the JSON parser: HMAC verification needs
 * the exact raw bytes. The handler is picked from X-Shopify-Topic after the signature
 * checks out; the path only labels the subscription.
 *
 * Responses: 200 for processed, duplicate and ignored deliveries (Shopify must stop
 * retrying); 401 for a bad signature; 5xx only for real failures, which Shopify retries.
 */
export function webhooksRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(express.raw({ type: '*/*', limit: '2mb' }));

  router.post('/:path', async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!verifyWebhookHmac(rawBody, req.get('x-shopify-hmac-sha256'), ctx.config.apiSecret)) {
      req.log.warn({ path: req.params.path }, 'webhook: bad signature');
      res
        .status(401)
        .json({ error: { code: 'UNAUTHORIZED', message: 'Invalid webhook signature.' } });
      return;
    }

    const topic = req.get('x-shopify-topic');
    const shopDomain = req.get('x-shopify-shop-domain');
    // Event id is the newer header; webhook id is unique per delivery attempt chain.
    const webhookId = req.get('x-shopify-webhook-id') ?? req.get('x-shopify-event-id');
    if (!topic || !shopDomain || !webhookId) {
      res.status(400).json({
        error: { code: 'VALIDATION_FAILED', message: 'Missing Shopify webhook headers.' },
      });
      return;
    }

    const outcome = await processWebhook(ctx, { topic, shopDomain, webhookId }, rawBody);
    req.log.info({ topic, shop: shopDomain, webhookId, outcome }, 'webhook handled');
    res.status(200).json({ data: { outcome } });
  });
  return router;
}
