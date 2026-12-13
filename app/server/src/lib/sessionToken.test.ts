import { describe, expect, it } from 'vitest';
import {
  SessionTokenError,
  signSessionToken,
  verifySessionToken,
  type SessionTokenClaims,
} from './sessionToken';

const apiKey = 'client-id';
const apiSecret = 'client-secret';
const now = new Date('2026-12-14T12:00:00Z');
const nowS = Math.floor(now.getTime() / 1000);

const claims = (overrides: Partial<SessionTokenClaims> = {}): SessionTokenClaims => ({
  iss: 'https://hundredfold-yzyjaqrc.myshopify.com/admin',
  dest: 'https://hundredfold-yzyjaqrc.myshopify.com',
  aud: apiKey,
  sub: '42',
  exp: nowS + 60,
  nbf: nowS - 5,
  iat: nowS - 5,
  ...overrides,
});

const verify = (token: string) => verifySessionToken(token, { apiKey, apiSecret, now });
const reason = (token: string) => {
  try {
    verify(token);
    return 'ok';
  } catch (error) {
    return error instanceof SessionTokenError
      ? error.message.replace('Invalid session token: ', '')
      : 'other';
  }
};

describe('verifySessionToken', () => {
  it('accepts a valid token and returns the shop and staff user', () => {
    const result = verify(signSessionToken(claims(), apiSecret));
    expect(result.shopDomain).toBe('hundredfold-yzyjaqrc.myshopify.com');
    expect(result.userId).toBe('42');
  });

  it('rejects a token signed with another secret', () => {
    expect(reason(signSessionToken(claims(), 'other-secret'))).toBe('bad signature');
  });

  it('rejects a tampered payload', () => {
    const [h, , s] = signSessionToken(claims(), apiSecret).split('.');
    const forged = Buffer.from(
      JSON.stringify(claims({ dest: 'https://evil.myshopify.com' })),
    ).toString('base64url');
    expect(reason(`${h}.${forged}.${s}`)).toBe('bad signature');
  });

  it('rejects alg "none"', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify(claims())).toString('base64url');
    expect(reason(`${header}.${payload}.`)).toBe('unsupported algorithm');
  });

  it('rejects a token for another app', () => {
    expect(reason(signSessionToken(claims({ aud: 'someone-else' }), apiSecret))).toBe(
      'audience mismatch',
    );
  });

  it('rejects expired tokens, allowing 5 s of clock skew', () => {
    expect(reason(signSessionToken(claims({ exp: nowS - 4 }), apiSecret))).toBe('ok');
    expect(reason(signSessionToken(claims({ exp: nowS - 6 }), apiSecret))).toBe('expired');
  });

  it('rejects tokens that are not valid yet', () => {
    expect(reason(signSessionToken(claims({ nbf: nowS + 30 }), apiSecret))).toBe('not yet valid');
  });

  it('rejects iss/dest for different shops', () => {
    expect(
      reason(signSessionToken(claims({ iss: 'https://other.myshopify.com/admin' }), apiSecret)),
    ).toBe('iss/dest mismatch');
  });

  it('rejects a dest that is not a myshopify.com shop', () => {
    const token = signSessionToken(
      claims({ iss: 'https://example.com/admin', dest: 'https://example.com' }),
      apiSecret,
    );
    expect(reason(token)).toBe('dest is not a shop');
  });

  it('rejects garbage', () => {
    expect(reason('not-a-jwt')).toBe('not a JWT');
    expect(reason('a.b.c')).toBe('malformed segment');
  });
});
