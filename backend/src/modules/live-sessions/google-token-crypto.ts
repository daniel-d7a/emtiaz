import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const KEY_LENGTH_BYTES = 32;
const FORMAT_VERSION = 'v1';
const MIN_EXPLICIT_KEY_LENGTH = 32;

/**
 * Resolves the 32-byte AES-256-GCM key used to encrypt platform Google OAuth tokens at rest.
 * - Prefers `GOOGLE_OAUTH_ENCRYPTION_KEY` (64-char hex, 32-byte base64/base64url, or passphrase >= 32 chars hashed via SHA-256).
 * - Throws when `GOOGLE_OAUTH_ENCRYPTION_KEY` is explicitly provided but shorter than 32 characters.
 * - Throws in production when `GOOGLE_OAUTH_ENCRYPTION_KEY` is missing.
 * - In non-production, derives a deterministic dev-only key from `BETTER_AUTH_SECRET`.
 */
export function resolveGoogleTokenEncryptionKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  const raw = env.GOOGLE_OAUTH_ENCRYPTION_KEY?.trim();
  if (raw) {
    if (raw.length < MIN_EXPLICIT_KEY_LENGTH) {
      throw new Error(
        `GOOGLE_OAUTH_ENCRYPTION_KEY must be at least ${MIN_EXPLICIT_KEY_LENGTH} characters long.`,
      );
    }
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    if (/^[A-Za-z0-9+/_=-]{43,44}$/.test(raw)) {
      const normalized = raw.replace(/-/g, '+').replace(/_/g, '/');
      const decoded = Buffer.from(normalized, 'base64');
      if (decoded.length === KEY_LENGTH_BYTES) {
        return decoded;
      }
    }
    return createHash('sha256').update(raw, 'utf8').digest();
  }

  const nodeEnv = env.NODE_ENV?.trim() || 'development';
  if (nodeEnv === 'production') {
    throw new Error(
      'GOOGLE_OAUTH_ENCRYPTION_KEY is required in production to encrypt Google OAuth tokens at rest.',
    );
  }

  const devSecret = env.BETTER_AUTH_SECRET?.trim();
  if (!devSecret) {
    throw new Error(
      'GOOGLE_OAUTH_ENCRYPTION_KEY (or BETTER_AUTH_SECRET in non-production) is required to encrypt Google OAuth tokens.',
    );
  }

  return createHash('sha256')
    .update(`emtiaz:google-oauth-token-key:v1:${devSecret}`, 'utf8')
    .digest();
}

function assertValidKey(key: Buffer): void {
  if (!Buffer.isBuffer(key) || key.length !== KEY_LENGTH_BYTES) {
    throw new Error(`Google token encryption key must be ${KEY_LENGTH_BYTES} bytes.`);
  }
}

/**
 * Encrypts a token string with AES-256-GCM.
 * Output format: `v1:<iv_base64url>:<tag_base64url>:<ciphertext_base64url>`.
 */
export function encryptGoogleToken(
  plaintext: string,
  key: Buffer = resolveGoogleTokenEncryptionKey(),
): string {
  assertValidKey(key);
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [
    FORMAT_VERSION,
    iv.toString('base64url'),
    authTag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join(':');
}

/**
 * Decrypts a token payload produced by `encryptGoogleToken`.
 * Throws on invalid format, wrong key, or tampered IV/tag/ciphertext.
 */
export function decryptGoogleToken(
  payload: string,
  key: Buffer = resolveGoogleTokenEncryptionKey(),
): string {
  assertValidKey(key);
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== FORMAT_VERSION) {
    throw new Error('Invalid encrypted Google token format.');
  }
  const [, ivB64, tagB64, ciphertextB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(ciphertextB64, 'base64url');

  if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error('Invalid encrypted Google token parameters.');
  }

  try {
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plaintext.toString('utf8');
  } catch {
    throw new Error('Failed to decrypt Google token (invalid key or tampered ciphertext).');
  }
}
