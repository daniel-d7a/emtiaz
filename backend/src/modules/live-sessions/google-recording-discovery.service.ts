import { Injectable, Logger } from '@nestjs/common';
import { GoogleOAuthService } from './google-oauth.service';
import { GOOGLE_DRIVE_FILE_ID_RE, sanitizeGoogleApiError } from './video-provider';

const CONFERENCE_OVERLAP_BEFORE_MS = 30 * 60 * 1000;
const CONFERENCE_OVERLAP_AFTER_MS = 2 * 60 * 60 * 1000;
const DRIVE_SEARCH_BEFORE_MS = 15 * 60 * 1000;
const DRIVE_SEARCH_AFTER_MS = 2 * 60 * 60 * 1000;
const GOOGLE_API_TIMEOUT_MS = 15_000;
const MAX_DISCOVERY_PAGES = 5;

const MEET_CONFERENCE_RECORD_NAME_RE = /^conferenceRecords\/[A-Za-z0-9_-]+$/;
const MEET_SPACE_NAME_RE = /^spaces\/[A-Za-z0-9_-]+$/;

function withTimeoutSignal(): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(GOOGLE_API_TIMEOUT_MS);
  }
  return undefined;
}

export interface RecordingDiscoveryInput {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  googleEventId: string | null;
  googleSpaceName: string | null;
  googleMeetCode: string | null;
}

export interface DiscoveredRecording {
  fileId: string;
  name: string | null;
  mimeType: string | null;
  createdTime: string | null;
  source: 'meet_api' | 'calendar_attachment' | 'drive_search';
}

interface MeetConferenceRecord {
  name?: string;
  startTime?: string;
  endTime?: string;
}

interface MeetRecording {
  name?: string;
  state?: string;
  startTime?: string;
  endTime?: string;
  driveDestination?: {
    file?: string;
    exportUri?: string;
  };
}

interface CalendarAttachment {
  fileId?: string;
  fileUrl?: string;
  title?: string;
  mimeType?: string;
}

interface DriveFileItem {
  id?: string;
  name?: string;
  mimeType?: string;
  createdTime?: string;
}

export function formatRecordingAttachmentTitle(
  sessionTitle: string,
  index: number,
  total: number,
): string {
  const base = `${sessionTitle} — Recording`;
  return total > 1 ? `${base} (Part ${index + 1})` : base;
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function extractDriveFileId(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (GOOGLE_DRIVE_FILE_ID_RE.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'drive.google.com') {
      return null;
    }
    const match = parsed.pathname.match(/^\/file\/d\/([^/]+)/);
    const id = match?.[1];
    return id && GOOGLE_DRIVE_FILE_ID_RE.test(id) ? id : null;
  } catch {
    return null;
  }
}

function normalizeMatchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u064B-\u065F\u0670]/g, '')
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesMeetCode(fileName: string, meetCode: string | null): boolean {
  if (!meetCode) return false;
  const lowerName = fileName.toLowerCase();
  const compactName = lowerName.replace(/[^a-z0-9]/g, '');
  const trimmedCode = meetCode.trim().toLowerCase();
  const compactCode = trimmedCode.replace(/[^a-z0-9]/g, '');
  return (
    (trimmedCode.length >= 6 && lowerName.includes(trimmedCode)) ||
    (compactCode.length >= 6 && compactName.includes(compactCode))
  );
}

function matchesTitleBoundary(fileName: string, sessionTitle: string): boolean {
  const normalizedTitle = normalizeMatchText(sessionTitle);
  if (normalizedTitle.length < 4) return false;
  const normalizedFileName = normalizeMatchText(fileName);
  return ` ${normalizedFileName} `.includes(` ${normalizedTitle} `);
}

function matchesMeetCodeOrTitle(
  fileName: string,
  meetCode: string | null,
  sessionTitle: string,
): boolean {
  return matchesMeetCode(fileName, meetCode) || matchesTitleBoundary(fileName, sessionTitle);
}

function deduplicateAndSort(items: DiscoveredRecording[]): DiscoveredRecording[] {
  const seen = new Map<string, DiscoveredRecording>();
  const sourceRank: Record<DiscoveredRecording['source'], number> = {
    meet_api: 0,
    calendar_attachment: 1,
    drive_search: 2,
  };

  for (const item of items) {
    const existing = seen.get(item.fileId);
    if (!existing) {
      seen.set(item.fileId, item);
      continue;
    }
    if (sourceRank[item.source] < sourceRank[existing.source]) {
      seen.set(item.fileId, {
        ...existing,
        ...item,
        createdTime: item.createdTime ?? existing.createdTime,
        name: item.name ?? existing.name,
        mimeType: item.mimeType ?? existing.mimeType,
      });
    } else if (!existing.createdTime && item.createdTime) {
      existing.createdTime = item.createdTime;
    }
  }

  return [...seen.values()].sort((a, b) => {
    const aMs = a.createdTime ? Date.parse(a.createdTime) : Number.NaN;
    const bMs = b.createdTime ? Date.parse(b.createdTime) : Number.NaN;
    const aValid = Number.isFinite(aMs);
    const bValid = Number.isFinite(bMs);
    if (aValid && bValid && aMs !== bMs) return aMs - bMs;
    if (aValid !== bValid) return aValid ? -1 : 1;
    return a.fileId.localeCompare(b.fileId);
  });
}

@Injectable()
export class GoogleRecordingDiscoveryService {
  private readonly logger = new Logger(GoogleRecordingDiscoveryService.name);

  constructor(private readonly googleOAuth: GoogleOAuthService) {}

  async discoverRecordings(session: RecordingDiscoveryInput): Promise<DiscoveredRecording[]> {
    const accessToken = await this.googleOAuth.getValidAccessToken();

    // Strategy 1: Meet REST API (Workspace — exact conferenceRecords -> recordings).
    if (session.googleSpaceName) {
      const fromMeet = await this.discoverViaMeetApi(accessToken, session);
      if (fromMeet.length > 0) {
        return deduplicateAndSort(fromMeet);
      }
    }

    // Strategy 2a: Google Calendar event attachments (video/*).
    if (session.googleEventId) {
      const fromCalendar = await this.discoverViaCalendarAttachments(accessToken, session);
      if (fromCalendar.length > 0) {
        return deduplicateAndSort(fromCalendar);
      }
    }

    // Strategy 2b: Google Drive "Meet Recordings" folder search by time window + meet code/title.
    const fromDrive = await this.discoverViaDriveSearch(accessToken, session);
    return deduplicateAndSort(fromDrive);
  }

  private async discoverViaMeetApi(
    accessToken: string,
    session: RecordingDiscoveryInput,
  ): Promise<DiscoveredRecording[]> {
    const spaceName = session.googleSpaceName?.trim() ?? '';
    if (!MEET_SPACE_NAME_RE.test(spaceName)) {
      this.logger.warn(
        `Invalid googleSpaceName format for session ${session.id}; skipping Meet API lookup`,
      );
      return [];
    }

    const filter = `space.name="${spaceName}"`;
    const baseRecordsUrl = `https://meet.googleapis.com/v2/conferenceRecords?filter=${encodeURIComponent(filter)}`;
    const allRecords: MeetConferenceRecord[] = [];
    let recordsPageToken: string | undefined;

    for (let page = 0; page < MAX_DISCOVERY_PAGES; page += 1) {
      const recordsUrl = recordsPageToken
        ? `${baseRecordsUrl}&pageToken=${encodeURIComponent(recordsPageToken)}`
        : baseRecordsUrl;

      const res = await fetch(recordsUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: withTimeoutSignal(),
      });

      if (res.status === 400 || res.status === 403 || res.status === 404) {
        this.logger.warn(
          `Meet API conferenceRecords unavailable for session ${session.id} (HTTP ${res.status}); falling back to Calendar/Drive`,
        );
        return [];
      }

      const body = (await res.json().catch(() => ({}))) as {
        conferenceRecords?: MeetConferenceRecord[];
        nextPageToken?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(
          `Meet API conferenceRecords failed (HTTP ${res.status}): ${sanitizeGoogleApiError(body.error?.message)}`,
        );
      }

      allRecords.push(...(body.conferenceRecords ?? []));
      if (!body.nextPageToken) break;
      recordsPageToken = body.nextPageToken;
    }

    const windowStartMs = session.startsAt.getTime() - CONFERENCE_OVERLAP_BEFORE_MS;
    const windowEndMs = session.endsAt.getTime() + CONFERENCE_OVERLAP_AFTER_MS;

    const matchingRecords = allRecords.filter((record) => {
      if (!record.name || !MEET_CONFERENCE_RECORD_NAME_RE.test(record.name)) return false;
      if (!record.startTime) return false;
      const startMs = Date.parse(record.startTime);
      if (!Number.isFinite(startMs)) return false;
      const endMs = record.endTime ? Date.parse(record.endTime) : windowEndMs;
      const effectiveEndMs = Number.isFinite(endMs) ? endMs : windowEndMs;
      return startMs <= windowEndMs && effectiveEndMs >= windowStartMs;
    });

    const discovered: DiscoveredRecording[] = [];
    for (const record of matchingRecords) {
      let recPageToken: string | undefined;
      for (let page = 0; page < MAX_DISCOVERY_PAGES; page += 1) {
        const recUrl = recPageToken
          ? `https://meet.googleapis.com/v2/${record.name}/recordings?pageToken=${encodeURIComponent(recPageToken)}`
          : `https://meet.googleapis.com/v2/${record.name}/recordings`;

        const recRes = await fetch(recUrl, {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: withTimeoutSignal(),
        });

        if (recRes.status === 403 || recRes.status === 404) {
          this.logger.warn(
            `Meet API recordings unavailable for ${record.name} (HTTP ${recRes.status}); continuing fallback`,
          );
          break;
        }

        const recBody = (await recRes.json().catch(() => ({}))) as {
          recordings?: MeetRecording[];
          nextPageToken?: string;
          error?: { message?: string };
        };
        if (!recRes.ok) {
          throw new Error(
            `Meet API recordings failed (HTTP ${recRes.status}): ${sanitizeGoogleApiError(recBody.error?.message)}`,
          );
        }

        for (const rec of recBody.recordings ?? []) {
          if (rec.state !== 'FILE_GENERATED') continue;
          const fileId = extractDriveFileId(rec.driveDestination?.file);
          if (!fileId) continue;
          discovered.push({
            fileId,
            name: null,
            mimeType: null,
            createdTime: rec.startTime ?? record.startTime ?? null,
            source: 'meet_api',
          });
        }

        if (!recBody.nextPageToken) break;
        recPageToken = recBody.nextPageToken;
      }
    }

    return discovered;
  }

  private async discoverViaCalendarAttachments(
    accessToken: string,
    session: RecordingDiscoveryInput,
  ): Promise<DiscoveredRecording[]> {
    const eventId = encodeURIComponent(session.googleEventId!);
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${eventId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: withTimeoutSignal(),
      },
    );

    if (res.status === 403 || res.status === 404) {
      this.logger.warn(
        `Calendar event ${session.googleEventId} unavailable for recording lookup (HTTP ${res.status}); falling back to Drive search`,
      );
      return [];
    }

    const body = (await res.json().catch(() => ({}))) as {
      attachments?: CalendarAttachment[];
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(
        `Calendar event lookup failed (HTTP ${res.status}): ${sanitizeGoogleApiError(body.error?.message)}`,
      );
    }

    const discovered: DiscoveredRecording[] = [];
    for (const attachment of body.attachments ?? []) {
      const mimeType = attachment.mimeType ?? '';
      if (!mimeType.startsWith('video/')) continue;
      const fileId =
        extractDriveFileId(attachment.fileId) ?? extractDriveFileId(attachment.fileUrl);
      if (!fileId) continue;
      discovered.push({
        fileId,
        name: attachment.title ?? null,
        mimeType: mimeType || null,
        createdTime: null,
        source: 'calendar_attachment',
      });
    }

    return discovered;
  }

  private async discoverViaDriveSearch(
    accessToken: string,
    session: RecordingDiscoveryInput,
  ): Promise<DiscoveredRecording[]> {
    const folderQuery =
      "(name = 'Meet Recordings' or name = 'تسجيلات Meet') and mimeType = 'application/vnd.google-apps.folder' and trashed = false";
    const folderRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(folderQuery)}&fields=files(id,name)&pageSize=10&supportsAllDrives=true&includeItemsFromAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: withTimeoutSignal(),
      },
    );

    const folderBody = (await folderRes.json().catch(() => ({}))) as {
      files?: DriveFileItem[];
      error?: { message?: string };
    };
    if (!folderRes.ok) {
      throw new Error(
        `Drive Meet Recordings folder lookup failed (HTTP ${folderRes.status}): ${sanitizeGoogleApiError(folderBody.error?.message)}`,
      );
    }

    const folderIds = (folderBody.files ?? [])
      .map((f) => f.id)
      .filter((id): id is string => Boolean(id && GOOGLE_DRIVE_FILE_ID_RE.test(id)));
    if (folderIds.length === 0) {
      return [];
    }

    const windowStartIso = new Date(session.startsAt.getTime() - DRIVE_SEARCH_BEFORE_MS).toISOString();
    const windowEndIso = new Date(session.endsAt.getTime() + DRIVE_SEARCH_AFTER_MS).toISOString();
    const parentClause = folderIds
      .map((id) => `'${escapeDriveQueryValue(id)}' in parents`)
      .join(' or ');

    const fileQuery = [
      "mimeType contains 'video/'",
      'trashed = false',
      `(${parentClause})`,
      `createdTime >= '${escapeDriveQueryValue(windowStartIso)}'`,
      `createdTime <= '${escapeDriveQueryValue(windowEndIso)}'`,
    ].join(' and ');

    const baseFilesUrl =
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(fileQuery)}` +
      '&fields=nextPageToken,files(id,name,mimeType,createdTime)&orderBy=createdTime%20asc&pageSize=100' +
      '&supportsAllDrives=true&includeItemsFromAllDrives=true';

    const allFiles: DriveFileItem[] = [];
    let filesPageToken: string | undefined;
    for (let page = 0; page < MAX_DISCOVERY_PAGES; page += 1) {
      const filesUrl = filesPageToken
        ? `${baseFilesUrl}&pageToken=${encodeURIComponent(filesPageToken)}`
        : baseFilesUrl;
      const filesRes = await fetch(filesUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: withTimeoutSignal(),
      });

      const filesBody = (await filesRes.json().catch(() => ({}))) as {
        files?: DriveFileItem[];
        nextPageToken?: string;
        error?: { message?: string };
      };
      if (!filesRes.ok) {
        throw new Error(
          `Drive recording search failed (HTTP ${filesRes.status}): ${sanitizeGoogleApiError(filesBody.error?.message)}`,
        );
      }

      allFiles.push(...(filesBody.files ?? []));
      if (!filesBody.nextPageToken) break;
      filesPageToken = filesBody.nextPageToken;
    }

    const meetCodeMatches: DiscoveredRecording[] = [];
    const titleMatches: DiscoveredRecording[] = [];

    for (const file of allFiles) {
      const fileId = extractDriveFileId(file.id);
      if (!fileId || !file.name) continue;

      if (matchesMeetCode(file.name, session.googleMeetCode)) {
        meetCodeMatches.push({
          fileId,
          name: file.name,
          mimeType: file.mimeType ?? null,
          createdTime: file.createdTime ?? null,
          source: 'drive_search',
        });
      } else if (matchesTitleBoundary(file.name, session.title)) {
        titleMatches.push({
          fileId,
          name: file.name,
          mimeType: file.mimeType ?? null,
          createdTime: file.createdTime ?? null,
          source: 'drive_search',
        });
      }
    }

    return meetCodeMatches.length > 0 ? meetCodeMatches : titleMatches;
  }
}
