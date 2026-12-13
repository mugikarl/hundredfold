import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Encryption at rest for Shopify access tokens.
 *
 * AES-256-GCM (authenticated: a tampered ciphertext fails to decrypt instead of yielding
 * garbage) with a 32-byte key from TOKEN_ENCRYPTION_KEY and a fresh random 12-byte IV per
 * value. Stored as `v1:<iv>:<tag>:<ciphertext>` (base64 parts); the version prefix leaves
 * room to rotate keys by adding `v2` and re-encrypting lazily on read.
 */
const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;

export interface TokenCipher {
  encrypt(plaintext: string): string;
  decrypt(payload: string): string;
}

export function createTokenCipher(base64Key: string): TokenCipher {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes, base64 (openssl rand -base64 32)');
  }

  return {
    encrypt(plaintext) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, key, iv);
      const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return [VERSION, iv, tag, ciphertext]
        .map((p) => (typeof p === 'string' ? p : p.toString('base64')))
        .join(':');
    },

    decrypt(payload) {
      const [version, iv, tag, ciphertext] = payload.split(':');
      if (version !== VERSION || !iv || !tag || ciphertext === undefined) {
        throw new Error('Unrecognised encrypted token format');
      }
      const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'base64'));
      decipher.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([
        decipher.update(Buffer.from(ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
    },
  };
}
