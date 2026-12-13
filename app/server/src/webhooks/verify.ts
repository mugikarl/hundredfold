import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Shopify signs each webhook body: X-Shopify-Hmac-Sha256 = base64(HMAC-SHA256(secret,
 * raw body)). Must run on the *raw* bytes (route uses express.raw), since re-serialised
 * JSON would not match. Constant-time comparison.
 */
export function verifyWebhookHmac(
  rawBody: Buffer,
  header: string | undefined,
  secret: string,
): boolean {
  if (!header) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const received = Buffer.from(header, 'base64');
  return received.length === expected.length && timingSafeEqual(received, expected);
}
