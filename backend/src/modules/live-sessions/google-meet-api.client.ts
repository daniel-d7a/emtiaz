import {
  BadGatewayException,
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { GoogleOAuthService } from './google-oauth.service';

const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';
const MEET_API_BASE = 'https://meet.googleapis.com/v2';
const SPACE_NAME_RE = /^spaces\/[A-Za-z0-9_-]+$/;
const GOOGLE_API_TIMEOUT_MS = 15_000;

export type CreateCalendarMeetEventInput = {
  summary: string;
  description?: string | null;
  startsAt: Date;
  endsAt: Date;
  timeZone: string;
  teacherEmail: string;
};

export type CreateCalendarMeetEventResult = {
  eventId: string;
  meetingUrl: string;
  meetCode: string;
};

export type UpdateCalendarEventInput = {
  eventId: string;
  summary?: string;
  description?: string | null;
  startsAt?: Date;
  endsAt?: Date;
  timeZone?: string;
  teacherEmail?: string;
};

export type DeleteCalendarEventResult = {
  deleted: boolean;
  alreadyDeleted: boolean;
};

export type GetSpaceResult =
  | { status: 'OK'; spaceName: string }
  | { status: 'MANUAL_REQUIRED'; error: string }
  | { status: 'FAILED'; error: string };

export type AssignCohostResult =
  | { status: 'ASSIGNED' }
  | { status: 'MANUAL_REQUIRED'; error: string }
  | { status: 'FAILED'; error: string };

export type EnableAutoRecordingResult =
  | { status: 'ENABLED' }
  | { status: 'MANUAL_REQUIRED'; error: string }
  | { status: 'FAILED'; error: string };

type CalendarEventApiResponse = {
  id?: string;
  hangoutLink?: string;
  conferenceData?: {
    conferenceId?: string;
    createRequest?: {
      requestId?: string;
      status?: {
        statusCode?: string;
      };
    };
    entryPoints?: Array<{
      entryPointType?: string;
      uri?: string;
    }>;
  };
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
};

type MeetSpaceApiResponse = {
  name?: string;
  config?: {
    artifactConfig?: {
      recordingConfig?: {
        autoRecordingGeneration?: string;
      };
    };
  };
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
};

function sanitizeGoogleError(err: unknown): string {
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

function extractMeetCode(
  meetingUrl: string,
  conferenceId?: string | null,
): string {
  if (conferenceId?.trim()) {
    return conferenceId.trim();
  }
  try {
    const parsed = new URL(meetingUrl);
    const segment = parsed.pathname.split('/').filter(Boolean).pop();
    if (segment) return segment;
  } catch {
    // Fall through to empty string check below
  }
  return '';
}

function isUnsupportedMeetStatus(status: number, grpcStatus?: string, message?: string): boolean {
  if (status === 403 || status === 404 || status === 501) return true;
  if (
    status === 400 &&
    (grpcStatus === 'FAILED_PRECONDITION' ||
      grpcStatus === 'PERMISSION_DENIED' ||
      grpcStatus === 'UNIMPLEMENTED' ||
      !message ||
      /not supported|not available|workspace|upgrade|eligible|license|permission|precondition|disabled|artifact|recording/i.test(
        message,
      ))
  ) {
    return true;
  }
  return false;
}

function withTimeoutSignal(): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(GOOGLE_API_TIMEOUT_MS);
  }
  return undefined;
}

@Injectable()
export class GoogleMeetApiClient {
  constructor(private readonly oauth: GoogleOAuthService) {}

  private async getAuthHeaders(includeJson = true): Promise<Record<string, string>> {
    const accessToken = await this.oauth.getValidAccessToken();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
    };
    if (includeJson) {
      headers['content-type'] = 'application/json';
    }
    return headers;
  }

  /**
   * Creates a Google Calendar event with an auto-generated Google Meet link.
   * Invites ONLY the teacher (`attendees: [{ email: teacherEmail }]`), never students.
   */
  async createCalendarMeetEvent(
    input: CreateCalendarMeetEventInput,
  ): Promise<CreateCalendarMeetEventResult> {
    const headers = await this.getAuthHeaders(true);
    const payload: Record<string, unknown> = {
      summary: input.summary,
      ...(input.description ? { description: input.description } : {}),
      start: {
        dateTime: input.startsAt.toISOString(),
        timeZone: input.timeZone,
      },
      end: {
        dateTime: input.endsAt.toISOString(),
        timeZone: input.timeZone,
      },
      attendees: [{ email: input.teacherEmail }],
      conferenceData: {
        createRequest: {
          requestId: randomUUID(),
          conferenceSolutionKey: { type: 'hangoutsMeet' },
        },
      },
    };

    let res: Response;
    try {
      res = await fetch(
        `${CALENDAR_API_BASE}/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: withTimeoutSignal(),
        },
      );
    } catch (err) {
      throw new BadGatewayException(
        `Google Calendar request failed: ${sanitizeGoogleError(err)}`,
      );
    }

    const body = (await res.json().catch(() => ({}))) as CalendarEventApiResponse;
    if (!res.ok) {
      const reason = body.error?.message ?? `HTTP ${res.status}`;
      throw new BadGatewayException(
        `Failed to create Google Calendar Meet event: ${sanitizeGoogleError(reason)}`,
      );
    }

    const eventId = body.id?.trim() ?? '';
    const extractMeetingInfo = (ev: CalendarEventApiResponse) => {
      const url =
        ev.hangoutLink?.trim() ||
        ev.conferenceData?.entryPoints
          ?.find((e) => e.entryPointType === 'video' && e.uri?.trim())
          ?.uri?.trim() ||
        '';
      const code = extractMeetCode(url, ev.conferenceData?.conferenceId);
      return { url, code };
    };

    let { url: meetingUrl, code: meetCode } = extractMeetingInfo(body);

    if (!eventId) {
      throw new BadGatewayException(
        'Google Calendar event was created without a Google Meet link',
      );
    }

    if (!meetingUrl) {
      let statusCode = body.conferenceData?.createRequest?.status?.statusCode;
      for (let attempt = 0; attempt < 2 && !meetingUrl && statusCode === 'pending'; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        try {
          const pollHeaders = await this.getAuthHeaders(false);
          const pollRes = await fetch(
            `${CALENDAR_API_BASE}/calendars/primary/events/${encodeURIComponent(eventId)}`,
            {
              method: 'GET',
              headers: pollHeaders,
              signal: withTimeoutSignal(),
            },
          );
          if (!pollRes.ok) break;
          const pollBody = (await pollRes.json().catch(() => ({}))) as CalendarEventApiResponse;
          const info = extractMeetingInfo(pollBody);
          meetingUrl = info.url;
          meetCode = info.code;
          statusCode = pollBody.conferenceData?.createRequest?.status?.statusCode;
        } catch {
          break;
        }
      }
    }

    if (!meetingUrl) {
      try {
        await this.deleteCalendarEvent(eventId);
      } catch {
        // Best-effort cleanup so no orphaned Calendar event is leaked
      }
      throw new BadGatewayException(
        'Google Calendar event was created without a Google Meet link',
      );
    }

    return { eventId, meetingUrl, meetCode };
  }

  /**
   * Patches an existing Google Calendar event and emails the teacher (`sendUpdates=all`).
   */
  async updateCalendarEvent(input: UpdateCalendarEventInput): Promise<void> {
    const eventId = input.eventId.trim();
    if (!eventId) {
      throw new BadRequestException('Google Calendar eventId is required');
    }

    const payload: Record<string, unknown> = {};
    if (input.summary !== undefined) payload.summary = input.summary;
    if (input.description !== undefined) payload.description = input.description;
    if (input.startsAt !== undefined) {
      payload.start = {
        dateTime: input.startsAt.toISOString(),
        ...(input.timeZone ? { timeZone: input.timeZone } : {}),
      };
    }
    if (input.endsAt !== undefined) {
      payload.end = {
        dateTime: input.endsAt.toISOString(),
        ...(input.timeZone ? { timeZone: input.timeZone } : {}),
      };
    }
    if (input.teacherEmail !== undefined) {
      payload.attendees = [{ email: input.teacherEmail }];
    }

    if (Object.keys(payload).length === 0) return;

    const headers = await this.getAuthHeaders(true);
    let res: Response;
    try {
      res = await fetch(
        `${CALENDAR_API_BASE}/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=all`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify(payload),
          signal: withTimeoutSignal(),
        },
      );
    } catch (err) {
      throw new BadGatewayException(
        `Google Calendar update failed: ${sanitizeGoogleError(err)}`,
      );
    }

    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as CalendarEventApiResponse;
      const reason = body.error?.message ?? `HTTP ${res.status}`;
      throw new BadGatewayException(
        `Failed to update Google Calendar event: ${sanitizeGoogleError(reason)}`,
      );
    }
  }

  /**
   * Deletes a Google Calendar event and sends cancellation email (`sendUpdates=all`).
   * Treats 404/410 as already deleted.
   */
  async deleteCalendarEvent(eventId: string): Promise<DeleteCalendarEventResult> {
    const trimmed = eventId.trim();
    if (!trimmed) {
      return { deleted: false, alreadyDeleted: true };
    }

    const headers = await this.getAuthHeaders(false);
    let res: Response;
    try {
      res = await fetch(
        `${CALENDAR_API_BASE}/calendars/primary/events/${encodeURIComponent(trimmed)}?sendUpdates=all`,
        {
          method: 'DELETE',
          headers,
          signal: withTimeoutSignal(),
        },
      );
    } catch (err) {
      throw new BadGatewayException(
        `Google Calendar delete failed: ${sanitizeGoogleError(err)}`,
      );
    }

    if (res.status === 404 || res.status === 410) {
      return { deleted: false, alreadyDeleted: true };
    }

    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as CalendarEventApiResponse;
      const reason = body.error?.message ?? `HTTP ${res.status}`;
      throw new BadGatewayException(
        `Failed to delete Google Calendar event: ${sanitizeGoogleError(reason)}`,
      );
    }

    return { deleted: true, alreadyDeleted: false };
  }

  /**
   * Resolves a Meet REST API space resource name (`spaces/...`) from a meeting code.
   */
  async getSpaceByMeetingCode(meetCode: string): Promise<GetSpaceResult> {
    const trimmed = meetCode.trim();
    if (!trimmed) {
      return { status: 'MANUAL_REQUIRED', error: 'Missing Google Meet code' };
    }

    try {
      const headers = await this.getAuthHeaders(false);
      const res = await fetch(
        `${MEET_API_BASE}/spaces/${encodeURIComponent(trimmed)}`,
        {
          method: 'GET',
          headers,
          signal: withTimeoutSignal(),
        },
      );

      const body = (await res.json().catch(() => ({}))) as MeetSpaceApiResponse;
      if (res.ok && body.name?.trim() && SPACE_NAME_RE.test(body.name.trim())) {
        return { status: 'OK', spaceName: body.name.trim() };
      }

      const reason = sanitizeGoogleError(
        body.error?.message ?? `Meet API getSpace failed (HTTP ${res.status})`,
      );
      if (isUnsupportedMeetStatus(res.status, body.error?.status, body.error?.message)) {
        return { status: 'MANUAL_REQUIRED', error: reason };
      }
      return { status: 'FAILED', error: reason };
    } catch (err) {
      return { status: 'FAILED', error: sanitizeGoogleError(err) };
    }
  }

  /**
   * Assigns a teacher as COHOST on a Google Meet space.
   * Returns MANUAL_REQUIRED when the connected account does not support the Meet API feature.
   */
  async assignCohost(spaceName: string, email: string): Promise<AssignCohostResult> {
    const trimmedSpace = spaceName.trim();
    if (!SPACE_NAME_RE.test(trimmedSpace)) {
      return { status: 'FAILED', error: 'Invalid Meet space name' };
    }

    try {
      const headers = await this.getAuthHeaders(true);
      const res = await fetch(`${MEET_API_BASE}/${trimmedSpace}/members`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          role: 'COHOST',
        }),
        signal: withTimeoutSignal(),
      });

      if (res.ok || res.status === 409) {
        return { status: 'ASSIGNED' };
      }

      const body = (await res.json().catch(() => ({}))) as MeetSpaceApiResponse;
      const reason = sanitizeGoogleError(
        body.error?.message ?? `Meet API assignCohost failed (HTTP ${res.status})`,
      );
      if (isUnsupportedMeetStatus(res.status, body.error?.status, body.error?.message)) {
        return { status: 'MANUAL_REQUIRED', error: reason };
      }
      return { status: 'FAILED', error: reason };
    } catch (err) {
      return { status: 'FAILED', error: sanitizeGoogleError(err) };
    }
  }

  /**
   * Enables automatic recording generation on a Google Meet space.
   * Returns MANUAL_REQUIRED if unsupported by the connected Google account tier.
   */
  async enableAutoRecording(spaceName: string): Promise<EnableAutoRecordingResult> {
    const trimmedSpace = spaceName.trim();
    if (!SPACE_NAME_RE.test(trimmedSpace)) {
      return { status: 'FAILED', error: 'Invalid Meet space name' };
    }

    try {
      const headers = await this.getAuthHeaders(true);
      const res = await fetch(
        `${MEET_API_BASE}/${trimmedSpace}?updateMask=config.accessType,config.artifactConfig.recordingConfig.autoRecordingGeneration`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            config: {
              accessType: 'OPEN',
              artifactConfig: {
                recordingConfig: {
                  autoRecordingGeneration: 'ON',
                },
              },
            },
          }),
          signal: withTimeoutSignal(),
        },
      );

      const body = (await res.json().catch(() => ({}))) as MeetSpaceApiResponse;
      if (res.ok) {
        const autoRec = body.config?.artifactConfig?.recordingConfig?.autoRecordingGeneration;
        if (autoRec === 'OFF') {
          return {
            status: 'MANUAL_REQUIRED',
            error: 'Connected Google account does not allow auto-recording',
          };
        }
        return { status: 'ENABLED' };
      }

      const reason = sanitizeGoogleError(
        body.error?.message ?? `Meet API enableAutoRecording failed (HTTP ${res.status})`,
      );
      if (isUnsupportedMeetStatus(res.status, body.error?.status, body.error?.message)) {
        return { status: 'MANUAL_REQUIRED', error: reason };
      }
      return { status: 'FAILED', error: reason };
    } catch (err) {
      return { status: 'FAILED', error: sanitizeGoogleError(err) };
    }
  }
}
