import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../../db';
import { adminRoles, auditLogs, platformGoogleConnections, users } from '../../db/schema';
import { config } from '../../config/env';
import { AdminAuditService } from '../admin/admin-audit.service';
import { RedisService } from '../redis/redis.service';
import type {
  AdminGoogleIntegrationStatus,
  GoogleAccountTier,
} from '../../../shared/api';
import {
  decryptGoogleToken,
  encryptGoogleToken,
  resolveGoogleTokenEncryptionKey,
} from './google-token-crypto';

export const GLOBAL_GOOGLE_CONNECTION_ID = 'global';
const OAUTH_STATE_KEY_PREFIX = 'google:oauth:state:';
const OAUTH_STATE_TTL_SECONDS = 600;
const ACCESS_TOKEN_REFRESH_BUFFER_MS = 60_000;
const GOOGLE_API_TIMEOUT_MS = 15_000;
const REFRESH_LOCK_KEY = 'google:oauth:refresh:lock';
const REFRESH_LOCK_TTL_MS = 15_000;

function withTimeoutSignal(): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(GOOGLE_API_TIMEOUT_MS);
  }
  return undefined;
}

/**
 * OAuth scopes requested for the single platform Google host account.
 * Note: `drive` (not `drive.file`) is required because Google Meet creates recordings
 * independently in the host's `Meet Recordings/` folder; Emtiaz needs permission to set
 * viewer-only sharing and `copyRequiresWriterPermission: true`. See ADR-0025.
 */
export const GOOGLE_OAUTH_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/meetings.space.settings',
  'https://www.googleapis.com/auth/meetings.space.readonly',
] as const;

const REQUIRED_GOOGLE_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/drive',
] as const;

type StoredOAuthState = {
  adminId: string;
  createdAt: number;
};

type TokenExchangeResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
};

type GoogleUserInfoResponse = {
  email?: string;
};

export type MeetApiProbeResult = {
  accountTier: GoogleAccountTier;
  meetApiSupported: boolean | null;
  error: string | null;
};

function sanitizeErrorMessage(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : 'Unknown Google API error';
  return raw
    .replace(/ya29\.[A-Za-z0-9._~+/-]+/g, '[redacted-token]')
    .replace(/1\/\/[A-Za-z0-9._~+/-]+/g, '[redacted-token]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted-token]')
    .replace(/((?:client_secret|refresh_token|access_token)\s*[:=]\s*["']?)[^"',&\s}]+/gi, '$1[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

@Injectable()
export class GoogleOAuthService {
  private readonly logger = new Logger(GoogleOAuthService.name);
  private readonly fallbackStates = new Map<string, { value: StoredOAuthState; expiresAt: number }>();
  private refreshInFlight: Promise<string> | null = null;

  constructor(
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly auditService?: AdminAuditService,
  ) {}

  private resolveEncryptionKeyOrThrow(): Buffer {
    try {
      return resolveGoogleTokenEncryptionKey();
    } catch (err) {
      throw new ServiceUnavailableException(
        sanitizeErrorMessage(err) || 'Google OAuth encryption key is not configured',
      );
    }
  }

  private decryptTokenOrThrow(encryptedToken: string, key: Buffer): string {
    try {
      return decryptGoogleToken(encryptedToken, key);
    } catch {
      throw new ServiceUnavailableException(
        'Stored Google OAuth token could not be decrypted; please reconnect',
      );
    }
  }

  private stateKey(state: string): string {
    return `${OAUTH_STATE_KEY_PREFIX}${state}`;
  }

  private pruneFallbackStates(now = Date.now()): void {
    for (const [key, entry] of this.fallbackStates.entries()) {
      if (entry.expiresAt <= now) {
        this.fallbackStates.delete(key);
      }
    }
  }

  private async storeState(state: string, adminId: string): Promise<void> {
    const payload: StoredOAuthState = { adminId, createdAt: Date.now() };
    if (this.redis?.isEnabled) {
      await this.redis.setJson(this.stateKey(state), payload, OAUTH_STATE_TTL_SECONDS);
      return;
    }
    this.pruneFallbackStates();
    this.fallbackStates.set(state, {
      value: payload,
      expiresAt: Date.now() + OAUTH_STATE_TTL_SECONDS * 1000,
    });
  }

  private async consumeState(state: string): Promise<StoredOAuthState | null> {
    const trimmed = state.trim();
    if (!trimmed || trimmed.length > 256) return null;

    if (this.redis?.isEnabled) {
      const key = this.stateKey(trimmed);
      const client = this.redis.getClient?.();
      if (client && typeof (client as { getdel?: (k: string) => Promise<string | null> }).getdel === 'function') {
        try {
          const raw = await (client as { getdel: (k: string) => Promise<string | null> }).getdel(key);
          return raw ? (JSON.parse(raw) as StoredOAuthState) : null;
        } catch (err) {
          this.logger.warn(`Redis GETDEL failed for OAuth state: ${sanitizeErrorMessage(err)}`);
          return null;
        }
      }
      const value = await this.redis.getJson<StoredOAuthState>(key);
      if (value) {
        await this.redis.del(key);
      }
      return value;
    }

    this.pruneFallbackStates();
    const entry = this.fallbackStates.get(trimmed);
    if (!entry) return null;
    this.fallbackStates.delete(trimmed);
    if (entry.expiresAt <= Date.now()) return null;
    return entry.value;
  }

  async getStatus(): Promise<AdminGoogleIntegrationStatus> {
    const [row] = await db
      .select({
        email: platformGoogleConnections.email,
        scopes: platformGoogleConnections.scopes,
        accountTier: platformGoogleConnections.accountTier,
        meetApiSupported: platformGoogleConnections.meetApiSupported,
        status: platformGoogleConnections.status,
        lastError: platformGoogleConnections.lastError,
        connectedAt: platformGoogleConnections.connectedAt,
        updatedAt: platformGoogleConnections.updatedAt,
      })
      .from(platformGoogleConnections)
      .where(eq(platformGoogleConnections.id, GLOBAL_GOOGLE_CONNECTION_ID))
      .limit(1);

    if (!row) {
      return {
        oauthConfigured: config.isGooglePlatformOAuthConfigured,
        connected: false,
        email: null,
        accountTier: 'UNKNOWN',
        meetApiSupported: null,
        scopes: [],
        status: 'DISCONNECTED',
        lastError: null,
        connectedAt: null,
        updatedAt: null,
      };
    }

    return {
      oauthConfigured: config.isGooglePlatformOAuthConfigured,
      connected: row.status === 'CONNECTED',
      email: row.status === 'DISCONNECTED' ? row.email || null : row.email,
      accountTier: row.accountTier,
      meetApiSupported: row.meetApiSupported ?? null,
      scopes: Array.isArray(row.scopes) ? row.scopes : [],
      status: row.status,
      lastError: row.lastError ?? null,
      connectedAt: row.connectedAt ? row.connectedAt.toISOString() : null,
      updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
    };
  }

  async createAuthorizationUrl(adminId: string): Promise<{ authUrl: string }> {
    if (!config.isGooglePlatformOAuthConfigured) {
      throw new ServiceUnavailableException(
        'Google OAuth is not configured (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)',
      );
    }
    // Fail fast if encryption key is misconfigured before sending the admin through consent.
    this.resolveEncryptionKeyOrThrow();

    const state = randomBytes(24).toString('base64url');
    await this.storeState(state, adminId);

    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', config.env.GOOGLE_CLIENT_ID!);
    url.searchParams.set('redirect_uri', config.googleOAuthRedirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', GOOGLE_OAUTH_SCOPES.join(' '));
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set('include_granted_scopes', 'true');
    url.searchParams.set('state', state);

    return { authUrl: url.toString() };
  }

  async handleCallback(params: {
    code?: string;
    state?: string;
    error?: string;
  }): Promise<AdminGoogleIntegrationStatus> {
    if (!params.state || typeof params.state !== 'string') {
      throw new BadRequestException('Missing OAuth state parameter');
    }
    const storedState = await this.consumeState(params.state);
    if (!storedState?.adminId) {
      throw new BadRequestException('Invalid or expired OAuth state');
    }

    if (params.error) {
      throw new BadRequestException(`Google OAuth denied: ${sanitizeErrorMessage(params.error)}`);
    }
    if (!params.code || typeof params.code !== 'string' || !params.code.trim()) {
      throw new BadRequestException('Missing OAuth authorization code');
    }
    if (!config.isGooglePlatformOAuthConfigured) {
      throw new ServiceUnavailableException('Google OAuth is not configured');
    }

    const [adminUser] = await db
      .select({
        id: users.id,
        role: users.role,
        isActive: users.isActive,
        deletedAt: users.deletedAt,
        adminRoleId: users.adminRoleId,
        rolePermissions: adminRoles.permissions,
      })
      .from(users)
      .leftJoin(adminRoles, eq(users.adminRoleId, adminRoles.id))
      .where(
        and(
          eq(users.id, storedState.adminId),
          eq(users.role, 'ADMIN'),
          eq(users.isActive, true),
          isNull(users.deletedAt),
        ),
      )
      .limit(1);

    const hasSettingsPermission =
      Boolean(adminUser) &&
      (adminUser.adminRoleId === null ||
        (Array.isArray(adminUser.rolePermissions) &&
          adminUser.rolePermissions.includes('settings')));

    if (!adminUser || !hasSettingsPermission) {
      throw new ForbiddenException('Initiating admin is no longer authorized to connect Google');
    }

    const key = this.resolveEncryptionKeyOrThrow();

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: params.code.trim(),
        client_id: config.env.GOOGLE_CLIENT_ID!,
        client_secret: config.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: config.googleOAuthRedirectUri,
        grant_type: 'authorization_code',
      }),
      signal: withTimeoutSignal(),
    });

    const tokenBody = (await tokenRes.json().catch(() => ({}))) as TokenExchangeResponse;
    if (!tokenRes.ok || !tokenBody.access_token) {
      const reason = tokenBody.error_description ?? tokenBody.error ?? `HTTP ${tokenRes.status}`;
      throw new BadRequestException(`Failed to exchange Google OAuth code: ${sanitizeErrorMessage(reason)}`);
    }

    const accessToken = tokenBody.access_token;
    const expiresInSec = typeof tokenBody.expires_in === 'number' && tokenBody.expires_in > 0
      ? tokenBody.expires_in
      : 3600;
    const accessTokenExpiresAt = new Date(Date.now() + expiresInSec * 1000);
    const scopes =
      typeof tokenBody.scope === 'string'
        ? tokenBody.scope.split(/\s+/).filter(Boolean)
        : [...GOOGLE_OAUTH_SCOPES];

    const missingScopes = REQUIRED_GOOGLE_OAUTH_SCOPES.filter((s) => !scopes.includes(s));
    if (missingScopes.length > 0) {
      throw new BadRequestException(
        'Google OAuth consent is missing required Calendar or Drive permissions. Please grant all requested permissions and try again.',
      );
    }

    const email = await this.fetchAccountEmail(accessToken);
    const probe = await this.probeMeetApiWithToken(accessToken);

    const encryptedAccessToken = encryptGoogleToken(accessToken, key);

    const [existing] = await db
      .select({
        email: platformGoogleConnections.email,
        status: platformGoogleConnections.status,
        encryptedRefreshToken: platformGoogleConnections.encryptedRefreshToken,
      })
      .from(platformGoogleConnections)
      .where(eq(platformGoogleConnections.id, GLOBAL_GOOGLE_CONNECTION_ID))
      .limit(1);

    const canReuseRefreshToken =
      Boolean(existing) &&
      existing.email === email &&
      existing.status !== 'DISCONNECTED' &&
      Boolean(existing.encryptedRefreshToken);

    const encryptedRefreshToken = tokenBody.refresh_token
      ? encryptGoogleToken(tokenBody.refresh_token, key)
      : canReuseRefreshToken
        ? existing!.encryptedRefreshToken!
        : null;

    if (!encryptedRefreshToken) {
      throw new BadRequestException(
        'Google did not return a refresh token. Please disconnect and reconnect with consent.',
      );
    }

    const now = new Date();
    await db
      .insert(platformGoogleConnections)
      .values({
        id: GLOBAL_GOOGLE_CONNECTION_ID,
        email,
        encryptedRefreshToken,
        encryptedAccessToken,
        accessTokenExpiresAt,
        scopes,
        accountTier: probe.accountTier,
        meetApiSupported: probe.meetApiSupported,
        status: 'CONNECTED',
        lastError: probe.error,
        connectedByAdminId: storedState.adminId,
        connectedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: platformGoogleConnections.id,
        set: {
          email,
          encryptedRefreshToken,
          encryptedAccessToken,
          accessTokenExpiresAt,
          scopes,
          accountTier: probe.accountTier,
          meetApiSupported: probe.meetApiSupported,
          status: 'CONNECTED',
          lastError: probe.error,
          connectedByAdminId: storedState.adminId,
          connectedAt: now,
          updatedAt: now,
        },
      });

    if (this.auditService) {
      await this.auditService.audit(
        storedState.adminId,
        'settings.google.connect.complete',
        'integration',
        GLOBAL_GOOGLE_CONNECTION_ID,
        {
          email,
          accountTier: probe.accountTier,
          meetApiSupported: probe.meetApiSupported,
        },
        { endpoint: '/api/admin/integrations/google/callback', responseType: 'success' },
      );
    } else {
      try {
        await db.insert(auditLogs).values({
          actorId: storedState.adminId,
          action: 'settings.google.connect.complete',
          targetType: 'integration',
          targetId: GLOBAL_GOOGLE_CONNECTION_ID,
          endpoint: '/api/admin/integrations/google/callback',
          responseType: 'success',
          metadata: {
            email,
            accountTier: probe.accountTier,
            meetApiSupported: probe.meetApiSupported,
          },
        });
      } catch (err) {
        this.logger.warn(`Google OAuth audit log write failed: ${sanitizeErrorMessage(err)}`);
      }
    }

    return this.getStatus();
  }

  private async fetchAccountEmail(accessToken: string): Promise<string> {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: withTimeoutSignal(),
    });
    if (!res.ok) {
      throw new BadRequestException(`Failed to fetch Google account info (HTTP ${res.status})`);
    }
    const body = (await res.json().catch(() => ({}))) as GoogleUserInfoResponse;
    const email = body.email?.trim().toLowerCase();
    if (!email) {
      throw new BadRequestException('Google account info did not include an email address');
    }
    return email;
  }

  /**
   * Probes whether the connected Google account supports Meet REST API space creation
   * with `autoRecordingGeneration: 'ON'` (Workspace Business Standard+ vs personal Gmail / Google One).
   */
  async probeMeetApiWithToken(accessToken: string): Promise<MeetApiProbeResult> {
    try {
      const res = await fetch('https://meet.googleapis.com/v2/spaces', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          config: {
            artifactConfig: {
              recordingConfig: {
                autoRecordingGeneration: 'ON',
              },
            },
          },
        }),
        signal: withTimeoutSignal(),
      });

      if (res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          config?: {
            artifactConfig?: {
              recordingConfig?: {
                autoRecordingGeneration?: string;
              };
            };
          };
        };
        const autoRec = body.config?.artifactConfig?.recordingConfig?.autoRecordingGeneration;
        if (autoRec === 'OFF') {
          return {
            accountTier: 'PERSONAL',
            meetApiSupported: false,
            error: null,
          };
        }
        return {
          accountTier: 'WORKSPACE',
          meetApiSupported: true,
          error: null,
        };
      }

      const body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string; status?: string; details?: Array<{ reason?: string }> };
      };
      const serializedError = JSON.stringify(body.error ?? {});
      if (
        /ACCESS_TOKEN_SCOPE_INSUFFICIENT|SERVICE_DISABLED|has not been used in project|insufficient authentication scopes/i.test(
          serializedError,
        )
      ) {
        return {
          accountTier: 'UNKNOWN',
          meetApiSupported: null,
          error: sanitizeErrorMessage(
            body.error?.message
              ? `Google Meet API unavailable (enable Meet API / re-grant scopes): ${body.error.message}`
              : `Google Meet API unavailable (HTTP ${res.status}): enable Meet API in GCP project and re-grant OAuth scopes`,
          ),
        };
      }

      if (res.status === 400 || res.status === 403 || res.status === 404) {
        return {
          accountTier: 'PERSONAL',
          meetApiSupported: false,
          error: null,
        };
      }

      return {
        accountTier: 'UNKNOWN',
        meetApiSupported: null,
        error: sanitizeErrorMessage(body.error?.message ?? `Meet API probe failed (HTTP ${res.status})`),
      };
    } catch (err) {
      return {
        accountTier: 'UNKNOWN',
        meetApiSupported: null,
        error: sanitizeErrorMessage(err),
      };
    }
  }

  async probeConnection(): Promise<AdminGoogleIntegrationStatus> {
    const accessToken = await this.getValidAccessToken();
    const probe = await this.probeMeetApiWithToken(accessToken);
    await db
      .update(platformGoogleConnections)
      .set({
        accountTier: probe.accountTier,
        meetApiSupported: probe.meetApiSupported,
        lastError: probe.error,
        updatedAt: new Date(),
      })
      .where(eq(platformGoogleConnections.id, GLOBAL_GOOGLE_CONNECTION_ID));
    return this.getStatus();
  }

  /**
   * Returns a valid plaintext access token in memory, refreshing from the encrypted
   * refresh token if expired or near expiry. Never logs tokens.
   */
  async getValidAccessToken(): Promise<string> {
    const [row] = await db
      .select()
      .from(platformGoogleConnections)
      .where(eq(platformGoogleConnections.id, GLOBAL_GOOGLE_CONNECTION_ID))
      .limit(1);

    if (!row || row.status === 'DISCONNECTED') {
      throw new ServiceUnavailableException('Platform Google account is not connected');
    }
    if (row.status === 'NEEDS_RECONNECT') {
      throw new ServiceUnavailableException('Platform Google account needs reconnection');
    }

    const key = this.resolveEncryptionKeyOrThrow();
    const expiresAtMs = row.accessTokenExpiresAt?.getTime() ?? 0;
    if (row.encryptedAccessToken && expiresAtMs > Date.now() + ACCESS_TOKEN_REFRESH_BUFFER_MS) {
      return this.decryptTokenOrThrow(row.encryptedAccessToken, key);
    }

    if (!this.refreshInFlight) {
      this.refreshInFlight = this.refreshAccessTokenWithLock().finally(() => {
        this.refreshInFlight = null;
      });
    }
    return this.refreshInFlight;
  }

  private async refreshAccessTokenWithLock(): Promise<string> {
    let lockAcquired = false;
    if (this.redis?.isEnabled) {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        lockAcquired = await this.redis.acquireLock(REFRESH_LOCK_KEY, REFRESH_LOCK_TTL_MS);
        if (lockAcquired) break;

        await new Promise((resolve) => setTimeout(resolve, 150));
        const [rechecked] = await db
          .select()
          .from(platformGoogleConnections)
          .where(eq(platformGoogleConnections.id, GLOBAL_GOOGLE_CONNECTION_ID))
          .limit(1);

        if (!rechecked || rechecked.status === 'DISCONNECTED') {
          throw new ServiceUnavailableException('Platform Google account is not connected');
        }
        if (rechecked.status === 'NEEDS_RECONNECT') {
          throw new ServiceUnavailableException('Platform Google account needs reconnection');
        }
        const recheckedExp = rechecked.accessTokenExpiresAt?.getTime() ?? 0;
        if (
          rechecked.encryptedAccessToken &&
          recheckedExp > Date.now() + ACCESS_TOKEN_REFRESH_BUFFER_MS
        ) {
          const key = this.resolveEncryptionKeyOrThrow();
          return this.decryptTokenOrThrow(rechecked.encryptedAccessToken, key);
        }
      }

      if (!lockAcquired) {
        throw new ServiceUnavailableException(
          'Google token refresh is currently in progress; please retry shortly',
        );
      }
    }

    try {
      const [row] = await db
        .select()
        .from(platformGoogleConnections)
        .where(eq(platformGoogleConnections.id, GLOBAL_GOOGLE_CONNECTION_ID))
        .limit(1);

      if (!row || row.status === 'DISCONNECTED') {
        throw new ServiceUnavailableException('Platform Google account is not connected');
      }
      if (row.status === 'NEEDS_RECONNECT') {
        throw new ServiceUnavailableException('Platform Google account needs reconnection');
      }

      const key = this.resolveEncryptionKeyOrThrow();
      const expiresAtMs = row.accessTokenExpiresAt?.getTime() ?? 0;
      if (row.encryptedAccessToken && expiresAtMs > Date.now() + ACCESS_TOKEN_REFRESH_BUFFER_MS) {
        return this.decryptTokenOrThrow(row.encryptedAccessToken, key);
      }

      const rowGuard = and(
        eq(platformGoogleConnections.id, GLOBAL_GOOGLE_CONNECTION_ID),
        eq(platformGoogleConnections.status, 'CONNECTED'),
        eq(platformGoogleConnections.updatedAt, row.updatedAt),
      );

      if (!row.encryptedRefreshToken) {
        await db
          .update(platformGoogleConnections)
          .set({
            status: 'NEEDS_RECONNECT',
            encryptedAccessToken: null,
            accessTokenExpiresAt: null,
            lastError: 'Missing refresh token',
            updatedAt: new Date(),
          })
          .where(rowGuard);
        throw new ServiceUnavailableException('Platform Google account needs reconnection');
      }

      if (!config.isGooglePlatformOAuthConfigured) {
        throw new ServiceUnavailableException('Google OAuth is not configured');
      }

      const refreshToken = this.decryptTokenOrThrow(row.encryptedRefreshToken, key);
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: config.env.GOOGLE_CLIENT_ID!,
          client_secret: config.env.GOOGLE_CLIENT_SECRET!,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        }),
        signal: withTimeoutSignal(),
      });

      const body = (await res.json().catch(() => ({}))) as TokenExchangeResponse;
      if (!res.ok || !body.access_token) {
        const errorCode = body.error ?? '';
        const errorText = body.error_description ?? body.error ?? `HTTP ${res.status}`;
        if (errorCode === 'invalid_grant' || /invalid_grant/i.test(errorText)) {
          await db
            .update(platformGoogleConnections)
            .set({
              status: 'NEEDS_RECONNECT',
              encryptedAccessToken: null,
              accessTokenExpiresAt: null,
              lastError: 'Google authorization was revoked or expired (invalid_grant)',
              updatedAt: new Date(),
            })
            .where(rowGuard);
          throw new ServiceUnavailableException('Platform Google account needs reconnection');
        }

        const sanitized = sanitizeErrorMessage(errorText);
        await db
          .update(platformGoogleConnections)
          .set({ lastError: sanitized, updatedAt: new Date() })
          .where(rowGuard);
        throw new ServiceUnavailableException(`Failed to refresh Google token: ${sanitized}`);
      }

      const expiresInSec = typeof body.expires_in === 'number' && body.expires_in > 0
        ? body.expires_in
        : 3600;
      const nextEncryptedAccess = encryptGoogleToken(body.access_token, key);
      const nextEncryptedRefresh = body.refresh_token
        ? encryptGoogleToken(body.refresh_token, key)
        : row.encryptedRefreshToken;

      const updatedRows = await db
        .update(platformGoogleConnections)
        .set({
          encryptedAccessToken: nextEncryptedAccess,
          encryptedRefreshToken: nextEncryptedRefresh,
          accessTokenExpiresAt: new Date(Date.now() + expiresInSec * 1000),
          status: 'CONNECTED',
          lastError: null,
          updatedAt: new Date(),
        })
        .where(rowGuard)
        .returning({ id: platformGoogleConnections.id });

      if (Array.isArray(updatedRows) && updatedRows.length === 0) {
        const [latest] = await db
          .select()
          .from(platformGoogleConnections)
          .where(eq(platformGoogleConnections.id, GLOBAL_GOOGLE_CONNECTION_ID))
          .limit(1);

        if (!latest || latest.status === 'DISCONNECTED') {
          throw new ServiceUnavailableException('Platform Google account is not connected');
        }
        if (latest.status === 'NEEDS_RECONNECT') {
          throw new ServiceUnavailableException('Platform Google account needs reconnection');
        }
        if (
          latest.encryptedAccessToken &&
          (latest.accessTokenExpiresAt?.getTime() ?? 0) > Date.now() + ACCESS_TOKEN_REFRESH_BUFFER_MS
        ) {
          return this.decryptTokenOrThrow(latest.encryptedAccessToken, key);
        }
        throw new ServiceUnavailableException('Platform Google connection changed during token refresh');
      }

      return body.access_token;
    } finally {
      if (lockAcquired && this.redis?.isEnabled) {
        await this.redis.del(REFRESH_LOCK_KEY).catch(() => {});
      }
    }
  }

  async disconnect(): Promise<AdminGoogleIntegrationStatus> {
    const [row] = await db
      .select()
      .from(platformGoogleConnections)
      .where(eq(platformGoogleConnections.id, GLOBAL_GOOGLE_CONNECTION_ID))
      .limit(1);

    if (!row) {
      return this.getStatus();
    }

    const encryptedToRevoke = row.encryptedRefreshToken ?? row.encryptedAccessToken;
    if (encryptedToRevoke) {
      try {
        const key = resolveGoogleTokenEncryptionKey();
        const token = decryptGoogleToken(encryptedToRevoke, key);
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token }),
          signal: withTimeoutSignal(),
        });
      } catch (err) {
        this.logger.warn(`Best-effort Google token revoke failed: ${sanitizeErrorMessage(err)}`);
      }
    }

    await db
      .update(platformGoogleConnections)
      .set({
        status: 'DISCONNECTED',
        encryptedRefreshToken: null,
        encryptedAccessToken: null,
        accessTokenExpiresAt: null,
        meetApiSupported: null,
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(platformGoogleConnections.id, GLOBAL_GOOGLE_CONNECTION_ID));

    return this.getStatus();
  }
}
