import { ServiceUnavailableException } from '@nestjs/common';
import type { JobsOptions } from 'bullmq';
import type { JobsService, JobContext } from '../jobs/jobs.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type {
  DispatchNotificationPayload,
  NotificationDispatcherService,
} from '../notifications/notification-dispatcher.service';
import type { GoogleOAuthService } from './google-oauth.service';
import { GoogleDriveVideoProvider } from './video-provider';
import {
  GoogleRecordingDiscoveryService,
  formatRecordingAttachmentTitle,
} from './google-recording-discovery.service';
import {
  JOB_SYNC_RECORDING,
  RECORDING_SYNC_RETRY_OFFSETS_MS,
  RecordingSyncService,
  getRecordingSyncJobId,
} from './recording-sync.service';

type MockSessionRow = {
  id: string;
  groupId: string;
  teacherId: string;
  lessonId: string | null;
  title: string;
  source: 'manual' | 'google_calendar';
  googleEventId: string | null;
  googleSpaceName: string | null;
  googleMeetCode: string | null;
  recordingSyncStatus: 'NOT_APPLICABLE' | 'PENDING' | 'SYNCED' | 'NOT_FOUND' | 'FAILED';
  recordingSyncAttempts: number;
  recordingSyncNextAt: Date | null;
  recordingLastError: string | null;
  recordingSyncedAt: Date | null;
  startsAt: Date;
  endsAt: Date;
  updatedAt: Date;
};

type MockAttachmentRow = {
  id: string;
  lessonId: string;
  groupId: string | null;
  title: string;
  r2ObjectKey: string | null;
  url: string | null;
  fileType: string;
  provider: string;
  externalId: string | null;
  liveSessionId: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
};

let mockSession: MockSessionRow | null = null;
let mockGroupDeleted = false;
let mockCourseDeleted = false;
let mockGroupUnlockAllByDefault = true;
let mockLessonAccessRow: { isHidden: boolean; isUnlocked: boolean } | null = {
  isHidden: false,
  isUnlocked: true,
};
let mockStudents: Array<{ id: string }> = [];
let mockAttachments: MockAttachmentRow[] = [];
let mockAttachmentSeq = 1;

jest.mock('../../db/schema', () => ({
  liveSessions: {
    __table: 'live_sessions',
    id: 'id',
    endsAt: 'endsAt',
    recordingSyncStatus: 'recordingSyncStatus',
    recordingSyncNextAt: 'recordingSyncNextAt',
    recordingSyncAttempts: 'recordingSyncAttempts',
  },
  groups: {
    __table: 'groups',
    id: 'id',
    deletedAt: 'deletedAt',
    unlockAllByDefault: 'unlockAllByDefault',
  },
  courses: { __table: 'courses', id: 'id', deletedAt: 'deletedAt' },
  lessonAttachments: {
    __table: 'lesson_attachments',
    id: 'id',
    liveSessionId: 'liveSessionId',
    externalId: 'externalId',
  },
  groupLessonAccess: {
    __table: 'group_lesson_access',
    isHidden: 'isHidden',
    isUnlocked: 'isUnlocked',
    groupId: 'groupId',
    lessonId: 'lessonId',
  },
  groupStudents: {
    __table: 'group_students',
    studentId: 'studentId',
    groupId: 'groupId',
  },
  users: {
    __table: 'users',
    id: 'id',
    deletedAt: 'deletedAt',
    isActive: 'isActive',
  },
}));

jest.mock('../../db', () => ({
  db: {
    select: (selection?: Record<string, unknown>) => ({
      from: (table: { __table: string }) => {
        if (table.__table === 'live_sessions') {
          return {
            innerJoin: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => {
                    if (!mockSession || mockGroupDeleted || mockCourseDeleted) return [];
                    return [
                      {
                        session: mockSession,
                        group: {
                          id: mockSession.groupId,
                          name: 'Grade 10 Group A',
                          unlockAllByDefault: mockGroupUnlockAllByDefault,
                        },
                        course: { id: 'course-1', title: 'Physics 10' },
                      },
                    ];
                  },
                }),
              }),
            }),
            where: () => ({
              limit: async () => {
                if (!mockSession) return [];
                if (selection && 'recordingSyncAttempts' in selection) {
                  const due =
                    mockSession.recordingSyncStatus === 'PENDING' &&
                    mockSession.recordingSyncNextAt !== null &&
                    mockSession.recordingSyncNextAt.getTime() <= Date.now();
                  return due
                    ? [
                        {
                          id: mockSession.id,
                          endsAt: mockSession.endsAt,
                          recordingSyncAttempts: mockSession.recordingSyncAttempts,
                        },
                      ]
                    : [];
                }
                return [{ endsAt: mockSession.endsAt }];
              },
            }),
          };
        }
        if (table.__table === 'lesson_attachments') {
          return {
            where: (whereExpr: unknown) => {
              const serialized = (() => {
                try {
                  return JSON.stringify(whereExpr) ?? '';
                } catch {
                  return '';
                }
              })();
              if (selection && 'liveSessionId' in selection) {
                return {
                  limit: async () => {
                    const match = mockAttachments.find(
                      (a) =>
                        a.liveSessionId !== null &&
                        a.liveSessionId !== mockSession?.id &&
                        a.externalId !== null &&
                        serialized.includes(a.externalId),
                    );
                    return match ? [{ id: match.id, liveSessionId: match.liveSessionId }] : [];
                  },
                };
              }
              return Promise.resolve(
                mockAttachments
                  .filter((a) => a.liveSessionId === mockSession?.id)
                  .map((a) => ({ id: a.id })),
              );
            },
          };
        }
        if (table.__table === 'group_lesson_access') {
          return {
            where: () => ({
              limit: async () => (mockLessonAccessRow ? [mockLessonAccessRow] : []),
            }),
          };
        }
        if (table.__table === 'group_students') {
          return {
            innerJoin: () => ({
              where: async () => mockStudents,
            }),
          };
        }
        throw new Error(`Unexpected select table: ${table.__table}`);
      },
    }),
    insert: (table: { __table: string }) => {
      if (table.__table !== 'lesson_attachments') {
        throw new Error(`Unexpected insert table: ${table.__table}`);
      }
      return {
        values: (vals: Omit<MockAttachmentRow, 'id'>) => ({
          onConflictDoNothing: () => ({
            returning: async () => {
              const dup = mockAttachments.find(
                (a) =>
                  a.liveSessionId !== null &&
                  a.externalId !== null &&
                  a.liveSessionId === vals.liveSessionId &&
                  a.externalId === vals.externalId,
              );
              if (dup) return [];
              const row: MockAttachmentRow = {
                id: `att-${mockAttachmentSeq++}`,
                ...vals,
              };
              mockAttachments.push(row);
              return [{ id: row.id }];
            },
          }),
        }),
      };
    },
    update: (table: { __table: string }) => {
      if (table.__table !== 'live_sessions') {
        throw new Error(`Unexpected update table: ${table.__table}`);
      }
      return {
        set: (patch: Partial<MockSessionRow>) => ({
          where: async () => {
            if (mockSession) {
              mockSession = { ...mockSession, ...patch };
            }
          },
        }),
      };
    },
  },
}));

function makeMockResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('Ticket 06: GoogleDriveVideoProvider, Discovery & RecordingSyncService', () => {
  const fetchMock = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>();
  const mockOAuth = {
    getValidAccessToken: jest.fn(async () => 'ya29.test-access-token'),
  } as unknown as GoogleOAuthService;

  let queuedJobs: Map<string, { name: string; data: unknown; opts?: JobsOptions }>;
  let registeredHandlers: Map<string, (data: any, ctx?: JobContext) => Promise<any>>;
  let mockJobs: JobsService & {
    enqueue: jest.Mock;
    removeJob: jest.Mock;
    registerHandler: jest.Mock;
  };
  let mockNotifications: NotificationsService & { sendInApp: jest.Mock };
  let mockDispatcher: NotificationDispatcherService & { dispatch: jest.Mock };

  let videoProvider: GoogleDriveVideoProvider;
  let discovery: GoogleRecordingDiscoveryService;
  let syncService: RecordingSyncService;

  const baseStart = new Date('2026-12-29T12:00:00.000Z');
  const baseEnd = new Date('2026-12-29T13:00:00.000Z');

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as typeof global.fetch;
    (mockOAuth.getValidAccessToken as jest.Mock).mockReset();
    (mockOAuth.getValidAccessToken as jest.Mock).mockResolvedValue('ya29.test-access-token');

    mockSession = {
      id: 'session-1',
      groupId: 'group-1',
      teacherId: 'teacher-1',
      lessonId: 'lesson-1',
      title: 'Newton Laws Lecture',
      source: 'google_calendar',
      googleEventId: 'evt-123',
      googleSpaceName: 'spaces/abc123',
      googleMeetCode: 'abc-defg-hij',
      recordingSyncStatus: 'PENDING',
      recordingSyncAttempts: 0,
      recordingSyncNextAt: new Date(baseEnd.getTime() + 30 * 60 * 1000),
      recordingLastError: null,
      recordingSyncedAt: null,
      startsAt: baseStart,
      endsAt: baseEnd,
      updatedAt: baseStart,
    };
    mockGroupDeleted = false;
    mockCourseDeleted = false;
    mockGroupUnlockAllByDefault = true;
    mockLessonAccessRow = { isHidden: false, isUnlocked: true };
    mockStudents = [{ id: 'student-1' }, { id: 'student-2' }];
    mockAttachments = [];
    mockAttachmentSeq = 1;

    queuedJobs = new Map();
    registeredHandlers = new Map();

    mockJobs = {
      isQueueEnabled: true,
      registerHandler: jest.fn((name: string, fn: (data: any, ctx?: JobContext) => Promise<any>) => {
        registeredHandlers.set(name, fn);
      }),
      enqueue: jest.fn(async (name: string, data: unknown, opts?: JobsOptions) => {
        const jobId = opts?.jobId ?? `auto-${queuedJobs.size + 1}`;
        queuedJobs.set(jobId, { name, data, opts });
        return { queued: true, jobId };
      }),
      removeJob: jest.fn(async (jobId: string) => {
        return queuedJobs.delete(jobId);
      }),
    } as unknown as typeof mockJobs;

    mockNotifications = {
      sendInApp: jest.fn(async () => {}),
    } as unknown as typeof mockNotifications;

    mockDispatcher = {
      dispatch: jest.fn(async (_payload: DispatchNotificationPayload) => {}),
    } as unknown as typeof mockDispatcher;

    videoProvider = new GoogleDriveVideoProvider(mockOAuth);
    discovery = new GoogleRecordingDiscoveryService(mockOAuth);
    syncService = new RecordingSyncService(
      mockJobs,
      discovery,
      videoProvider,
      mockNotifications,
      mockDispatcher,
    );
    syncService.onModuleInit();
  });

  it('registers the live-session.sync-recording handler on module init', () => {
    expect(mockJobs.registerHandler).toHaveBeenCalledWith(
      JOB_SYNC_RECORDING,
      expect.any(Function),
    );
    expect(registeredHandlers.has(JOB_SYNC_RECORDING)).toBe(true);
  });

  it('GoogleDriveVideoProvider sets copyRequiresWriterPermission=true, grants unlisted reader access idempotently, and builds canonical /preview URL', async () => {
    expect(videoProvider.provider).toBe('GOOGLE_DRIVE');
    expect(videoProvider.buildEmbedUrl('1AbC_dEf-1234567890')).toBe(
      'https://drive.google.com/file/d/1AbC_dEf-1234567890/preview',
    );
    expect(() => videoProvider.buildEmbedUrl('bad/id')).toThrow('Invalid Google Drive file ID');

    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          id: '1AbC_dEf-1234567890',
          mimeType: 'video/mp4',
          size: '104857600',
          copyRequiresWriterPermission: true,
        }),
      )
      // Simulate permission already existing (409) -> must succeed idempotently
      .mockResolvedValueOnce(
        makeMockResponse(409, {
          error: { code: 409, message: 'Permission already exists' },
        }),
      );

    const prepared = await videoProvider.preparePlaybackAccess('1AbC_dEf-1234567890');
    expect(prepared).toEqual({
      url: 'https://drive.google.com/file/d/1AbC_dEf-1234567890/preview',
      mimeType: 'video/mp4',
      fileSizeBytes: 104857600,
    });

    const [patchUrl, patchInit] = fetchMock.mock.calls[0];
    expect(String(patchUrl)).toContain('/drive/v3/files/1AbC_dEf-1234567890');
    expect(patchInit?.method).toBe('PATCH');
    expect(JSON.parse(String(patchInit?.body))).toEqual({
      copyRequiresWriterPermission: true,
    });

    const [permUrl, permInit] = fetchMock.mock.calls[1];
    expect(String(permUrl)).toContain('/drive/v3/files/1AbC_dEf-1234567890/permissions');
    expect(permInit?.method).toBe('POST');
    expect(JSON.parse(String(permInit?.body))).toEqual({
      type: 'anyone',
      role: 'reader',
      allowFileDiscovery: false,
    });
  });

  it('Strategy 1 (Meet API) attaches multi-part recordings chronologically, sets Drive permissions, and notifies students + teacher', async () => {
    const filePart1 = '1DriveFilePartOne_11111';
    const filePart2 = '1DriveFilePartTwo_22222';

    fetchMock
      // conferenceRecords
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          conferenceRecords: [
            // Out of window -> ignored
            {
              name: 'conferenceRecords/old-rec',
              startTime: '2026-12-20T12:00:00.000Z',
              endTime: '2026-12-20T13:00:00.000Z',
            },
            // Overlapping -> matched
            {
              name: 'conferenceRecords/match-rec',
              startTime: '2026-12-29T12:02:00.000Z',
              endTime: '2026-12-29T13:05:00.000Z',
            },
          ],
        }),
      )
      // recordings (deliberately out of chronological order + 1 non-generated)
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          recordings: [
            {
              name: 'conferenceRecords/match-rec/recordings/r2',
              state: 'FILE_GENERATED',
              startTime: '2026-12-29T12:35:00.000Z',
              driveDestination: { file: filePart2 },
            },
            {
              name: 'conferenceRecords/match-rec/recordings/r0',
              state: 'STARTED',
              startTime: '2026-12-29T12:02:00.000Z',
              driveDestination: { file: '1IgnoredStarted_99999' },
            },
            {
              name: 'conferenceRecords/match-rec/recordings/r1',
              state: 'FILE_GENERATED',
              startTime: '2026-12-29T12:03:00.000Z',
              driveDestination: { file: filePart1 },
            },
          ],
        }),
      )
      // preparePlaybackAccess part 1 (PATCH + POST permission)
      .mockResolvedValueOnce(
        makeMockResponse(200, { mimeType: 'video/mp4', size: '5000000' }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { id: 'anyoneWithLink' }))
      // preparePlaybackAccess part 2 (PATCH + POST permission)
      .mockResolvedValueOnce(
        makeMockResponse(200, { mimeType: 'video/mp4', size: '7000000' }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { id: 'anyoneWithLink' }));

    await syncService.processSyncJob({ sessionId: 'session-1', attemptIndex: 0 });

    expect(mockAttachments).toHaveLength(2);
    expect(mockAttachments[0]).toMatchObject({
      lessonId: 'lesson-1',
      groupId: 'group-1',
      liveSessionId: 'session-1',
      provider: 'GOOGLE_DRIVE',
      externalId: filePart1,
      fileType: 'VIDEO',
      r2ObjectKey: null,
      title: formatRecordingAttachmentTitle('Newton Laws Lecture', 0, 2),
      url: `https://drive.google.com/file/d/${filePart1}/preview`,
      fileSizeBytes: 5000000,
    });
    expect(mockAttachments[1]).toMatchObject({
      externalId: filePart2,
      title: 'Newton Laws Lecture — Recording (Part 2)',
      url: `https://drive.google.com/file/d/${filePart2}/preview`,
      fileSizeBytes: 7000000,
    });

    expect(mockSession?.recordingSyncStatus).toBe('SYNCED');
    expect(mockSession?.recordingSyncedAt).toBeInstanceOf(Date);
    expect(mockSession?.recordingSyncNextAt).toBeNull();
    expect(mockSession?.recordingSyncAttempts).toBe(1);

    expect(mockDispatcher.dispatch).toHaveBeenCalledTimes(1);
    expect(mockDispatcher.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        teacherId: 'teacher-1',
        groupId: 'group-1',
        eventType: 'LIVE_RECORDING_READY',
        recipientUserIds: ['student-1', 'student-2'],
      }),
    );
    expect(mockNotifications.sendInApp).toHaveBeenCalledTimes(1);
    expect(mockNotifications.sendInApp).toHaveBeenCalledWith(
      'teacher-1',
      expect.stringContaining('Newton Laws Lecture'),
      'TEACHER',
    );
  });

  it('Strategy 2a (Personal Pro fallback) uses Calendar event video attachments when Meet API returns 403', async () => {
    const calFileId = '1CalendarVideo_123456';

    fetchMock
      // Meet API unsupported on personal account
      .mockResolvedValueOnce(makeMockResponse(403, { error: { message: 'Forbidden' } }))
      // Calendar event attachments
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          attachments: [
            {
              fileId: '1NonVideoPdf_11111111',
              title: 'Slides.pdf',
              mimeType: 'application/pdf',
            },
            {
              fileId: calFileId,
              title: 'Newton Laws Lecture (2026-12-29)',
              mimeType: 'video/mp4',
            },
          ],
        }),
      )
      // preparePlaybackAccess
      .mockResolvedValueOnce(makeMockResponse(200, { mimeType: 'video/mp4', size: '12345' }))
      .mockResolvedValueOnce(makeMockResponse(200, { id: 'anyoneWithLink' }));

    await syncService.processSyncJob({ sessionId: 'session-1', attemptIndex: 0 });

    expect(mockAttachments).toHaveLength(1);
    expect(mockAttachments[0]).toMatchObject({
      externalId: calFileId,
      title: 'Newton Laws Lecture — Recording',
      url: `https://drive.google.com/file/d/${calFileId}/preview`,
    });
    expect(mockSession?.recordingSyncStatus).toBe('SYNCED');
  });

  it('Strategy 2b (Drive Meet Recordings fallback) finds matching video by meet code or normalized title', async () => {
    const driveFileId = '1DriveFolderRec_12345';

    fetchMock
      // Meet API 403
      .mockResolvedValueOnce(makeMockResponse(403, {}))
      // Calendar event has no video attachments
      .mockResolvedValueOnce(makeMockResponse(200, { attachments: [] }))
      // Drive Meet Recordings folder lookup
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          files: [{ id: '1MeetRecFolder_99999', name: 'Meet Recordings' }],
        }),
      )
      // Drive video search
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          files: [
            {
              id: '1UnrelatedVideo_00000',
              name: 'Chemistry Lab (xyz-1234-abc).mp4',
              mimeType: 'video/mp4',
              createdTime: '2026-12-29T12:15:00.000Z',
            },
            {
              id: driveFileId,
              name: 'abc-defg-hij (2026-12-29 16:00 GMT+4).mp4',
              mimeType: 'video/mp4',
              createdTime: '2026-12-29T13:10:00.000Z',
            },
          ],
        }),
      )
      // preparePlaybackAccess
      .mockResolvedValueOnce(makeMockResponse(200, { mimeType: 'video/mp4', size: '99999' }))
      .mockResolvedValueOnce(makeMockResponse(200, { id: 'anyoneWithLink' }));

    await syncService.processSyncJob({ sessionId: 'session-1', attemptIndex: 0 });

    expect(mockAttachments).toHaveLength(1);
    expect(mockAttachments[0]).toMatchObject({
      externalId: driveFileId,
      title: 'Newton Laws Lecture — Recording',
    });
    expect(mockSession?.recordingSyncStatus).toBe('SYNCED');
  });

  it('is idempotent: re-running sync on already-attached file IDs creates zero duplicate attachments or notifications', async () => {
    const fileId = '1AlreadyAttached_1234';
    mockAttachments.push({
      id: 'att-existing',
      lessonId: 'lesson-1',
      groupId: 'group-1',
      title: 'Newton Laws Lecture — Recording',
      r2ObjectKey: null,
      url: `https://drive.google.com/file/d/${fileId}/preview`,
      fileType: 'VIDEO',
      provider: 'GOOGLE_DRIVE',
      externalId: fileId,
      liveSessionId: 'session-1',
      mimeType: 'video/mp4',
      fileSizeBytes: 5000,
    });
    mockSession!.recordingSyncStatus = 'SYNCED';
    mockSession!.recordingSyncedAt = new Date('2026-12-29T13:45:00.000Z');

    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          conferenceRecords: [
            {
              name: 'conferenceRecords/rec-1',
              startTime: '2026-12-29T12:00:00.000Z',
              endTime: '2026-12-29T13:00:00.000Z',
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          recordings: [
            {
              state: 'FILE_GENERATED',
              startTime: '2026-12-29T12:00:00.000Z',
              driveDestination: { file: fileId },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { mimeType: 'video/mp4', size: '5000' }))
      .mockResolvedValueOnce(makeMockResponse(409, { error: { message: 'Already exists' } }));

    await syncService.processSyncJob({ sessionId: 'session-1', attemptIndex: 1 });

    expect(mockAttachments).toHaveLength(1);
    expect(mockDispatcher.dispatch).not.toHaveBeenCalled();
    expect(mockNotifications.sendInApp).not.toHaveBeenCalled();
  });

  it('respects hidden lesson flag: attaches recording and notifies teacher, skips student dispatch', async () => {
    mockLessonAccessRow = { isHidden: true, isUnlocked: true };
    const fileId = '1HiddenLessonRec_1234';

    fetchMock
      .mockResolvedValueOnce(makeMockResponse(403, {}))
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          attachments: [{ fileId, mimeType: 'video/mp4' }],
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { mimeType: 'video/mp4' }))
      .mockResolvedValueOnce(makeMockResponse(200, { id: 'anyone' }));

    await syncService.processSyncJob({ sessionId: 'session-1', attemptIndex: 0 });

    expect(mockAttachments).toHaveLength(1);
    expect(mockDispatcher.dispatch).not.toHaveBeenCalled();
    expect(mockNotifications.sendInApp).toHaveBeenCalledTimes(1);
    expect(mockNotifications.sendInApp).toHaveBeenCalledWith(
      'teacher-1',
      expect.stringContaining('مخفي'),
      'TEACHER',
    );
  });

  it('advances across all 6 retry offsets (+30m -> +1h -> +2h -> +4h -> +6h -> +12h), marks NOT_FOUND, and alerts teacher once', async () => {
    const pastEnd = new Date(Date.now() - 13 * 60 * 60 * 1000);
    mockSession!.startsAt = new Date(pastEnd.getTime() - 60 * 60 * 1000);
    mockSession!.endsAt = pastEnd;
    mockSession!.recordingSyncNextAt = new Date(pastEnd.getTime() + RECORDING_SYNC_RETRY_OFFSETS_MS[0]);

    const emptyDiscoveryResponses = () => {
      fetchMock
        .mockResolvedValueOnce(makeMockResponse(403, {})) // Meet API
        .mockResolvedValueOnce(makeMockResponse(200, { attachments: [] })) // Calendar
        .mockResolvedValueOnce(makeMockResponse(200, { files: [] })); // Drive Meet Recordings folder
    };

    const recordedNextAttempts: Array<{ attemptIndex: number; nextRunAt: Date | null }> = [];
    const reschedule = jest.fn(async (nextData: { sessionId: string; attemptIndex: number }) => {
      recordedNextAttempts.push({
        attemptIndex: nextData.attemptIndex,
        nextRunAt: mockSession?.recordingSyncNextAt ?? null,
      });
      throw new Error('MOVED_TO_DELAYED_SENTINEL');
    });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      emptyDiscoveryResponses();
      await expect(
        syncService.processSyncJob(
          { sessionId: 'session-1', attemptIndex: attempt },
          { jobId: getRecordingSyncJobId('session-1'), reschedule: reschedule as any },
        ),
      ).rejects.toThrow('MOVED_TO_DELAYED_SENTINEL');

      expect(mockSession?.recordingSyncStatus).toBe('PENDING');
      expect(mockSession?.recordingSyncAttempts).toBe(attempt + 1);
      expect(mockSession?.recordingSyncNextAt?.getTime()).toBe(
        pastEnd.getTime() + RECORDING_SYNC_RETRY_OFFSETS_MS[attempt + 1],
      );
      expect(mockNotifications.sendInApp).not.toHaveBeenCalled();
    }

    expect(recordedNextAttempts.map((r) => r.attemptIndex)).toEqual([1, 2, 3, 4, 5]);

    // Attempt 6 (index 5): exhausted -> NOT_FOUND + teacher notified once
    emptyDiscoveryResponses();
    await syncService.processSyncJob({ sessionId: 'session-1', attemptIndex: 5 });
    expect(mockSession?.recordingSyncStatus).toBe('NOT_FOUND');
    expect(mockSession?.recordingSyncAttempts).toBe(6);
    expect(mockSession?.recordingSyncNextAt).toBeNull();
    expect(mockNotifications.sendInApp).toHaveBeenCalledTimes(1);
    expect(mockNotifications.sendInApp).toHaveBeenCalledWith(
      'teacher-1',
      expect.stringContaining('Google Drive'),
      'TEACHER',
    );

    // Duplicate run after NOT_FOUND does not alert teacher a second time
    emptyDiscoveryResponses();
    await syncService.processSyncJob({ sessionId: 'session-1', attemptIndex: 5 });
    expect(mockNotifications.sendInApp).toHaveBeenCalledTimes(1);
  });

  it('redacts tokens on transient error and fails immediately on NEEDS_RECONNECT', async () => {
    fetchMock.mockRejectedValueOnce(new Error('Network error with token ya29.secret-abc123'));

    await syncService.processSyncJob({ sessionId: 'session-1', attemptIndex: 0 });
    expect(mockSession?.recordingSyncStatus).toBe('PENDING');
    expect(mockSession?.recordingLastError).toContain('[redacted-token]');
    expect(mockSession?.recordingLastError).not.toContain('ya29.secret-abc123');
    expect(mockJobs.enqueue).toHaveBeenCalledWith(
      JOB_SYNC_RECORDING,
      expect.objectContaining({ sessionId: 'session-1', attemptIndex: 1 }),
      expect.objectContaining({
        jobId: getRecordingSyncJobId('session-1', `${baseEnd.getTime()}-1`),
        attempts: 1,
        removeOnComplete: true,
      }),
    );

    (mockOAuth.getValidAccessToken as jest.Mock).mockRejectedValueOnce(
      new ServiceUnavailableException('Platform Google account needs reconnection'),
    );
    await syncService.processSyncJob({ sessionId: 'session-1', attemptIndex: 1 });
    expect(mockSession?.recordingSyncStatus).toBe('FAILED');
    expect(mockSession?.recordingSyncNextAt).toBeNull();
    expect(mockNotifications.sendInApp).toHaveBeenCalledWith(
      'teacher-1',
      expect.stringContaining('إعادة ربط'),
      'TEACHER',
    );
  });

  it('uses BullMQ-safe jobIds without colons, avoids reschedule collision, and cancels cleanly', async () => {
    const baseJobId = getRecordingSyncJobId('abc');
    expect(baseJobId).toBe('recording-sync-abc');
    expect(baseJobId).not.toContain(':');
    expect(getRecordingSyncJobId('abc', '123:456')).toBe('recording-sync-abc-123-456');

    const first = await syncService.scheduleSync('session-1', baseEnd, 0);
    expect(first.scheduled).toBe(true);
    expect(first.jobId).toBe(getRecordingSyncJobId('session-1', baseEnd.getTime()));
    expect(first.jobId).not.toContain(':');
    expect(queuedJobs.has(first.jobId)).toBe(true);

    const shiftedEnd = new Date(baseEnd.getTime() + 2 * 60 * 60 * 1000);
    mockSession!.endsAt = shiftedEnd;
    const second = await syncService.scheduleSync('session-1', shiftedEnd, 0);
    expect(second.jobId).not.toBe(first.jobId);
    expect(second.nextRunAt?.getTime()).toBe(shiftedEnd.getTime() + 30 * 60 * 1000);
    expect(mockJobs.removeJob).toHaveBeenCalledWith(first.jobId);
    expect(mockSession?.recordingSyncNextAt?.getTime()).toBe(shiftedEnd.getTime() + 30 * 60 * 1000);
    expect(queuedJobs.size).toBe(1);

    const cancelled = await syncService.cancelSync('session-1');
    expect(cancelled).toBe(true);
    expect(queuedJobs.size).toBe(0);
  });

  it('skips stale sync jobs when session endsAt or recordingSyncNextAt moved into the future', async () => {
    const shiftedEnd = new Date(Date.now() + 3 * 60 * 60 * 1000);
    mockSession!.endsAt = shiftedEnd;
    mockSession!.recordingSyncStatus = 'PENDING';
    mockSession!.recordingSyncNextAt = new Date(shiftedEnd.getTime() + 30 * 60 * 1000);

    await syncService.processSyncJob({
      sessionId: 'session-1',
      attemptIndex: 0,
      expectedEndsAtMs: baseEnd.getTime(),
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockSession?.recordingSyncStatus).toBe('PENDING');

    await syncService.processSyncJob({ sessionId: 'session-1', attemptIndex: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockSession?.recordingSyncStatus).toBe('PENDING');
  });

  it('prevents cross-session Drive recording leaks when fileId is already attached to another session', async () => {
    const leakedFileId = '1OtherCohortVideo_9999';
    const ownFileId = '1OwnCohortVideo_11111';
    mockAttachments.push({
      id: 'att-other',
      lessonId: 'lesson-other',
      groupId: 'group-other',
      title: 'Other Cohort',
      r2ObjectKey: null,
      url: `https://drive.google.com/file/d/${leakedFileId}/preview`,
      fileType: 'VIDEO',
      provider: 'GOOGLE_DRIVE',
      externalId: leakedFileId,
      liveSessionId: 'session-other',
      mimeType: 'video/mp4',
      fileSizeBytes: 5000,
    });

    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          conferenceRecords: [
            {
              name: 'conferenceRecords/rec-1',
              startTime: '2026-12-29T12:00:00.000Z',
              endTime: '2026-12-29T13:00:00.000Z',
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          recordings: [
            {
              state: 'FILE_GENERATED',
              startTime: '2026-12-29T12:05:00.000Z',
              driveDestination: { file: leakedFileId },
            },
            {
              state: 'FILE_GENERATED',
              startTime: '2026-12-29T12:15:00.000Z',
              driveDestination: { file: ownFileId },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { mimeType: 'video/mp4', size: '8000' }))
      .mockResolvedValueOnce(makeMockResponse(200, { id: 'anyone' }));

    await syncService.processSyncJob({ sessionId: 'session-1', attemptIndex: 0 });

    const session1Attachments = mockAttachments.filter((a) => a.liveSessionId === 'session-1');
    expect(session1Attachments).toHaveLength(1);
    expect(session1Attachments[0].externalId).toBe(ownFileId);
    expect(mockSession?.recordingSyncStatus).toBe('SYNCED');
  });

  it('respects locked lesson state (override or group unlockAllByDefault=false): skips student dispatch and informs teacher', async () => {
    mockGroupUnlockAllByDefault = false;
    mockLessonAccessRow = null; // falls back to group.unlockAllByDefault === false
    const fileId = '1LockedLessonRec_1234';

    fetchMock
      .mockResolvedValueOnce(makeMockResponse(403, {}))
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          attachments: [{ fileId, mimeType: 'video/mp4' }],
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { mimeType: 'video/mp4' }))
      .mockResolvedValueOnce(makeMockResponse(200, { id: 'anyone' }));

    await syncService.processSyncJob({ sessionId: 'session-1', attemptIndex: 0 });

    expect(mockAttachments).toHaveLength(1);
    expect(mockDispatcher.dispatch).not.toHaveBeenCalled();
    expect(mockNotifications.sendInApp).toHaveBeenCalledTimes(1);
    expect(mockNotifications.sendInApp).toHaveBeenCalledWith(
      'teacher-1',
      expect.stringContaining('مقفول'),
      'TEACHER',
    );
  });

  it('reports TOTAL attached parts (not just newly inserted) on partial retry', async () => {
    const part1 = '1ExistingPartOne_1111';
    const part2 = '1NewPartTwo_22222222';
    mockAttachments.push({
      id: 'att-p1',
      lessonId: 'lesson-1',
      groupId: 'group-1',
      title: 'Newton Laws Lecture — Recording (Part 1)',
      r2ObjectKey: null,
      url: `https://drive.google.com/file/d/${part1}/preview`,
      fileType: 'VIDEO',
      provider: 'GOOGLE_DRIVE',
      externalId: part1,
      liveSessionId: 'session-1',
      mimeType: 'video/mp4',
      fileSizeBytes: 5000,
    });

    fetchMock
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          conferenceRecords: [
            {
              name: 'conferenceRecords/rec-1',
              startTime: '2026-12-29T12:00:00.000Z',
              endTime: '2026-12-29T13:00:00.000Z',
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          recordings: [
            {
              state: 'FILE_GENERATED',
              startTime: '2026-12-29T12:05:00.000Z',
              driveDestination: { file: part1 },
            },
            {
              state: 'FILE_GENERATED',
              startTime: '2026-12-29T12:35:00.000Z',
              driveDestination: { file: part2 },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(makeMockResponse(200, { mimeType: 'video/mp4', size: '5000' }))
      .mockResolvedValueOnce(makeMockResponse(409, {}))
      .mockResolvedValueOnce(makeMockResponse(200, { mimeType: 'video/mp4', size: '7000' }))
      .mockResolvedValueOnce(makeMockResponse(200, { id: 'anyone' }));

    await syncService.processSyncJob({ sessionId: 'session-1', attemptIndex: 1 });

    expect(mockAttachments).toHaveLength(2);
    expect(mockNotifications.sendInApp).toHaveBeenCalledWith(
      'teacher-1',
      expect.stringContaining('2 أجزاء'),
      'TEACHER',
    );
  });

  it('Drive discovery supports localized Arabic Meet folder, prioritizes meet code, and enforces title word boundaries', async () => {
    mockSession!.title = 'Lecture 1';
    mockSession!.googleMeetCode = 'zzz-9999-aaa';

    fetchMock
      .mockResolvedValueOnce(makeMockResponse(403, {}))
      .mockResolvedValueOnce(makeMockResponse(200, { attachments: [] }))
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          files: [{ id: '1ArabicFolder_12345', name: 'تسجيلات Meet' }],
        }),
      )
      .mockResolvedValueOnce(
        makeMockResponse(200, {
          files: [
            {
              id: '1WrongTitleMatch_10',
              name: 'Lecture 10 (2026-12-29).mp4',
              mimeType: 'video/mp4',
              createdTime: '2026-12-29T12:10:00.000Z',
            },
            {
              id: '1CorrectTitleMatch_1',
              name: 'Lecture 1 (2026-12-29).mp4',
              mimeType: 'video/mp4',
              createdTime: '2026-12-29T12:20:00.000Z',
            },
          ],
        }),
      );

    const discovered = await discovery.discoverRecordings({
      id: mockSession!.id,
      title: mockSession!.title,
      startsAt: mockSession!.startsAt,
      endsAt: mockSession!.endsAt,
      googleEventId: mockSession!.googleEventId,
      googleSpaceName: mockSession!.googleSpaceName,
      googleMeetCode: mockSession!.googleMeetCode,
    });

    expect(discovered).toHaveLength(1);
    expect(discovered[0].fileId).toBe('1CorrectTitleMatch_1');
  });

  it('sweepDuePendingSessions processes due sessions inline when queue is disabled', async () => {
    const inlineJobs = {
      ...mockJobs,
      isQueueEnabled: false,
    } as unknown as typeof mockJobs;
    const inlineService = new RecordingSyncService(
      inlineJobs,
      discovery,
      videoProvider,
      mockNotifications,
      mockDispatcher,
    );

    mockSession!.recordingSyncStatus = 'PENDING';
    mockSession!.recordingSyncNextAt = new Date(Date.now() - 60_000);

    const fileId = '1SweptRecording_12345';
    fetchMock
      .mockResolvedValueOnce(makeMockResponse(403, {}))
      .mockResolvedValueOnce(makeMockResponse(200, { attachments: [{ fileId, mimeType: 'video/mp4' }] }))
      .mockResolvedValueOnce(makeMockResponse(200, { mimeType: 'video/mp4' }))
      .mockResolvedValueOnce(makeMockResponse(200, { id: 'anyone' }));

    const sweptCount = await inlineService.sweepDuePendingSessions();
    expect(sweptCount).toBe(1);
    expect(mockSession?.recordingSyncStatus).toBe('SYNCED');
    expect(mockAttachments).toHaveLength(1);
  });

  it('records PENDING schedule without running inline when queue is disabled', async () => {
    const inlineJobs = {
      ...mockJobs,
      isQueueEnabled: false,
    } as unknown as typeof mockJobs;
    const inlineService = new RecordingSyncService(
      inlineJobs,
      discovery,
      videoProvider,
      mockNotifications,
      mockDispatcher,
    );

    const result = await inlineService.scheduleSync('session-1', baseEnd, 0);
    expect(result.scheduled).toBe(false);
    expect(result.nextRunAt?.getTime()).toBe(baseEnd.getTime() + 30 * 60 * 1000);
    expect(inlineJobs.enqueue).not.toHaveBeenCalled();
    expect(mockSession?.recordingSyncStatus).toBe('PENDING');
  });
});
