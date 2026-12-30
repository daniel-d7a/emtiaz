import pino from 'pino';
import { randomUUID } from 'crypto';
import { config } from '../config/env';

const errorFile = config.env.ERROR_LOG_FILE;

const REDACTED_SECRET_FIELDS = [
  'accessToken',
  'refreshToken',
  'idToken',
  'access_token',
  'refresh_token',
  'id_token',
  'clientSecret',
  'client_secret',
  'encryptedAccessToken',
  'encryptedRefreshToken',
  'encrypted_access_token',
  'encrypted_refresh_token',
] as const;

const REDACTED_SECRET_PATHS = REDACTED_SECRET_FIELDS.flatMap((field) => [
  field,
  `*.${field}`,
  `*.*.${field}`,
]);

export const LOG_REDACT_PATHS: string[] = [
  'req.headers.cookie',
  'req.headers.authorization',
  'req.headers["x-telegram-bot-api-secret-token"]',
  'req.headers["x-admin-mcp-key"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.token',
  '*.secret',
  ...REDACTED_SECRET_PATHS,
];

export const logger = pino(
  {
    level: config.logLevel,
    redact: {
      paths: LOG_REDACT_PATHS,
      censor: '[redacted]',
    },
  },
  config.isTest
    ? undefined
    : pino.transport({
        targets: [
          { target: 'pino/file', level: 'info', options: { destination: 1 } },
          {
            target: 'pino/file',
            level: 'error',
            options: { destination: errorFile, mkdir: true },
          },
        ],
      }),
);

/** Reuse an upstream request id when present, otherwise mint one and echo it back. */
export function requestId(req: { headers: Record<string, unknown> }, res: { setHeader(k: string, v: string): unknown }) {
  const incoming = req.headers['x-request-id'];
  const id = typeof incoming === 'string' && incoming ? incoming : randomUUID();
  res.setHeader('x-request-id', id);
  return id;
}
