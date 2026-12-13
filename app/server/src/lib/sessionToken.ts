import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * App Bridge session tokens are HS256 JWTs signed with the app's client secret.
 * Verified by hand (no JWT library) so every check is explicit:
 *   1. header alg is HS256 (rejects `alg: none` and algorithm confusion)
 *   2. signature = HMAC-SHA256(secret, header.payload), compared in constant time
 *   3. aud is this app's client ID (a token minted for another app is useless here)
 *   4. exp / nbf hold, with a few seconds of clock-skew leeway
 *   5. iss and dest name the same *.myshopify.com shop
 * The caller then checks that the shop is actually installed.
 */
export interface SessionTokenClaims {
  iss: string;
  dest: string;
  aud: string;
  sub?: string;
  exp: number;
  nbf: number;
  iat?: number;
  jti?: string;
  sid?: string;
}

export interface VerifiedSessionToken {
  shopDomain: string;
  /** Staff user id (`sub`), used as the activity-log actor. */
  userId: string | null;
  claims: SessionTokenClaims;
}

export class SessionTokenError extends Error {
  constructor(reason: string) {
    super(`Invalid session token: ${reason}`);
    this.name = 'SessionTokenError';
  }
}

const LEEWAY_SECONDS = 5;
const SHOP_HOST = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i;

function decodeJson(part: string): unknown {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    throw new SessionTokenError('malformed segment');
  }
}

function isClaims(value: unknown): value is SessionTokenClaims {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.iss === 'string' &&
    typeof v.dest === 'string' &&
    typeof v.aud === 'string' &&
    typeof v.exp === 'number' &&
    typeof v.nbf === 'number'
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    throw new SessionTokenError('iss/dest is not a URL');
  }
}

export function verifySessionToken(
  token: string,
  options: { apiKey: string; apiSecret: string; now: Date },
): VerifiedSessionToken {
  const parts = token.split('.');
  if (parts.length !== 3) throw new SessionTokenError('not a JWT');
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];

  const header = decodeJson(headerPart);
  if (
    typeof header !== 'object' ||
    header === null ||
    (header as { alg?: unknown }).alg !== 'HS256'
  ) {
    throw new SessionTokenError('unsupported algorithm');
  }

  const expected = createHmac('sha256', options.apiSecret)
    .update(`${headerPart}.${payloadPart}`)
    .digest();
  const actual = Buffer.from(signaturePart, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new SessionTokenError('bad signature');
  }

  const claims = decodeJson(payloadPart);
  if (!isClaims(claims)) throw new SessionTokenError('missing claims');

  if (claims.aud !== options.apiKey) throw new SessionTokenError('audience mismatch');

  const nowSeconds = Math.floor(options.now.getTime() / 1000);
  if (claims.exp < nowSeconds - LEEWAY_SECONDS) throw new SessionTokenError('expired');
  if (claims.nbf > nowSeconds + LEEWAY_SECONDS) throw new SessionTokenError('not yet valid');

  const destHost = hostOf(claims.dest);
  if (!SHOP_HOST.test(destHost)) throw new SessionTokenError('dest is not a shop');
  if (hostOf(claims.iss) !== destHost) throw new SessionTokenError('iss/dest mismatch');

  return { shopDomain: destHost, userId: claims.sub ?? null, claims };
}

/** Test/dev helper: signs claims the way Shopify does. */
export function signSessionToken(claims: SessionTokenClaims, apiSecret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createHmac('sha256', apiSecret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}
