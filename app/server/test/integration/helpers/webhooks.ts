import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { TEST_API_SECRET } from './app';

export function signWebhook(body: string, secret = TEST_API_SECRET): string {
  return createHmac('sha256', secret).update(body).digest('base64');
}

/**
 * Delivers a webhook the way Shopify does: raw JSON body, signed, with topic headers.
 * `body` overrides the serialized payload (to send bytes that aren't JSON).
 */
export function deliver(
  app: Express,
  options: {
    topic: string;
    shop: string;
    payload: unknown;
    body?: string;
    webhookId?: string;
    secret?: string;
  },
) {
  const body = options.body ?? JSON.stringify(options.payload);
  return request(app)
    .post(`/api/webhooks/${options.topic.replace('/', '-')}`)
    .set('Content-Type', 'application/json')
    .set('X-Shopify-Topic', options.topic)
    .set('X-Shopify-Shop-Domain', options.shop)
    .set('X-Shopify-Webhook-Id', options.webhookId ?? randomUUID())
    .set('X-Shopify-Hmac-Sha256', signWebhook(body, options.secret))
    .send(body);
}
