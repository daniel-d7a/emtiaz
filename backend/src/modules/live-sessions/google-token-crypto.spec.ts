import { randomBytes } from 'node:crypto';
import {
  decryptGoogleToken,
  encryptGoogleToken,
  resolveGoogleTokenEncryptionKey,
} from './google-token-crypto';

describe('google-token-crypto', () => {
  const key = randomBytes(32);

  it('encrypts and decrypts a token round-trip in v1:<iv>:<tag>:<ciphertext> format', () => {
    const secret = '1//0gABCDEF-example-refresh-token-12345';
    const encrypted = encryptGoogleToken(secret, key);

    const parts = encrypted.split(':');
    expect(parts).toHaveLength(4);
    expect(parts[0]).toBe('v1');
    expect(encrypted).not.toContain(secret);

    expect(decryptGoogleToken(encrypted, key)).toBe(secret);
  });

  it('uses a random IV so repeated encryptions differ', () => {
    const secret = 'ya29.same-token-value';
    const first = encryptGoogleToken(secret, key);
    const second = encryptGoogleToken(secret, key);
    expect(first).not.toBe(second);
    expect(decryptGoogleToken(first, key)).toBe(secret);
    expect(decryptGoogleToken(second, key)).toBe(secret);
  });

  it('rejects tampered ciphertext, auth tag, IV, or malformed payloads', () => {
    const encrypted = encryptGoogleToken('refresh-token-secret', key);
    const [version, iv, tag, ciphertext] = encrypted.split(':');

    const flippedCipher = (ciphertext[0] === 'A' ? 'B' : 'A') + ciphertext.slice(1);
    expect(() => decryptGoogleToken(`${version}:${iv}:${tag}:${flippedCipher}`, key)).toThrow();

    const flippedTag = (tag[0] === 'A' ? 'B' : 'A') + tag.slice(1);
    expect(() => decryptGoogleToken(`${version}:${iv}:${flippedTag}:${ciphertext}`, key)).toThrow();

    const flippedIv = (iv[0] === 'A' ? 'B' : 'A') + iv.slice(1);
    expect(() => decryptGoogleToken(`${version}:${flippedIv}:${tag}:${ciphertext}`, key)).toThrow();

    expect(() => decryptGoogleToken('v2:abc:def:ghi', key)).toThrow();
    expect(() => decryptGoogleToken('not-encrypted', key)).toThrow();
  });

  it('rejects decryption with a different key', () => {
    const encrypted = encryptGoogleToken('token-value', key);
    const otherKey = randomBytes(32);
    expect(() => decryptGoogleToken(encrypted, otherKey)).toThrow();
  });

  it('resolves hex, base64, base64url, and >=32-char passphrase GOOGLE_OAUTH_ENCRYPTION_KEY values', () => {
    const hexKey = randomBytes(32).toString('hex');
    expect(resolveGoogleTokenEncryptionKey({ GOOGLE_OAUTH_ENCRYPTION_KEY: hexKey })).toEqual(
      Buffer.from(hexKey, 'hex'),
    );

    const b64Key = randomBytes(32).toString('base64');
    expect(resolveGoogleTokenEncryptionKey({ GOOGLE_OAUTH_ENCRYPTION_KEY: b64Key })).toEqual(
      Buffer.from(b64Key, 'base64'),
    );

    // Deterministic 32-byte buffer containing '-' and '_' in base64url encoding
    const urlBytes = Buffer.from(
      'fbfffeff3f000102030405060708090a0b0c0d0e0f101112131415161718191a',
      'hex',
    );
    const b64UrlKey = urlBytes.toString('base64url');
    expect(b64UrlKey).toMatch(/[-_]/);
    expect(resolveGoogleTokenEncryptionKey({ GOOGLE_OAUTH_ENCRYPTION_KEY: b64UrlKey })).toEqual(
      urlBytes,
    );

    const derived = resolveGoogleTokenEncryptionKey({
      GOOGLE_OAUTH_ENCRYPTION_KEY: 'my-passphrase-key-at-least-32-chars',
    });
    expect(derived).toHaveLength(32);
    expect(decryptGoogleToken(encryptGoogleToken('ok', derived), derived)).toBe('ok');
  });

  it('rejects explicit GOOGLE_OAUTH_ENCRYPTION_KEY shorter than 32 characters', () => {
    expect(() =>
      resolveGoogleTokenEncryptionKey({ GOOGLE_OAUTH_ENCRYPTION_KEY: 'abc' }),
    ).toThrow(/at least 32 characters/);
    expect(() =>
      resolveGoogleTokenEncryptionKey({ GOOGLE_OAUTH_ENCRYPTION_KEY: 'a'.repeat(31) }),
    ).toThrow(/at least 32 characters/);
  });

  it('throws in production when GOOGLE_OAUTH_ENCRYPTION_KEY is missing', () => {
    expect(() =>
      resolveGoogleTokenEncryptionKey({
        NODE_ENV: 'production',
        BETTER_AUTH_SECRET: 'dev-secret-value',
      }),
    ).toThrow(/GOOGLE_OAUTH_ENCRYPTION_KEY/);
  });

  it('derives a deterministic dev-only key from BETTER_AUTH_SECRET outside production', () => {
    const k1 = resolveGoogleTokenEncryptionKey({
      NODE_ENV: 'development',
      BETTER_AUTH_SECRET: 'shared-local-secret',
    });
    const k2 = resolveGoogleTokenEncryptionKey({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'shared-local-secret',
    });
    expect(k1).toHaveLength(32);
    expect(k1).toEqual(k2);
  });

  it('throws outside production when neither GOOGLE_OAUTH_ENCRYPTION_KEY nor BETTER_AUTH_SECRET is set', () => {
    expect(() =>
      resolveGoogleTokenEncryptionKey({
        NODE_ENV: 'development',
      }),
    ).toThrow(/GOOGLE_OAUTH_ENCRYPTION_KEY/);
  });
});
