import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createTokenCipher } from './crypto';

const key = randomBytes(32).toString('base64');

describe('createTokenCipher', () => {
  it('round-trips a token', () => {
    const cipher = createTokenCipher(key);
    const encrypted = cipher.encrypt('shpat_example_token');
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(encrypted).not.toContain('shpat_example_token');
    expect(cipher.decrypt(encrypted)).toBe('shpat_example_token');
  });

  it('uses a fresh IV, so equal tokens encrypt differently', () => {
    const cipher = createTokenCipher(key);
    expect(cipher.encrypt('same')).not.toBe(cipher.encrypt('same'));
  });

  it('rejects tampered ciphertext (GCM authentication)', () => {
    const cipher = createTokenCipher(key);
    const [v, iv, tag, ct] = cipher.encrypt('shpat_example_token').split(':');
    const flipped = Buffer.from(ct ?? '', 'base64');
    flipped[0] = (flipped[0] ?? 0) ^ 0xff;
    expect(() => cipher.decrypt([v, iv, tag, flipped.toString('base64')].join(':'))).toThrow();
  });

  it('cannot decrypt with another key', () => {
    const encrypted = createTokenCipher(key).encrypt('secret');
    const other = createTokenCipher(randomBytes(32).toString('base64'));
    expect(() => other.decrypt(encrypted)).toThrow();
  });

  it('rejects keys that are not 32 bytes', () => {
    expect(() => createTokenCipher(randomBytes(16).toString('base64'))).toThrow(/32 bytes/);
  });

  it('rejects unknown formats', () => {
    expect(() => createTokenCipher(key).decrypt('plain-token')).toThrow(/format/);
  });
});
