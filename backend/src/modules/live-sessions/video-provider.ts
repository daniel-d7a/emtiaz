import { Injectable } from '@nestjs/common';
import { GoogleOAuthService } from './google-oauth.service';

export const VIDEO_PROVIDER = 'VIDEO_PROVIDER';
export const GOOGLE_DRIVE_FILE_ID_RE = /^[A-Za-z0-9_-]{10,128}$/;

const MAX_PG_INT = 2_147_483_647;
const GOOGLE_API_TIMEOUT_MS = 15_000;

function withTimeoutSignal(): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(GOOGLE_API_TIMEOUT_MS);
  }
  return undefined;
}

export type VideoProviderName = 'GOOGLE_DRIVE' | 'BUNNY_STREAM';

export interface PreparedPlaybackAccess {
  url: string;
  mimeType?: string;
  fileSizeBytes?: number;
}

/**
 * Provider abstraction for recorded lecture playback.
 *
 * Swap point for Bunny Stream:
 *   Implement `BunnyStreamVideoProvider implements VideoProvider` with
 *   `readonly provider = 'BUNNY_STREAM' as const`, returning canonical
 *   `https://iframe.mediadelivery.net/embed/{libraryId}/{videoGuid}` URLs
 *   from `buildEmbedUrl`, and bind `VIDEO_PROVIDER` to it in
 *   `LiveSessionsModule`. Existing `lesson_attachments` rows already store
 *   `provider` and `externalId`, so no schema migration or student UI rewrite
 *   is required.
 */
export interface VideoProvider {
  readonly provider: VideoProviderName;
  buildEmbedUrl(externalId: string): string;
  preparePlaybackAccess(externalId: string): Promise<PreparedPlaybackAccess>;
}

export function sanitizeGoogleApiError(err: unknown): string {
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

interface DriveFileMetadataResponse {
  id?: string;
  mimeType?: string;
  size?: string;
  copyRequiresWriterPermission?: boolean;
  error?: { message?: string };
}

interface DrivePermissionErrorResponse {
  error?: {
    code?: number;
    message?: string;
    errors?: Array<{ reason?: string; message?: string }>;
  };
}

function parsePgSafeFileSize(rawSize: string | undefined): number | undefined {
  if (!rawSize) return undefined;
  const parsed = Number(rawSize);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_PG_INT) {
    return undefined;
  }
  return parsed;
}

function isPermissionAlreadyExists(status: number, body: DrivePermissionErrorResponse): boolean {
  if (status === 409) return true;
  if (status !== 400 && status !== 403) return false;
  const message = body.error?.message ?? '';
  if (/already\s*exist|duplicate/i.test(message)) return true;
  const reasons = body.error?.errors ?? [];
  return reasons.some(
    (entry) =>
      /alreadyExists|duplicate/i.test(entry.reason ?? '') ||
      /already\s*exist|duplicate/i.test(entry.message ?? ''),
  );
}

@Injectable()
export class GoogleDriveVideoProvider implements VideoProvider {
  readonly provider = 'GOOGLE_DRIVE' as const;

  constructor(private readonly googleOAuth: GoogleOAuthService) {}

  buildEmbedUrl(fileId: string): string {
    const trimmed = fileId.trim();
    if (!GOOGLE_DRIVE_FILE_ID_RE.test(trimmed)) {
      throw new Error('Invalid Google Drive file ID');
    }
    return `https://drive.google.com/file/d/${trimmed}/preview`;
  }

  async preparePlaybackAccess(fileId: string): Promise<PreparedPlaybackAccess> {
    const trimmed = fileId.trim();
    const url = this.buildEmbedUrl(trimmed);
    const accessToken = await this.googleOAuth.getValidAccessToken();
    const encodedId = encodeURIComponent(trimmed);

    // 1. Disable download / print / copy for viewers.
    const patchRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodedId}?fields=id,mimeType,size,copyRequiresWriterPermission&supportsAllDrives=true`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ copyRequiresWriterPermission: true }),
        signal: withTimeoutSignal(),
      },
    );

    const patchBody = (await patchRes.json().catch(() => ({}))) as DriveFileMetadataResponse;
    if (!patchRes.ok) {
      const reason = patchBody.error?.message ?? `HTTP ${patchRes.status}`;
      throw new Error(`Failed to restrict Google Drive download permissions: ${sanitizeGoogleApiError(reason)}`);
    }

    // 2. Grant unlisted link-only viewer access (idempotent).
    const permRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodedId}/permissions?supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          type: 'anyone',
          role: 'reader',
          allowFileDiscovery: false,
        }),
        signal: withTimeoutSignal(),
      },
    );

    if (!permRes.ok) {
      const permBody = (await permRes.json().catch(() => ({}))) as DrivePermissionErrorResponse;
      if (!isPermissionAlreadyExists(permRes.status, permBody)) {
        const reason = permBody.error?.message ?? `HTTP ${permRes.status}`;
        throw new Error(`Failed to grant Google Drive viewer permission: ${sanitizeGoogleApiError(reason)}`);
      }
    }

    const mimeType = typeof patchBody.mimeType === 'string' && patchBody.mimeType
      ? patchBody.mimeType
      : undefined;
    const fileSizeBytes = parsePgSafeFileSize(patchBody.size);

    return {
      url,
      ...(mimeType ? { mimeType } : {}),
      ...(fileSizeBytes !== undefined ? { fileSizeBytes } : {}),
    };
  }
}
