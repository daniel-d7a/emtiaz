import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { config } from '../../config/env';
import type { AdminAuditService } from '../admin/admin-audit.service';
import type { RedisService } from '../redis/redis.service';
import { GOOGLE_OAUTH_SCOPES, GoogleOAuthService } from './google-oauth.service';
import { decryptGoogleToken, resolveGoogleTokenEncryptionKey } from './google-token-crypto';

jest.mock('../../db/schema', () => ({
  platformGoogleConnections: { __table: 'platform_google_connections', id: 'id', status: 'status', updatedAt: 'updatedAt' },
  users: { __table: 'user', id: 'id', role: 'role', isActive: 'isActive', deletedAt: 'deletedAt', adminRoleId: 'adminRoleId' },
  adminRoles: { __table: 'admin_roles', id: 'id', permissions: 'permissions' },
  auditLogs: { __table: 'audit_logs' },
}));

type MockConnectionRow = {
  id: string;
  email: string;
  encryptedRefreshToken: string | null;
  encryptedAccessToken: string | null;
  accessTokenExpiresAt: Date | null;
  scopes: string[];
  accountTier: 'WORKSPACE' | 'PERSONAL' | 'UNKNOWN';
  meetApiSupported: boolean | null;
  status: 'CONNECTED' | 'NEEDS_RECONNECT' | 'DISCONNECTED';
  lastError: string | null;
  connectedByAdminId: string | null;
  connectedAt: Date;
  updatedAt: Date;
};

type MockAdminUser = {
  id: string;
  role: 'ADMIN' | 'TEACHER' | 'STUDENT' | 'PARENT';
  isActive: boolean;
  deletedAt: Date | null;
  adminRoleId: string | null;
  rolePermissions: string[] | null;
};

let mockRow: MockConnectionRow | null = null;
let mockAdminUser: MockAdminUser | null = null;
let mockAuditEntries: Array<Record<string, unknown>> = [];
let mockGuardedUpdatedAtSnapshot: number | null = null;

function projectRow(row: MockConnectionRow, selection?: Record<string, unknown>) {
  if (!selection) return { ...row };
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(selection)) {
    if (key in row) {
      result[key] = row[key as keyof MockConnectionRow];
    }
  }
  return result;
}

jest.mock('../../db', () => ({
  db: {
    select: (selection?: Record<string, unknown>) => ({
      from: (table: { __table?: string }) => {
        if (table?.__table === 'user') {
          return {
            leftJoin: () => ({
              where: () => ({
                limit: async () => {
                  if (
                    !mockAdminUser ||
                    mockAdminUser.role !== 'ADMIN' ||
                    !mockAdminUser.isActive ||
                    mockAdminUser.deletedAt !== null
                  ) {
                    return [];
                  }
                  return [mockAdminUser];
                },
              }),
            }),
          };
        }
        return {
          where: () => ({
            limit: async () => (mockRow ? [projectRow(mockRow, selection)] : []),
          }),
        };
      },
    }),
    insert: (table: { __table?: string }) => ({
      values: (vals: Record<string, unknown>) => {
        if (table?.__table === 'audit_logs') {
          mockAuditEntries.push(vals);
          return Promise.resolve([vals]);
        }
        return {
          onConflictDoUpdate: async ({ set }: { set: Partial<MockConnectionRow> }) => {
            mockRow = mockRow ? { ...mockRow, ...set } : ({ ...vals } as MockConnectionRow);
          },
        };
      },
    }),
    update: () => ({
      set: (patch: Partial<MockConnectionRow>) => ({
        where: () => {
          const run = async () => {
            if (!mockRow) return [];
            if (
              mockGuardedUpdatedAtSnapshot !== null &&
              (mockRow.status !== 'CONNECTED' ||
                mockRow.updatedAt.getTime() !== mockGuardedUpdatedAtSnapshot)
            ) {
              return [];
            }
            mockRow = { ...mockRow, ...patch };
            return [{ id: mockRow.id }];
          };
          const promise = run();
          return {
            then: promise.then.bind(promise),
            catch: promise.catch.bind(promise),
            finally: promise.finally.bind(promise),
            returning: async () => promise,
          };
        },
      }),
    }),
  },
}));

function makeMockResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('GoogleOAuthService', () => {
  const originalEnv = { ...process.env };
  const fetchMock = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>();

  beforeEach(() => {
    mockRow = null;
    mockAdminUser = {
      id: 'admin-1',
      role: 'ADMIN',
      isActive: true,
      deletedAt: null,
      adminRoleId: null,
      rolePermissions: null,
    };
    mockAuditEntries = [];
    mockGuardedUpdatedAtSnapshot = null;
    fetchMock.mockReset();
    global.fetch = fetchMock as typeof global.fetch;
    process.env.NODE_ENV = 'test';
    process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
    process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
    process.env.GOOGLE_OAUTH_REDIRECT_URI = 'http://localhost:3000/api/admin/integrations/google/callback';
    process.env.GOOGLE_OAUTH_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    config.reload(process.env);
  });

  afterAll(() => {
    process.env = originalEnv;
    config.reload(process.env);
  });

  it('returns DISCONNECTED status when no connection exists and oauthConfigured matches env', async () => {
    const service = new GoogleOAuthService();
    const status = await service.getStatus();
    expect(status).toMatchObject({
      oauthConfigured: true,
      connected: false,
      email: null,
      accountTier: 'UNKNOWN',
      meetApiSupported: null,
      scopes: [],
      status: 'DISCONNECTED',
      lastError: null,
    });
    expect(status).not.toHaveProperty('encryptedAccessToken');
    expect(status).not.toHaveProperty('encryptedRefreshToken');
  });

  it('refuses to generate auth URL when Google OAuth credentials are missing', async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    config.reload(process.env);

    const service = new GoogleOAuthService();
    await expect(service.createAuthorizationUrl('admin-1')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('creates an offline consent authorization URL with all required scopes and CSRF state', async () => {
    const service = new GoogleOAuthService();
    const { authUrl } = await service.createAuthorizationUrl('admin-1');
    const url = new URL(authUrl);

    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe('test-client-id.apps.googleusercontent.com');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'http://localhost:3000/api/admin/integrations/google/callback',
    );
    expect(url.searchParams.get('state')).toBeTruthy();

    const scopes = (url.searchParams.get('scope') ?? '').split(' ');
    for (const scope of GOOGLE_OAUTH_SCOPES) {
      expect(scopes).toContain(scope);
    }
    expect(scopes).toContain('https://www.googleapis.com/auth/meetings.space.readonly');
    expect(scopes).not.toContain('https://www.googleapis.com/auth/drive.readonly');
  });

  it('rejects missing, unknown, or replayed OAuth state (CSRF protection)', async () => {
    const service = new GoogleOAuthService();
    await expect(service.handleCallback({ code: 'abc' })).rejects.toThrow(BadRequestException);
    await expect(service.handleCallback({ code: 'abc', state: 'unknown' })).rejects.toThrow(
      BadRequestException,
    );

    const { authUrl } = await service.createAuthorizationUrl('admin-1');
    const state = new URL(authUrl).searchParams.get('state')!;

    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          access_token: 'ya29.access-raw-1',
          refresh_token: '1//refresh-raw-1',
          expires_in: 3600,
          scope: GOOGLE_OAUTH_SCOPES.join(' '),
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { email: 'host@emtyaz.om' }))
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          name: 'spaces/test-space',
          config: { artifactConfig: { recordingConfig: { autoRecordingGeneration: 'ON' } } },
        }),
      );

    await service.handleCallback({ code: 'code-1', state });
    // Second use of the exact same state must fail
    await expect(service.handleCallback({ code: 'code-1', state })).rejects.toThrow(
      BadRequestException,
    );

    // Malformed / non-string / whitespace state must fail
    await expect(service.handleCallback({ code: 'abc', state: '   ' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.handleCallback({ code: 'abc', state: ['a', 'b'] as unknown as string }),
    ).rejects.toThrow(BadRequestException);

    // Expired state must fail
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    try {
      const { authUrl: expAuthUrl } = await service.createAuthorizationUrl('admin-1');
      const expState = new URL(expAuthUrl).searchParams.get('state')!;
      nowSpy.mockReturnValue(1_000_000 + 601 * 1000);
      await expect(service.handleCallback({ code: 'code-exp', state: expState })).rejects.toThrow(
        BadRequestException,
      );
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('encrypts tokens at rest on callback, classifies Workspace tier, and never returns tokens', async () => {
    const store = new Map<string, unknown>();
    const mockRedis = {
      isEnabled: true,
      getClient: () => null,
      setJson: async (k: string, v: unknown) => {
        store.set(k, v);
      },
      getJson: async (k: string) => store.get(k) ?? null,
      del: async (k: string) => {
        store.delete(k);
      },
    } as unknown as RedisService;

    const service = new GoogleOAuthService(mockRedis);
    const { authUrl } = await service.createAuthorizationUrl('admin-42');
    const state = new URL(authUrl).searchParams.get('state')!;
    expect(store.size).toBe(1);

    const rawAccess = 'ya29.super-secret-access-token';
    const rawRefresh = '1//super-secret-refresh-token';
    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          access_token: rawAccess,
          refresh_token: rawRefresh,
          expires_in: 3600,
          scope:
            'openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/drive',
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { email: 'Host@Emtyaz.om' }))
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          name: 'spaces/workspace-space',
          config: { artifactConfig: { recordingConfig: { autoRecordingGeneration: 'ON' } } },
        }),
      );

    const status = await service.handleCallback({ code: 'auth-code', state });

    expect(store.size).toBe(0);
    expect(status.connected).toBe(true);
    expect(status.email).toBe('host@emtyaz.om');
    expect(status.accountTier).toBe('WORKSPACE');
    expect(status.meetApiSupported).toBe(true);
    expect(status.status).toBe('CONNECTED');

    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain(rawAccess);
    expect(serialized).not.toContain(rawRefresh);
    expect(serialized).not.toContain('encrypted');

    expect(mockRow?.encryptedAccessToken).toMatch(/^v1:/);
    expect(mockRow?.encryptedRefreshToken).toMatch(/^v1:/);
    expect(mockRow?.encryptedAccessToken).not.toContain(rawAccess);
    expect(mockRow?.encryptedRefreshToken).not.toContain(rawRefresh);

    const key = resolveGoogleTokenEncryptionKey();
    expect(decryptGoogleToken(mockRow!.encryptedAccessToken!, key)).toBe(rawAccess);
    expect(decryptGoogleToken(mockRow!.encryptedRefreshToken!, key)).toBe(rawRefresh);
    expect(mockRow?.connectedByAdminId).toBe('admin-42');
  });

  it('classifies personal Google One accounts gracefully when Meet API returns 403', async () => {
    const service = new GoogleOAuthService();
    const { authUrl } = await service.createAuthorizationUrl('admin-1');
    const state = new URL(authUrl).searchParams.get('state')!;

    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          access_token: 'ya29.personal-access',
          refresh_token: '1//personal-refresh',
          expires_in: 3600,
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { email: 'owner@gmail.com' }))
      .mockResolvedValueOnce(
        makeMockResponse(403, { error: { message: 'Workspace subscription required' } }),
      );

    const status = await service.handleCallback({ code: 'code-personal', state });
    expect(status.connected).toBe(true);
    expect(status.accountTier).toBe('PERSONAL');
    expect(status.meetApiSupported).toBe(false);
    expect(status.status).toBe('CONNECTED');
  });

  it('refreshes expired access tokens and returns plaintext token in memory', async () => {
    const service = new GoogleOAuthService();
    const { authUrl } = await service.createAuthorizationUrl('admin-1');
    const state = new URL(authUrl).searchParams.get('state')!;

    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          access_token: 'ya29.old-access',
          refresh_token: '1//stable-refresh',
          expires_in: 3600,
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { email: 'host@emtyaz.om' }))
      .mockResolvedValueOnce(makeMockResponse(403, { error: { message: 'Not workspace' } }));

    await service.handleCallback({ code: 'code-1', state });

    // Force access token expiry
    mockRow!.accessTokenExpiresAt = new Date(Date.now() - 60_000);

    fetchMock.mockResolvedValueOnce(
      makeMockResponse(200, {
        access_token: 'ya29.new-access-token',
        expires_in: 3600,
      }),
    );

    const token = await service.getValidAccessToken();
    expect(token).toBe('ya29.new-access-token');

    const key = resolveGoogleTokenEncryptionKey();
    expect(decryptGoogleToken(mockRow!.encryptedAccessToken!, key)).toBe('ya29.new-access-token');

    // Subsequent call before expiry reuses cached access token without calling fetch
    const callsBefore = fetchMock.mock.calls.length;
    expect(await service.getValidAccessToken()).toBe('ya29.new-access-token');
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });

  it('transitions to NEEDS_RECONNECT when Google refresh returns invalid_grant', async () => {
    const service = new GoogleOAuthService();
    const { authUrl } = await service.createAuthorizationUrl('admin-1');
    const state = new URL(authUrl).searchParams.get('state')!;

    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          access_token: 'ya29.expired',
          refresh_token: '1//revoked-refresh',
          expires_in: 3600,
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { email: 'host@emtyaz.om' }))
      .mockResolvedValueOnce(makeMockResponse(403, {}));

    await service.handleCallback({ code: 'code-1', state });
    mockRow!.accessTokenExpiresAt = new Date(Date.now() - 10_000);

    fetchMock.mockResolvedValueOnce(
      makeMockResponse(400, {
        error: 'invalid_grant',
        error_description: 'Token has been expired or revoked.',
      }),
    );

    await expect(service.getValidAccessToken()).rejects.toThrow(ServiceUnavailableException);
    expect(mockRow?.status).toBe('NEEDS_RECONNECT');
    expect(mockRow?.encryptedAccessToken).toBeNull();
    expect(mockRow?.lastError).toMatch(/invalid_grant/);
  });

  it('revokes token best-effort on disconnect and clears stored credentials', async () => {
    const service = new GoogleOAuthService();
    const { authUrl } = await service.createAuthorizationUrl('admin-1');
    const state = new URL(authUrl).searchParams.get('state')!;

    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          access_token: 'ya29.to-revoke',
          refresh_token: '1//refresh-to-revoke',
          expires_in: 3600,
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { email: 'host@emtyaz.om' }))
      .mockResolvedValueOnce(makeMockResponse(200, { name: 'spaces/s1' }));

    await service.handleCallback({ code: 'code-1', state });
    expect(mockRow?.accountTier).toBe('WORKSPACE');

    fetchMock.mockResolvedValueOnce(makeMockResponse(200, {}));
    const after = await service.disconnect();

    expect(after.status).toBe('DISCONNECTED');
    expect(after.connected).toBe(false);
    expect(mockRow?.encryptedAccessToken).toBeNull();
    expect(mockRow?.encryptedRefreshToken).toBeNull();
    expect(mockRow?.meetApiSupported).toBeNull();
    expect(fetchMock).toHaveBeenLastCalledWith(
      'https://oauth2.googleapis.com/revoke',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('re-probes Meet API and upgrades accountTier from PERSONAL to WORKSPACE', async () => {
    const service = new GoogleOAuthService();
    const { authUrl } = await service.createAuthorizationUrl('admin-1');
    const state = new URL(authUrl).searchParams.get('state')!;

    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          access_token: 'ya29.upgraded',
          refresh_token: '1//upgraded',
          expires_in: 3600,
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { email: 'host@emtyaz.om' }))
      .mockResolvedValueOnce(makeMockResponse(403, {}));

    await service.handleCallback({ code: 'code-1', state });
    expect(mockRow?.accountTier).toBe('PERSONAL');

    fetchMock.mockResolvedValueOnce(
      makeMockResponse(200, {
        name: 'spaces/new',
        config: { artifactConfig: { recordingConfig: { autoRecordingGeneration: 'ON' } } },
      }),
    );

    const probed = await service.probeConnection();
    expect(probed.accountTier).toBe('WORKSPACE');
    expect(probed.meetApiSupported).toBe(true);
  });

  it('rejects callback when required Calendar or Drive scopes are missing', async () => {
    const service = new GoogleOAuthService();
    const { authUrl } = await service.createAuthorizationUrl('admin-1');
    const state = new URL(authUrl).searchParams.get('state')!;

    fetchMock.mockResolvedValueOnce(
      makeMockResponse(200, {
        access_token: 'ya29.partial',
        refresh_token: '1//partial',
        expires_in: 3600,
        scope: 'openid email https://www.googleapis.com/auth/calendar.events',
      }),
    );

    await expect(service.handleCallback({ code: 'code-partial', state })).rejects.toThrow(
      BadRequestException,
    );
    expect(mockRow).toBeNull();
  });

  it('rejects callback when initiating admin is deactivated, deleted, or lacks settings permission', async () => {
    const service = new GoogleOAuthService();
    const { authUrl } = await service.createAuthorizationUrl('admin-1');
    const state = new URL(authUrl).searchParams.get('state')!;

    mockAdminUser = {
      id: 'admin-1',
      role: 'ADMIN',
      isActive: true,
      deletedAt: null,
      adminRoleId: 'role-limited',
      rolePermissions: ['overview'],
    };

    await expect(service.handleCallback({ code: 'code-1', state })).rejects.toThrow(
      ForbiddenException,
    );
    expect(fetchMock).not.toHaveBeenCalled();

    const { authUrl: authUrl2 } = await service.createAuthorizationUrl('admin-1');
    const state2 = new URL(authUrl2).searchParams.get('state')!;
    mockAdminUser = {
      id: 'admin-1',
      role: 'ADMIN',
      isActive: false,
      deletedAt: null,
      adminRoleId: null,
      rolePermissions: null,
    };
    await expect(service.handleCallback({ code: 'code-2', state: state2 })).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('does not reuse refresh_token from a different email or a disconnected connection', async () => {
    const service = new GoogleOAuthService();
    const { authUrl: u1 } = await service.createAuthorizationUrl('admin-1');
    const s1 = new URL(u1).searchParams.get('state')!;

    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          access_token: 'ya29.acct1',
          refresh_token: '1//acct1-refresh',
          expires_in: 3600,
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { email: 'first@emtyaz.om' }))
      .mockResolvedValueOnce(makeMockResponse(403, {}));

    await service.handleCallback({ code: 'c1', state: s1 });

    // Reconnecting with a DIFFERENT Google email without refresh_token must reject
    const { authUrl: u2 } = await service.createAuthorizationUrl('admin-1');
    const s2 = new URL(u2).searchParams.get('state')!;
    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          access_token: 'ya29.acct2',
          expires_in: 3600,
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { email: 'other@emtyaz.om' }))
      .mockResolvedValueOnce(makeMockResponse(403, {}));

    await expect(service.handleCallback({ code: 'c2', state: s2 })).rejects.toThrow(
      BadRequestException,
    );

    // Same email after DISCONNECTED (when encryptedRefreshToken cleared or status DISCONNECTED) must not reuse
    mockRow!.status = 'DISCONNECTED';
    const { authUrl: u3 } = await service.createAuthorizationUrl('admin-1');
    const s3 = new URL(u3).searchParams.get('state')!;
    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          access_token: 'ya29.acct1-again',
          expires_in: 3600,
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { email: 'first@emtyaz.om' }))
      .mockResolvedValueOnce(makeMockResponse(403, {}));

    await expect(service.handleCallback({ code: 'c3', state: s3 })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('coalesces concurrent getValidAccessToken refreshes and prevents stale refresh from resurrecting disconnected state', async () => {
    const auditMock = {
      audit: jest.fn(async () => {}),
    } as unknown as AdminAuditService;
    const service = new GoogleOAuthService(undefined, auditMock);
    const { authUrl } = await service.createAuthorizationUrl('admin-1');
    const state = new URL(authUrl).searchParams.get('state')!;

    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          access_token: 'ya29.initial',
          refresh_token: '1//initial-refresh',
          expires_in: 3600,
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { email: 'host@emtyaz.om' }))
      .mockResolvedValueOnce(makeMockResponse(403, {}));

    await service.handleCallback({ code: 'c1', state });
    expect((auditMock.audit as jest.Mock)).toHaveBeenCalledWith(
      'admin-1',
      'settings.google.connect.complete',
      'integration',
      'global',
      expect.objectContaining({ email: 'host@emtyaz.om' }),
      expect.any(Object),
    );

    mockRow!.accessTokenExpiresAt = new Date(Date.now() - 60_000);
    fetchMock.mockResolvedValueOnce(
      makeMockResponse(200, {
        access_token: 'ya29.coalesced-token',
        expires_in: 3600,
      }),
    );

    const callsBefore = fetchMock.mock.calls.length;
    const [t1, t2] = await Promise.all([
      service.getValidAccessToken(),
      service.getValidAccessToken(),
    ]);
    expect(t1).toBe('ya29.coalesced-token');
    expect(t2).toBe('ya29.coalesced-token');
    expect(fetchMock.mock.calls.length - callsBefore).toBe(1);

    // Concurrent disconnect during refresh must NOT be resurrected
    mockRow!.accessTokenExpiresAt = new Date(Date.now() - 60_000);
    mockGuardedUpdatedAtSnapshot = mockRow!.updatedAt.getTime();
    fetchMock.mockImplementationOnce(async () => {
      mockRow!.status = 'DISCONNECTED';
      mockRow!.encryptedAccessToken = null;
      mockRow!.encryptedRefreshToken = null;
      mockRow!.updatedAt = new Date(mockRow!.updatedAt.getTime() + 5000);
      return makeMockResponse(200, {
        access_token: 'ya29.stale-resurrection',
        expires_in: 3600,
      });
    });

    await expect(service.getValidAccessToken()).rejects.toThrow(ServiceUnavailableException);
    expect(mockRow?.status).toBe('DISCONNECTED');
    expect(mockRow?.encryptedAccessToken).toBeNull();
  });

  it('distinguishes GCP SERVICE_DISABLED / ACCESS_TOKEN_SCOPE_INSUFFICIENT in probeMeetApiWithToken', async () => {
    const service = new GoogleOAuthService();
    fetchMock.mockResolvedValueOnce(
      makeMockResponse(403, {
        error: {
          code: 403,
          message: 'Meet REST API has not been used in project 12345 before or it is disabled.',
          status: 'PERMISSION_DENIED',
          details: [{ reason: 'SERVICE_DISABLED' }],
        },
      }),
    );

    const result = await service.probeMeetApiWithToken('ya29.test');
    expect(result.accountTier).toBe('UNKNOWN');
    expect(result.meetApiSupported).toBeNull();
    expect(result.error).toContain('enable Meet API');
  });

  it('throws ServiceUnavailableException when encryption key is missing in production', async () => {
    delete process.env.GOOGLE_OAUTH_ENCRYPTION_KEY;
    delete process.env.BETTER_AUTH_SECRET;
    process.env.NODE_ENV = 'production';
    config.reload(process.env);

    const service = new GoogleOAuthService();
    await expect(service.createAuthorizationUrl('admin-1')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
