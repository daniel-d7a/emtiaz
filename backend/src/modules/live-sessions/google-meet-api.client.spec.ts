import { BadGatewayException } from '@nestjs/common';
import type { GoogleOAuthService } from './google-oauth.service';
import { GoogleMeetApiClient } from './google-meet-api.client';

function makeResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('GoogleMeetApiClient', () => {
  const fetchMock = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>();
  const oauthMock = {
    getValidAccessToken: jest.fn<Promise<string>, []>(),
  } as unknown as GoogleOAuthService;

  let client: GoogleMeetApiClient;

  beforeEach(() => {
    fetchMock.mockReset();
    (oauthMock.getValidAccessToken as jest.Mock).mockReset();
    (oauthMock.getValidAccessToken as jest.Mock).mockResolvedValue('ya29.test-access-token');
    global.fetch = fetchMock as typeof global.fetch;
    client = new GoogleMeetApiClient(oauthMock);
  });

  describe('createCalendarMeetEvent', () => {
    it('posts to Calendar API with conferenceDataVersion=1, sendUpdates=all, and teacher-only attendee', async () => {
      fetchMock.mockResolvedValueOnce(
        makeResponse(200, {
          id: 'evt-123',
          hangoutLink: 'https://meet.google.com/abc-defg-hij',
          conferenceData: {
            conferenceId: 'abc-defg-hij',
          },
        }),
      );

      const startsAt = new Date('2026-12-30T12:00:00.000Z');
      const endsAt = new Date('2026-12-30T13:00:00.000Z');
      const result = await client.createCalendarMeetEvent({
        summary: 'Physics Live Review',
        description: 'Group A',
        startsAt,
        endsAt,
        timeZone: 'Asia/Muscat',
        teacherEmail: 'teacher@example.com',
      });

      expect(result).toEqual({
        eventId: 'evt-123',
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
        meetCode: 'abc-defg-hij',
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(String(url)).toBe(
        'https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all',
      );
      expect(init?.method).toBe('POST');
      expect((init?.headers as Record<string, string>).Authorization).toBe(
        'Bearer ya29.test-access-token',
      );
      const body = JSON.parse(String(init?.body));
      expect(body.summary).toBe('Physics Live Review');
      expect(body.description).toBe('Group A');
      expect(body.attendees).toEqual([{ email: 'teacher@example.com' }]);
      expect(body.conferenceData.createRequest.conferenceSolutionKey.type).toBe('hangoutsMeet');
      expect(body.conferenceData.createRequest.requestId).toBeTruthy();
      expect(body.start).toEqual({ dateTime: startsAt.toISOString(), timeZone: 'Asia/Muscat' });
      expect(body.end).toEqual({ dateTime: endsAt.toISOString(), timeZone: 'Asia/Muscat' });
    });

    it('throws BadGatewayException with redacted token when Calendar API fails', async () => {
      fetchMock.mockResolvedValueOnce(
        makeResponse(500, {
          error: { message: 'Failure with token ya29.secret-abc-123' },
        }),
      );

      await expect(
        client.createCalendarMeetEvent({
          summary: 'Bad',
          startsAt: new Date('2026-12-30T12:00:00.000Z'),
          endsAt: new Date('2026-12-30T13:00:00.000Z'),
          timeZone: 'Asia/Muscat',
          teacherEmail: 'teacher@example.com',
        }),
      ).rejects.toThrow(BadGatewayException);

      try {
        fetchMock.mockResolvedValueOnce(
          makeResponse(500, { error: { message: 'ya29.secret-xyz' } }),
        );
        await client.createCalendarMeetEvent({
          summary: 'Bad',
          startsAt: new Date('2026-12-30T12:00:00.000Z'),
          endsAt: new Date('2026-12-30T13:00:00.000Z'),
          timeZone: 'Asia/Muscat',
          teacherEmail: 'teacher@example.com',
        });
      } catch (err) {
        expect((err as Error).message).not.toContain('ya29.secret-xyz');
        expect((err as Error).message).toContain('[redacted-token]');
      }
    });

    it('falls back to video entryPoint URI when hangoutLink is absent', async () => {
      fetchMock.mockResolvedValueOnce(
        makeResponse(200, {
          id: 'evt-456',
          conferenceData: {
            entryPoints: [
              { entryPointType: 'phone', uri: 'tel:+123456' },
              { entryPointType: 'video', uri: 'https://meet.google.com/xyz-uvwx-rst' },
            ],
          },
        }),
      );

      const res = await client.createCalendarMeetEvent({
        summary: 'Entrypoint Test',
        startsAt: new Date('2026-12-30T12:00:00.000Z'),
        endsAt: new Date('2026-12-30T13:00:00.000Z'),
        timeZone: 'Asia/Muscat',
        teacherEmail: 'teacher@example.com',
      });
      expect(res.meetingUrl).toBe('https://meet.google.com/xyz-uvwx-rst');
      expect(res.meetCode).toBe('xyz-uvwx-rst');
    });

    it('polls when conferenceData is pending and resolves when Meet link becomes ready', async () => {
      fetchMock
        .mockResolvedValueOnce(
          makeResponse(200, {
            id: 'evt-pending-ok',
            conferenceData: {
              createRequest: { status: { statusCode: 'pending' } },
            },
          }),
        )
        .mockResolvedValueOnce(
          makeResponse(200, {
            id: 'evt-pending-ok',
            hangoutLink: 'https://meet.google.com/pol-led1-234',
            conferenceData: {
              conferenceId: 'pol-led1-234',
              createRequest: { status: { statusCode: 'success' } },
            },
          }),
        );

      const res = await client.createCalendarMeetEvent({
        summary: 'Pending Success',
        startsAt: new Date('2026-12-30T12:00:00.000Z'),
        endsAt: new Date('2026-12-30T13:00:00.000Z'),
        timeZone: 'Asia/Muscat',
        teacherEmail: 'teacher@example.com',
      });

      expect(res).toEqual({
        eventId: 'evt-pending-ok',
        meetingUrl: 'https://meet.google.com/pol-led1-234',
        meetCode: 'pol-led1-234',
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(String(fetchMock.mock.calls[1][0])).toBe(
        'https://www.googleapis.com/calendar/v3/calendars/primary/events/evt-pending-ok',
      );
      expect(fetchMock.mock.calls[1][1]?.method).toBe('GET');
    });

    it('deletes orphaned calendar event best-effort when meetingUrl stays missing', async () => {
      fetchMock
        .mockResolvedValueOnce(
          makeResponse(200, {
            id: 'evt-orphan',
            conferenceData: {
              createRequest: { status: { statusCode: 'pending' } },
            },
          }),
        )
        .mockResolvedValueOnce(
          makeResponse(200, {
            id: 'evt-orphan',
            conferenceData: {
              createRequest: { status: { statusCode: 'pending' } },
            },
          }),
        )
        .mockResolvedValueOnce(
          makeResponse(200, {
            id: 'evt-orphan',
            conferenceData: {
              createRequest: { status: { statusCode: 'pending' } },
            },
          }),
        )
        .mockResolvedValueOnce(makeResponse(204, {}));

      await expect(
        client.createCalendarMeetEvent({
          summary: 'Orphan Test',
          startsAt: new Date('2026-12-30T12:00:00.000Z'),
          endsAt: new Date('2026-12-30T13:00:00.000Z'),
          timeZone: 'Asia/Muscat',
          teacherEmail: 'teacher@example.com',
        }),
      ).rejects.toThrow(BadGatewayException);

      expect(fetchMock).toHaveBeenCalledTimes(4);
      const [deleteUrl, deleteInit] = fetchMock.mock.calls[3];
      expect(String(deleteUrl)).toBe(
        'https://www.googleapis.com/calendar/v3/calendars/primary/events/evt-orphan?sendUpdates=all',
      );
      expect(deleteInit?.method).toBe('DELETE');
    });

    it('redacts Bearer tokens and client_secret / refresh_token in errors', async () => {
      fetchMock.mockResolvedValueOnce(
        makeResponse(500, {
          error: {
            message:
              'Auth failed Bearer abc.def+ghi/123= client_secret=topsecret refresh_token=1//ref',
          },
        }),
      );

      try {
        await client.createCalendarMeetEvent({
          summary: 'Secret Redact',
          startsAt: new Date('2026-12-30T12:00:00.000Z'),
          endsAt: new Date('2026-12-30T13:00:00.000Z'),
          timeZone: 'Asia/Muscat',
          teacherEmail: 'teacher@example.com',
        });
        fail('Expected BadGatewayException');
      } catch (err) {
        const msg = (err as Error).message;
        expect(msg).not.toContain('abc.def+ghi/123=');
        expect(msg).not.toContain('topsecret');
        expect(msg).not.toContain('1//ref');
        expect(msg).toContain('Bearer [redacted-token]');
      }
    });
  });

  describe('updateCalendarEvent & deleteCalendarEvent', () => {
    it('patches calendar event with sendUpdates=all', async () => {
      fetchMock.mockResolvedValueOnce(makeResponse(200, { id: 'evt-123' }));

      await client.updateCalendarEvent({
        eventId: 'evt-123',
        summary: 'Updated Title',
        startsAt: new Date('2026-12-30T14:00:00.000Z'),
        endsAt: new Date('2026-12-30T15:00:00.000Z'),
        timeZone: 'Africa/Cairo',
        teacherEmail: 'teacher@example.com',
      });

      const [url, init] = fetchMock.mock.calls[0];
      expect(String(url)).toBe(
        'https://www.googleapis.com/calendar/v3/calendars/primary/events/evt-123?sendUpdates=all',
      );
      expect(init?.method).toBe('PATCH');
      const body = JSON.parse(String(init?.body));
      expect(body.summary).toBe('Updated Title');
      expect(body.attendees).toEqual([{ email: 'teacher@example.com' }]);
      expect(body.start.timeZone).toBe('Africa/Cairo');
    });

    it('treats 404 and 410 on delete as already deleted', async () => {
      fetchMock.mockResolvedValueOnce(makeResponse(404, {}));
      await expect(client.deleteCalendarEvent('evt-missing')).resolves.toEqual({
        deleted: false,
        alreadyDeleted: true,
      });

      fetchMock.mockResolvedValueOnce(makeResponse(410, {}));
      await expect(client.deleteCalendarEvent('evt-gone')).resolves.toEqual({
        deleted: false,
        alreadyDeleted: true,
      });

      fetchMock.mockResolvedValueOnce(makeResponse(204, {}));
      await expect(client.deleteCalendarEvent('evt-ok')).resolves.toEqual({
        deleted: true,
        alreadyDeleted: false,
      });
    });
  });

  describe('Meet REST API space configuration', () => {
    it('returns OK / ASSIGNED / ENABLED for Workspace happy path', async () => {
      fetchMock
        .mockResolvedValueOnce(makeResponse(200, { name: 'spaces/ABC123' }))
        .mockResolvedValueOnce(makeResponse(200, { name: 'spaces/ABC123/members/1' }))
        .mockResolvedValueOnce(
          makeResponse(200, {
            name: 'spaces/ABC123',
            config: {
              artifactConfig: {
                recordingConfig: { autoRecordingGeneration: 'ON' },
              },
            },
          }),
        );

      await expect(client.getSpaceByMeetingCode('abc-defg-hij')).resolves.toEqual({
        status: 'OK',
        spaceName: 'spaces/ABC123',
      });
      await expect(client.assignCohost('spaces/ABC123', 'Teacher@Example.com')).resolves.toEqual({
        status: 'ASSIGNED',
      });
      await expect(client.enableAutoRecording('spaces/ABC123')).resolves.toEqual({
        status: 'ENABLED',
      });

      const [, memberInit] = fetchMock.mock.calls[1];
      expect(JSON.parse(String(memberInit?.body))).toEqual({
        email: 'teacher@example.com',
        role: 'COHOST',
      });

      const [recUrl, recInit] = fetchMock.mock.calls[2];
      expect(String(recUrl)).toBe(
        'https://meet.googleapis.com/v2/spaces/ABC123?updateMask=config.accessType,config.artifactConfig.recordingConfig.autoRecordingGeneration',
      );
      expect(JSON.parse(String(recInit?.body))).toEqual({
        config: {
          accessType: 'OPEN',
          artifactConfig: {
            recordingConfig: { autoRecordingGeneration: 'ON' },
          },
        },
      });
    });

    it('returns MANUAL_REQUIRED on 403/404 or silent OFF auto-recording', async () => {
      fetchMock
        .mockResolvedValueOnce(makeResponse(403, { error: { message: 'Forbidden for consumer account' } }))
        .mockResolvedValueOnce(makeResponse(404, { error: { message: 'Not found' } }))
        .mockResolvedValueOnce(
          makeResponse(200, {
            config: { artifactConfig: { recordingConfig: { autoRecordingGeneration: 'OFF' } } },
          }),
        );

      const spaceRes = await client.getSpaceByMeetingCode('abc-defg-hij');
      expect(spaceRes.status).toBe('MANUAL_REQUIRED');

      const cohostRes = await client.assignCohost('spaces/ABC123', 'teacher@example.com');
      expect(cohostRes.status).toBe('MANUAL_REQUIRED');

      const recRes = await client.enableAutoRecording('spaces/ABC123');
      expect(recRes.status).toBe('MANUAL_REQUIRED');
    });

    it('returns FAILED on unexpected 500 error', async () => {
      fetchMock.mockResolvedValueOnce(
        makeResponse(500, { error: { message: 'Internal backend failure' } }),
      );
      const res = await client.assignCohost('spaces/ABC123', 'teacher@example.com');
      expect(res.status).toBe('FAILED');
    });

    it('treats 409 on assignCohost as ASSIGNED', async () => {
      fetchMock.mockResolvedValueOnce(makeResponse(409, { error: { message: 'Already member' } }));
      await expect(client.assignCohost('spaces/ABC123', 'teacher@example.com')).resolves.toEqual({
        status: 'ASSIGNED',
      });
    });
  });
});
