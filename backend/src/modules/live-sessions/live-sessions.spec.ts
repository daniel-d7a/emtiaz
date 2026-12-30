import 'dotenv/config';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  ADMIN,
  STUDENT1,
  STUDENT2,
  TEACHER,
  closeApp,
  getApp,
  getUserByEmail,
  login,
  seedWorld,
  testPool,
} from '../../db/test-helpers';
import { TeacherEntitlementsService } from '../teacher/teacher-entitlements.service';
import {
  encryptGoogleToken,
  resolveGoogleTokenEncryptionKey,
} from './google-token-crypto';
import { LiveSessionsService, isWithinAttendanceWindow } from './live-sessions.service';

jest.setTimeout(120000);

const OTHER_TEACHER = {
  email: 'other.teacher@teacher.om',
  password: 'Passw0rd!123',
  name: 'Other Teacher',
  phoneNumber: '+96890000099',
  subject: 'Math',
};

function formatIsoWithOffset(date: Date, offsetMinutes: number): string {
  const shifted = new Date(date.getTime() + offsetMinutes * 60_000);
  const pad = (n: number) => String(Math.abs(n)).padStart(2, '0');
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absOffset = Math.abs(offsetMinutes);
  const hh = pad(Math.floor(absOffset / 60));
  const mm = pad(absOffset % 60);
  return (
    `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}` +
    `T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}${sign}${hh}:${mm}`
  );
}

describe('Live Sessions (Google Meet v1)', () => {
  let app: INestApplication;
  let server: any;
  let world: Awaited<ReturnType<typeof seedWorld>>;
  let teacherAgent: Awaited<ReturnType<typeof login>>['session'];
  let otherTeacherAgent: Awaited<ReturnType<typeof login>>['session'];
  let s1Agent: Awaited<ReturnType<typeof login>>['session'];
  let s2Agent: Awaited<ReturnType<typeof login>>['session'];
  let otherGroupId: string;
  let otherLessonId: string;

  beforeAll(async () => {
    const got = await getApp();
    app = got.app;
    server = got.server;
    world = await seedWorld();

    await request(server).post('/api/onboarding/teacher').send(OTHER_TEACHER);
    const otherTeacher = await getUserByEmail(OTHER_TEACHER.email);
    const otherCourseId = (
      await testPool.query(
        `INSERT INTO courses (title, description, course_type, teacher_id) VALUES ('Math 10','Math','ACADEMIC',$1) RETURNING id`,
        [otherTeacher.id],
      )
    ).rows[0].id;
    const otherModuleId = (
      await testPool.query(
        `INSERT INTO modules (course_id, title, display_order) VALUES ($1,'Algebra',0) RETURNING id`,
        [otherCourseId],
      )
    ).rows[0].id;
    otherLessonId = (
      await testPool.query(
        `INSERT INTO lessons (module_id, title, display_order) VALUES ($1,'Equations',0) RETURNING id`,
        [otherModuleId],
      )
    ).rows[0].id;
    otherGroupId = (
      await testPool.query(
        `INSERT INTO groups (course_id, name, join_code) VALUES ($1,'Math Group','OM999999') RETURNING id`,
        [otherCourseId],
      )
    ).rows[0].id;

    teacherAgent = (await login(server, TEACHER.email, TEACHER.password)).session;
    otherTeacherAgent = (
      await login(server, OTHER_TEACHER.email, OTHER_TEACHER.password)
    ).session;
    s1Agent = (await login(server, STUDENT1.email, STUDENT1.password)).session;
    s2Agent = (await login(server, STUDENT2.email, STUDENT2.password)).session;
  });

  afterAll(async () => {
    await closeApp();
    await testPool.end();
  });

  describe('isWithinAttendanceWindow (UTC helper)', () => {
    const startsAt = new Date('2026-12-16T10:00:00.000Z');
    const endsAt = new Date('2026-12-16T11:00:00.000Z');

    it('accepts exact boundary -15m and +30m and rejects 1ms outside', () => {
      expect(
        isWithinAttendanceWindow(
          new Date(startsAt.getTime() - 15 * 60_000),
          startsAt,
          endsAt,
        ),
      ).toBe(true);
      expect(
        isWithinAttendanceWindow(
          new Date(startsAt.getTime() - 15 * 60_000 - 1),
          startsAt,
          endsAt,
        ),
      ).toBe(false);
      expect(
        isWithinAttendanceWindow(
          new Date(endsAt.getTime() + 30 * 60_000),
          startsAt,
          endsAt,
        ),
      ).toBe(true);
      expect(
        isWithinAttendanceWindow(
          new Date(endsAt.getTime() + 30 * 60_000 + 1),
          startsAt,
          endsAt,
        ),
      ).toBe(false);
    });
  });

  describe('Authz & validation', () => {
    it('rejects unauthenticated requests with 401/403', async () => {
      const r1 = await request(server).get(
        `/api/teacher/groups/${world.group1}/live-sessions`,
      );
      expect([401, 403]).toContain(r1.status);

      const r2 = await request(server).get('/api/student/live-sessions');
      expect([401, 403]).toContain(r2.status);

      const r3 = await request(server).post(
        '/api/student/live-sessions/00000000-0000-4000-8000-000000000001/join',
      );
      expect([401, 403]).toContain(r3.status);
    });

    it('enforces role guards and non-owner teacher 403/404', async () => {
      const futureStart = new Date(Date.now() + 60 * 60_000).toISOString();
      const futureEnd = new Date(Date.now() + 120 * 60_000).toISOString();

      // Student calling teacher route -> 403
      const studentCreate = await s1Agent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Forbidden',
          meetingUrl: 'https://meet.google.com/abc-defg-hij',
          startsAt: futureStart,
          endsAt: futureEnd,
        });
      expect(studentCreate.status).toBe(403);

      // Teacher calling student route -> 403
      const teacherList = await teacherAgent.get('/api/student/live-sessions');
      expect(teacherList.status).toBe(403);

      // Non-owner teacher creating on another teacher's group -> 403
      const otherCreate = await otherTeacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Cross-tenant',
          meetingUrl: 'https://meet.google.com/abc-defg-hij',
          startsAt: futureStart,
          endsAt: futureEnd,
        });
      expect(otherCreate.status).toBe(403);

      // Non-owner teacher listing another teacher's group -> 403
      const otherList = await otherTeacherAgent.get(
        `/api/teacher/groups/${world.group1}/live-sessions`,
      );
      expect(otherList.status).toBe(403);

      // Non-existent group -> 404
      const missingGroup = await teacherAgent.get(
        '/api/teacher/groups/00000000-0000-4000-8000-000000000000/live-sessions',
      );
      expect(missingGroup.status).toBe(404);

      // Lesson from another course -> 404
      const foreignLesson = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Bad Lesson',
          meetingUrl: 'https://meet.google.com/abc-defg-hij',
          lessonId: otherLessonId,
          startsAt: futureStart,
          endsAt: futureEnd,
        });
      expect(foreignLesson.status).toBe(404);
    });

    it('rejects non-https URLs, invalid timezones, and endsAt <= startsAt with 400; accepts valid https URLs', async () => {
      const start = new Date(Date.now() + 60 * 60_000).toISOString();
      const end = new Date(Date.now() + 120 * 60_000).toISOString();

      for (const badUrl of [
        'http://meet.google.com/abc-defg-hij',
        'javascript:alert(1)',
        'not-a-url',
        'https://',
      ]) {
        const res = await teacherAgent
          .post(`/api/teacher/groups/${world.group1}/live-sessions`)
          .send({
            title: 'Bad URL',
            meetingUrl: badUrl,
            startsAt: start,
            endsAt: end,
          });
        expect(res.status).toBe(400);
      }

      const badTz = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Bad TZ',
          meetingUrl: 'https://meet.google.com/abc-defg-hij',
          startsAt: start,
          endsAt: end,
          teacherTimezone: 'Mars/Olympus',
        });
      expect(badTz.status).toBe(400);

      const badRange = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Bad Range',
          meetingUrl: 'https://meet.google.com/abc-defg-hij',
          startsAt: end,
          endsAt: start,
        });
      expect(badRange.status).toBe(400);

      const meetRes = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Meet Session',
          meetingUrl: 'https://meet.google.com/abc-defg-hij',
          startsAt: start,
          endsAt: end,
          teacherTimezone: 'Asia/Muscat',
        });
      expect(meetRes.status).toBe(201);
      expect(meetRes.body.source).toBe('manual');

      const zoomRes = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Zoom Session',
          meetingUrl: 'https://zoom.us/j/123456789',
          startsAt: start,
          endsAt: end,
          teacherTimezone: 'Africa/Cairo',
        });
      expect(zoomRes.status).toBe(201);

      // Clean up created sessions
      await teacherAgent.delete(`/api/teacher/live-sessions/${meetRes.body.id}`);
      await teacherAgent.delete(`/api/teacher/live-sessions/${zoomRes.body.id}`);
    });
  });

  describe('Teacher CRUD, notifications, and student join / denial', () => {
    let sessionId: string;

    it('creates session, notifies enrolled students, allows update, and enforces owner checks', async () => {
      const start = new Date(Date.now() + 5 * 60_000).toISOString();
      const end = new Date(Date.now() + 65 * 60_000).toISOString();

      const created = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Live Physics Review',
          meetingUrl: 'https://meet.google.com/xyz-abcd-efg',
          lessonId: world.lesson1,
          startsAt: start,
          endsAt: end,
          teacherTimezone: 'Asia/Muscat',
          autoMarkAttendance: true,
        });
      expect(created.status).toBe(201);
      sessionId = created.body.id;
      expect(created.body.lessonTitle).toBe('L1 Motion');
      expect(created.body.joinCount).toBe(0);

      // Enrolled student s1 received an in-app notification
      const inbox = await s1Agent.get('/api/notifications');
      expect(inbox.status).toBe(200);
      expect(
        inbox.body.some((n: any) => String(n.message).includes('Live Physics Review')),
      ).toBe(true);

      // Non-owner teacher cannot PATCH, DELETE, or read joins
      expect(
        (
          await otherTeacherAgent
            .patch(`/api/teacher/live-sessions/${sessionId}`)
            .send({ title: 'Hijack' })
        ).status,
      ).toBe(403);
      expect(
        (
          await otherTeacherAgent.get(
            `/api/teacher/live-sessions/${sessionId}/joins`,
          )
        ).status,
      ).toBe(403);
      expect(
        (await otherTeacherAgent.delete(`/api/teacher/live-sessions/${sessionId}`))
          .status,
      ).toBe(403);

      // Owner teacher can PATCH (and rejects partial PATCH where startsAt >= existing endsAt)
      const badPartialPatch = await teacherAgent
        .patch(`/api/teacher/live-sessions/${sessionId}`)
        .send({ startsAt: new Date(Date.now() + 120 * 60_000).toISOString() });
      expect(badPartialPatch.status).toBe(400);

      const updated = await teacherAgent
        .patch(`/api/teacher/live-sessions/${sessionId}`)
        .send({ title: 'Live Physics Review Updated' });
      expect(updated.status).toBe(200);
      expect(updated.body.title).toBe('Live Physics Review Updated');
    });

    it('denies non-enrolled student and allows enrolled student join (200) without duplicate rows', async () => {
      // s2 is NOT enrolled in group2
      const listNonEnrolled = await s2Agent.get(
        `/api/student/live-sessions?groupId=${world.group2}`,
      );
      expect(listNonEnrolled.status).toBe(403);

      // Create a session in otherGroupId (s1 is not enrolled)
      const otherSession = await otherTeacherAgent
        .post(`/api/teacher/groups/${otherGroupId}/live-sessions`)
        .send({
          title: 'Other Group Session',
          meetingUrl: 'https://meet.google.com/oth-erss-ion',
          startsAt: new Date(Date.now() + 5 * 60_000).toISOString(),
          endsAt: new Date(Date.now() + 65 * 60_000).toISOString(),
        });
      expect(otherSession.status).toBe(201);

      const deniedJoin = await s1Agent.post(
        `/api/student/live-sessions/${otherSession.body.id}/join`,
      );
      expect(deniedJoin.status).toBe(403);

      // Enrolled student s1 lists live sessions
      const listRes = await s1Agent.get(
        `/api/student/live-sessions?groupId=${world.group1}`,
      );
      expect(listRes.status).toBe(200);
      expect(listRes.body.some((s: any) => s.id === sessionId)).toBe(true);

      // Enrolled student s1 joins -> 200 & attendance marked
      const join1 = await s1Agent.post(
        `/api/student/live-sessions/${sessionId}/join`,
      );
      expect(join1.status).toBe(200);
      expect(join1.body).toEqual({
        meetingUrl: 'https://meet.google.com/xyz-abcd-efg',
        attendanceMarked: true,
      });

      // Second join does not duplicate live_session_joins row
      const join2 = await s1Agent.post(
        `/api/student/live-sessions/${sessionId}/join`,
      );
      expect(join2.status).toBe(200);
      expect(join2.body.meetingUrl).toBe('https://meet.google.com/xyz-abcd-efg');
      expect(join2.body.attendanceMarked).toBe(false);

      const joinsRes = await teacherAgent.get(
        `/api/teacher/live-sessions/${sessionId}/joins`,
      );
      expect(joinsRes.status).toBe(200);
      expect(joinsRes.body.joins).toHaveLength(1);
      expect(joinsRes.body.joins[0].studentId).toBe(world.s1.id);

      // Clean up
      await teacherAgent.delete(`/api/teacher/live-sessions/${sessionId}`);
      await otherTeacherAgent.delete(
        `/api/teacher/live-sessions/${otherSession.body.id}`,
      );
    });
  });

  describe('UTC auto-attendance boundaries, Oman/Egypt offsets, and manual override preservation', () => {
    let extraLessonBefore: string;
    let extraLessonAfter: string;
    let extraLessonOffsets: string;

    beforeAll(async () => {
      extraLessonBefore = (
        await testPool.query(
          `INSERT INTO lessons (module_id, title, display_order) VALUES ($1,'L3 Window Before',2) RETURNING id`,
          [world.moduleId],
        )
      ).rows[0].id;
      extraLessonAfter = (
        await testPool.query(
          `INSERT INTO lessons (module_id, title, display_order) VALUES ($1,'L4 Window After',3) RETURNING id`,
          [world.moduleId],
        )
      ).rows[0].id;
      extraLessonOffsets = (
        await testPool.query(
          `INSERT INTO lessons (module_id, title, display_order) VALUES ($1,'L5 TZ Equivalence',4) RETURNING id`,
          [world.moduleId],
        )
      ).rows[0].id;
    });

    it('does not mark attendance before startsAt - 15m or after endsAt + 30m', async () => {
      const now = Date.now();

      // Too early: starts in 60 minutes (< now + 15m? no, now < startsAt - 15m)
      const earlySession = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Too Early',
          meetingUrl: 'https://meet.google.com/ear-lyyy-111',
          lessonId: extraLessonBefore,
          startsAt: new Date(now + 60 * 60_000).toISOString(),
          endsAt: new Date(now + 120 * 60_000).toISOString(),
          autoMarkAttendance: true,
        });
      expect(earlySession.status).toBe(201);

      const joinEarly = await s2Agent.post(
        `/api/student/live-sessions/${earlySession.body.id}/join`,
      );
      expect(joinEarly.status).toBe(200);
      expect(joinEarly.body.attendanceMarked).toBe(false);

      const earlyAtt = await testPool.query(
        `SELECT is_present FROM lesson_attendance WHERE lesson_id = $1 AND student_id = $2`,
        [extraLessonBefore, world.s2.id],
      );
      expect(earlyAtt.rows).toHaveLength(0);

      // Too late: ended 45 minutes ago (now > endsAt + 30m)
      const lateSession = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Too Late',
          meetingUrl: 'https://meet.google.com/lat-eeee-222',
          lessonId: extraLessonAfter,
          startsAt: new Date(now - 105 * 60_000).toISOString(),
          endsAt: new Date(now - 45 * 60_000).toISOString(),
          autoMarkAttendance: true,
        });
      expect(lateSession.status).toBe(201);

      const joinLate = await s2Agent.post(
        `/api/student/live-sessions/${lateSession.body.id}/join`,
      );
      expect(joinLate.status).toBe(200);
      expect(joinLate.body.attendanceMarked).toBe(false);

      const lateAtt = await testPool.query(
        `SELECT is_present FROM lesson_attendance WHERE lesson_id = $1 AND student_id = $2`,
        [extraLessonAfter, world.s2.id],
      );
      expect(lateAtt.rows).toHaveLength(0);
    });

    it('treats Oman (+04:00) and Egypt (+02:00) ISO offsets identically in UTC and marks PRESENT inside window', async () => {
      const startUtc = new Date(Date.now() + 5 * 60_000);
      const endUtc = new Date(Date.now() + 65 * 60_000);

      const omanStart = formatIsoWithOffset(startUtc, 4 * 60);
      const omanEnd = formatIsoWithOffset(endUtc, 4 * 60);
      const egyptStart = formatIsoWithOffset(startUtc, 2 * 60);
      const egyptEnd = formatIsoWithOffset(endUtc, 2 * 60);

      const omanSession = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Oman Offset Session',
          meetingUrl: 'https://meet.google.com/oma-noff-set',
          lessonId: extraLessonOffsets,
          startsAt: omanStart,
          endsAt: omanEnd,
          teacherTimezone: 'Asia/Muscat',
          autoMarkAttendance: true,
        });
      expect(omanSession.status).toBe(201);

      const egyptSession = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Egypt Offset Session',
          meetingUrl: 'https://meet.google.com/egy-ptof-set',
          lessonId: extraLessonOffsets,
          startsAt: egyptStart,
          endsAt: egyptEnd,
          teacherTimezone: 'Africa/Cairo',
          autoMarkAttendance: true,
        });
      expect(egyptSession.status).toBe(201);

      // Both ISO offsets represent the exact same UTC instant
      expect(new Date(omanSession.body.startsAt).getTime()).toBe(
        new Date(egyptSession.body.startsAt).getTime(),
      );
      expect(new Date(omanSession.body.endsAt).getTime()).toBe(
        new Date(egyptSession.body.endsAt).getTime(),
      );

      // Student joins Egypt session inside window -> marked PRESENT
      const joinRes = await s1Agent.post(
        `/api/student/live-sessions/${egyptSession.body.id}/join`,
      );
      expect(joinRes.status).toBe(200);
      expect(joinRes.body.attendanceMarked).toBe(true);

      const attRow = await testPool.query(
        `SELECT is_present FROM lesson_attendance WHERE lesson_id = $1 AND student_id = $2`,
        [extraLessonOffsets, world.s1.id],
      );
      expect(attRow.rows).toHaveLength(1);
      expect(attRow.rows[0].is_present).toBe(true);
    });

    it('never overwrites an existing teacher manual ABSENT mark', async () => {
      // Teacher manually marks s2 ABSENT for world.lesson2
      const manualMark = await teacherAgent
        .put(
          `/api/teacher/groups/${world.group1}/lessons/${world.lesson2}/attendance`,
        )
        .send({
          records: [{ studentId: world.s2.id, isPresent: false }],
        });
      expect(manualMark.status).toBe(200);

      const now = Date.now();
      const liveSession = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Active Lesson 2 Session',
          meetingUrl: 'https://meet.google.com/man-ualo-ver',
          lessonId: world.lesson2,
          startsAt: new Date(now - 5 * 60_000).toISOString(),
          endsAt: new Date(now + 55 * 60_000).toISOString(),
          autoMarkAttendance: true,
        });
      expect(liveSession.status).toBe(201);

      const joinRes = await s2Agent.post(
        `/api/student/live-sessions/${liveSession.body.id}/join`,
      );
      expect(joinRes.status).toBe(200);
      expect(joinRes.body.attendanceMarked).toBe(false);

      const attRow = await testPool.query(
        `SELECT is_present FROM lesson_attendance WHERE lesson_id = $1 AND student_id = $2`,
        [world.lesson2, world.s2.id],
      );
      expect(attRow.rows).toHaveLength(1);
      expect(attRow.rows[0].is_present).toBe(false);
    });

    it('rejects join on inactive group or suspended teacher', async () => {
      const now = Date.now();
      const s = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Active Check Session',
          meetingUrl: 'https://meet.google.com/act-ivec-hck',
          startsAt: new Date(now + 5 * 60_000).toISOString(),
          endsAt: new Date(now + 65 * 60_000).toISOString(),
        });
      expect(s.status).toBe(201);

      await testPool.query(`UPDATE groups SET is_active = false WHERE id = $1`, [
        world.group1,
      ]);
      const inactiveJoin = await s1Agent.post(
        `/api/student/live-sessions/${s.body.id}/join`,
      );
      expect(inactiveJoin.status).toBe(400);

      await testPool.query(`UPDATE groups SET is_active = true WHERE id = $1`, [
        world.group1,
      ]);

      await testPool.query(`UPDATE "user" SET is_active = false WHERE id = $1`, [
        world.teacher.id,
      ]);
      const suspendedList = await s1Agent.get('/api/student/live-sessions');
      expect(suspendedList.status).toBe(200);
      expect(suspendedList.body).toHaveLength(0);

      const suspendedJoin = await s1Agent.post(
        `/api/student/live-sessions/${s.body.id}/join`,
      );
      expect(suspendedJoin.status).toBe(403);

      await testPool.query(`UPDATE "user" SET is_active = true WHERE id = $1`, [
        world.teacher.id,
      ]);
      await teacherAgent.delete(`/api/teacher/live-sessions/${s.body.id}`);
    });
  });

  describe('Google Meet v2 provisioning, smart slot, and lifecycle sync (Ticket 05)', () => {
    const originalFetch = global.fetch;
    const originalEncKey = process.env.GOOGLE_OAUTH_ENCRYPTION_KEY;
    const fetchMock = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>();
    let entitlements: TeacherEntitlementsService;
    let adminUserId: string;

    function mockResponse(status: number, body: unknown): Response {
      return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
      } as Response;
    }

    async function setConnectedGoogleAccount() {
      const key = resolveGoogleTokenEncryptionKey();
      const encAccess = encryptGoogleToken('ya29.mock-access-token', key);
      const encRefresh = encryptGoogleToken('1//mock-refresh-token', key);
      const expiresAt = new Date(Date.now() + 60 * 60_000);
      await testPool.query(
        `INSERT INTO platform_google_connections (
          id, email, encrypted_refresh_token, encrypted_access_token, access_token_expires_at,
          scopes, account_tier, meet_api_supported, status, connected_by_admin_id
        ) VALUES ('global', 'host@emtiaz.om', $1, $2, $3, '["openid","email"]'::jsonb, 'WORKSPACE', true, 'CONNECTED', $4)
        ON CONFLICT (id) DO UPDATE SET
          status = 'CONNECTED',
          encrypted_refresh_token = EXCLUDED.encrypted_refresh_token,
          encrypted_access_token = EXCLUDED.encrypted_access_token,
          access_token_expires_at = EXCLUDED.access_token_expires_at,
          last_error = NULL`,
        [encRefresh, encAccess, expiresAt, adminUserId],
      );
    }

    async function setTeacherSubscription(opts: {
      googleMeetEnabled: boolean;
      maxMonthlyLiveSessions: number | null;
      slug?: string;
    }) {
      await testPool.query(`DELETE FROM teacher_subscriptions WHERE teacher_id = $1`, [
        world.teacher.id,
      ]);
      await testPool.query(
        `INSERT INTO teacher_subscriptions (
          teacher_id, plan_slug, tier_rank, plan_name_ar, plan_name_en,
          price_paid, currency, billing_cycle, google_meet_enabled, max_monthly_live_sessions,
          starts_at, ends_at, source
        ) VALUES ($1, $2, $3, 'خطة اختبار', 'Test Plan', 1000, 'OMR', 'MONTHLY', $4, $5, NOW() - interval '1 day', NOW() + interval '30 days', 'ADMIN_PAID')`,
        [
          world.teacher.id,
          opts.slug ?? (opts.googleMeetEnabled ? 'pro-meet' : 'free-no-meet'),
          opts.googleMeetEnabled ? 2 : 0,
          opts.googleMeetEnabled,
          opts.maxMonthlyLiveSessions,
        ],
      );
      await entitlements.invalidateCache(world.teacher.id);
    }

    beforeAll(async () => {
      process.env.GOOGLE_OAUTH_ENCRYPTION_KEY =
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      entitlements = app.get(TeacherEntitlementsService);
      const adminUser = await getUserByEmail(ADMIN.email);
      adminUserId = adminUser.id;
    });

    beforeEach(async () => {
      fetchMock.mockReset();
      global.fetch = fetchMock as typeof global.fetch;
      await setConnectedGoogleAccount();
      await setTeacherSubscription({ googleMeetEnabled: true, maxMonthlyLiveSessions: null });
      await testPool.query(
        `UPDATE "user" SET email = $1, google_calendar_email = NULL WHERE id = $2`,
        [TEACHER.email, world.teacher.id],
      );
    });

    afterEach(async () => {
      await testPool.query(`DELETE FROM live_sessions WHERE group_id = $1 AND source = 'google_calendar'`, [
        world.group1,
      ]);
      await testPool.query(
        `DELETE FROM usage_events WHERE user_id = $1 AND event = 'teacher.google_meet_session.created'`,
        [world.teacher.id],
      );
      await entitlements.invalidateCache(world.teacher.id);
    });

    afterAll(async () => {
      global.fetch = originalFetch;
      if (originalEncKey === undefined) {
        delete process.env.GOOGLE_OAUTH_ENCRYPTION_KEY;
      } else {
        process.env.GOOGLE_OAUTH_ENCRYPTION_KEY = originalEncKey;
      }
      await testPool.query(`DELETE FROM platform_google_connections WHERE id = 'global'`);
      await testPool.query(`DELETE FROM teacher_subscriptions WHERE teacher_id = $1`, [
        world.teacher.id,
      ]);
      await testPool.query(
        `DELETE FROM usage_events WHERE user_id = $1 AND event = 'teacher.google_meet_session.created'`,
        [world.teacher.id],
      );
      await testPool.query(
        `UPDATE "user" SET email = $1, google_calendar_email = NULL WHERE id = $2`,
        [TEACHER.email, world.teacher.id],
      );
      await entitlements.invalidateCache(world.teacher.id);
    });

    it('provisions Workspace Google Meet with ASSIGNED cohost, teacher-only attendee, and auto-created extra lesson', async () => {
      const start = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
      const end = new Date(Date.now() + 3 * 60 * 60_000).toISOString();

      fetchMock
        .mockResolvedValueOnce(
          mockResponse(200, {
            id: 'cal-evt-workspace',
            hangoutLink: 'https://meet.google.com/wrk-spac-e01',
            conferenceData: { conferenceId: 'wrk-spac-e01' },
          }),
        )
        .mockResolvedValueOnce(mockResponse(200, { name: 'spaces/WS123' }))
        .mockResolvedValueOnce(mockResponse(200, { name: 'spaces/WS123/members/1' }))
        .mockResolvedValueOnce(
          mockResponse(200, {
            name: 'spaces/WS123',
            config: {
              artifactConfig: {
                recordingConfig: { autoRecordingGeneration: 'ON' },
              },
            },
          }),
        );

      const res = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Workspace Lecture',
          createGoogleMeet: true,
          startsAt: start,
          endsAt: end,
          teacherTimezone: 'Asia/Muscat',
        });

      expect(res.status).toBe(201);
      expect(res.body.source).toBe('google_calendar');
      expect(res.body.meetingUrl).toBe('https://meet.google.com/wrk-spac-e01');
      expect(res.body.googleEventId).toBe('cal-evt-workspace');
      expect(res.body.googleMeetCode).toBe('wrk-spac-e01');
      expect(res.body.googleSpaceName).toBe('spaces/WS123');
      expect(res.body.cohostStatus).toBe('ASSIGNED');
      expect(res.body.recordingSyncStatus).toBe('PENDING');
      expect(res.body.recordingSyncNextAt).toBeTruthy();
      expect(res.body.lessonId).toBeTruthy();

      // Verify auto-created lesson is group-scoped inside the course's module
      const lessonCheck = await testPool.query(
        `SELECT title, group_id, module_id FROM lessons WHERE id = $1`,
        [res.body.lessonId],
      );
      expect(lessonCheck.rows).toHaveLength(1);
      expect(lessonCheck.rows[0].title).toBe('Workspace Lecture');
      expect(lessonCheck.rows[0].group_id).toBe(world.group1);
      expect(lessonCheck.rows[0].module_id).toBe(world.moduleId);

      // Verify Calendar API was called with teacher-only attendee (never students)
      const [calUrl, calInit] = fetchMock.mock.calls[0];
      expect(String(calUrl)).toContain('conferenceDataVersion=1&sendUpdates=all');
      const calBody = JSON.parse(String(calInit?.body));
      expect(calBody.attendees).toEqual([{ email: TEACHER.email.toLowerCase() }]);
      expect(JSON.stringify(calBody.attendees)).not.toContain(STUDENT1.email);
      expect(JSON.stringify(calBody.attendees)).not.toContain(STUDENT2.email);
    });

    it('falls back cleanly to MANUAL_REQUIRED when Meet REST API returns 403 (Personal Pro)', async () => {
      const start = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
      const end = new Date(Date.now() + 3 * 60 * 60_000).toISOString();

      fetchMock
        .mockResolvedValueOnce(
          mockResponse(200, {
            id: 'cal-evt-personal',
            hangoutLink: 'https://meet.google.com/pro-pers-nal',
            conferenceData: { conferenceId: 'pro-pers-nal' },
          }),
        )
        .mockResolvedValueOnce(
          mockResponse(403, { error: { message: 'Account not eligible for Meet API' } }),
        );

      await testPool.query(`DELETE FROM inbox_notifications WHERE message LIKE '%Personal Pro Lecture%'`);
      const res = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Personal Pro Lecture',
          createGoogleMeet: true,
          lessonId: world.lesson1,
          startsAt: start,
          endsAt: end,
          teacherTimezone: 'Asia/Muscat',
        });

      expect(res.status).toBe(201);
      expect(res.body.source).toBe('google_calendar');
      expect(res.body.cohostStatus).toBe('MANUAL_REQUIRED');
      expect(res.body.recordingSyncStatus).toBe('PENDING');
      expect(res.body.googleSpaceName).toBeNull();

      // Manual-required warning is admin-only; teacher sees no API warning notification
      const teacherInbox = await teacherAgent.get('/api/notifications');
      expect(teacherInbox.status).toBe(200);
      expect(
        teacherInbox.body.some((n: any) =>
          String(n.message).includes('Personal Pro Lecture'),
        ),
      ).toBe(false);

      const adminInbox = await testPool.query(
        `SELECT message FROM inbox_notifications WHERE user_id = $1 AND message LIKE '%Personal Pro Lecture%'`,
        [adminUserId],
      );
      expect(adminInbox.rowCount).toBeGreaterThan(0);
      expect(String(adminInbox.rows[0].message)).toContain('MANUAL_REQUIRED');
    });

    it('enforces plan gate for Google Meet while allowing manual links, and enforces monthly cap', async () => {
      const start = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
      const end = new Date(Date.now() + 3 * 60 * 60_000).toISOString();

      // Free plan (googleMeetEnabled = false): blocks Google Meet, allows manual
      await setTeacherSubscription({ googleMeetEnabled: false, maxMonthlyLiveSessions: null });

      const deniedMeet = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Blocked Meet',
          createGoogleMeet: true,
          startsAt: start,
          endsAt: end,
        });
      expect(deniedMeet.status).toBe(403);
      expect(fetchMock).not.toHaveBeenCalled();

      const allowedManual = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Allowed Manual',
          createGoogleMeet: false,
          meetingUrl: 'https://zoom.us/j/987654321',
          startsAt: start,
          endsAt: end,
        });
      expect(allowedManual.status).toBe(201);
      expect(allowedManual.body.source).toBe('manual');
      expect(allowedManual.body.cohostStatus).toBe('NOT_APPLICABLE');
      expect(allowedManual.body.recordingSyncStatus).toBe('NOT_APPLICABLE');
      await teacherAgent.delete(`/api/teacher/live-sessions/${allowedManual.body.id}`);

      // Capped plan (maxMonthlyLiveSessions = 1)
      await setTeacherSubscription({ googleMeetEnabled: true, maxMonthlyLiveSessions: 1 });
      fetchMock
        .mockResolvedValueOnce(
          mockResponse(200, {
            id: 'cal-evt-cap-1',
            hangoutLink: 'https://meet.google.com/cap-test-001',
            conferenceData: { conferenceId: 'cap-test-001' },
          }),
        )
        .mockResolvedValueOnce(mockResponse(403, { error: { message: 'Personal account' } }));

      const first = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Cap 1',
          createGoogleMeet: true,
          startsAt: start,
          endsAt: end,
        });
      expect(first.status).toBe(201);

      const second = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Cap 2 Blocked',
          createGoogleMeet: true,
          startsAt: new Date(Date.now() + 4 * 60 * 60_000).toISOString(),
          endsAt: new Date(Date.now() + 5 * 60 * 60_000).toISOString(),
        });
      expect(second.status).toBe(403);
    });

    it('rejects synthetic @phone.emtiaz.om email without override and succeeds with googleCalendarEmail override', async () => {
      const start = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
      const end = new Date(Date.now() + 3 * 60 * 60_000).toISOString();

      await testPool.query(
        `UPDATE "user" SET email = '96890001122@phone.emtiaz.om', google_calendar_email = NULL WHERE id = $1`,
        [world.teacher.id],
      );

      const rejected = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Synthetic Email Lecture',
          createGoogleMeet: true,
          startsAt: start,
          endsAt: end,
        });
      expect(rejected.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();

      // Now set googleCalendarEmail override
      await testPool.query(
        `UPDATE "user" SET google_calendar_email = 'real.teacher@gmail.com' WHERE id = $1`,
        [world.teacher.id],
      );

      fetchMock
        .mockResolvedValueOnce(
          mockResponse(200, {
            id: 'cal-evt-override',
            hangoutLink: 'https://meet.google.com/ovr-ride-001',
            conferenceData: { conferenceId: 'ovr-ride-001' },
          }),
        )
        .mockResolvedValueOnce(mockResponse(403, { error: { message: 'Personal account' } }));

      const ok = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Override Email Lecture',
          createGoogleMeet: true,
          startsAt: start,
          endsAt: end,
        });
      expect(ok.status).toBe(201);
      const calBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
      expect(calBody.attendees).toEqual([{ email: 'real.teacher@gmail.com' }]);
    });

    it('fails cleanly with no orphan DB rows when platform Google account is disconnected', async () => {
      await testPool.query(
        `UPDATE platform_google_connections SET status = 'DISCONNECTED' WHERE id = 'global'`,
      );
      const beforeSessions = await testPool.query(
        `SELECT COUNT(*)::int AS c FROM live_sessions WHERE group_id = $1`,
        [world.group1],
      );
      const beforeLessons = await testPool.query(
        `SELECT COUNT(*)::int AS c FROM lessons WHERE group_id = $1`,
        [world.group1],
      );

      const res = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Disconnected Lecture',
          createGoogleMeet: true,
          startsAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
          endsAt: new Date(Date.now() + 3 * 60 * 60_000).toISOString(),
        });
      expect(res.status).toBe(409);

      const afterSessions = await testPool.query(
        `SELECT COUNT(*)::int AS c FROM live_sessions WHERE group_id = $1`,
        [world.group1],
      );
      const afterLessons = await testPool.query(
        `SELECT COUNT(*)::int AS c FROM lessons WHERE group_id = $1`,
        [world.group1],
      );
      expect(afterSessions.rows[0].c).toBe(beforeSessions.rows[0].c);
      expect(afterLessons.rows[0].c).toBe(beforeLessons.rows[0].c);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('syncs updates to Google Calendar, tolerates 404/410 on delete, and keeps attached recordings safe', async () => {
      const start = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
      const end = new Date(Date.now() + 3 * 60 * 60_000).toISOString();

      fetchMock
        .mockResolvedValueOnce(
          mockResponse(200, {
            id: 'cal-evt-lifecycle',
            hangoutLink: 'https://meet.google.com/lif-ecyc-le1',
            conferenceData: { conferenceId: 'lif-ecyc-le1' },
          }),
        )
        .mockResolvedValueOnce(mockResponse(403, { error: { message: 'Personal' } }));

      const created = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Lifecycle Session',
          createGoogleMeet: true,
          lessonId: world.lesson1,
          startsAt: start,
          endsAt: end,
        });
      expect(created.status).toBe(201);

      // Attach a recording linked to this session to confirm delete keeps it
      const attachmentId = (
        await testPool.query(
          `INSERT INTO lesson_attachments (
            lesson_id, group_id, title, url, file_type, provider, external_id, live_session_id
          ) VALUES ($1, $2, 'Recording Part 1', 'https://drive.google.com/file/d/abc/preview', 'VIDEO', 'GOOGLE_DRIVE', 'abc', $3)
          RETURNING id`,
          [world.lesson1, world.group1, created.body.id],
        )
      ).rows[0].id;

      // Update patches Google Calendar event
      const newEnd = new Date(Date.now() + 4 * 60 * 60_000).toISOString();
      fetchMock.mockResolvedValueOnce(mockResponse(200, { id: 'cal-evt-lifecycle' }));
      const updated = await teacherAgent
        .patch(`/api/teacher/live-sessions/${created.body.id}`)
        .send({ title: 'Lifecycle Session Updated', endsAt: newEnd });
      expect(updated.status).toBe(200);
      expect(updated.body.title).toBe('Lifecycle Session Updated');
      expect(new Date(updated.body.recordingSyncNextAt).getTime()).toBe(
        new Date(newEnd).getTime() + 30 * 60_000,
      );

      const patchCall = fetchMock.mock.calls[2];
      expect(String(patchCall[0])).toContain(
        '/calendar/v3/calendars/primary/events/cal-evt-lifecycle?sendUpdates=all',
      );
      expect(patchCall[1]?.method).toBe('PATCH');

      // Delete tolerates 404/410 from Calendar API
      fetchMock.mockResolvedValueOnce(mockResponse(410, {}));
      const deleted = await teacherAgent.delete(
        `/api/teacher/live-sessions/${created.body.id}`,
      );
      expect(deleted.status).toBe(200);
      expect(deleted.body).toEqual({ ok: true });

      const deleteCall = fetchMock.mock.calls[3];
      expect(String(deleteCall[0])).toContain(
        '/calendar/v3/calendars/primary/events/cal-evt-lifecycle?sendUpdates=all',
      );
      expect(deleteCall[1]?.method).toBe('DELETE');

      // Recording attachment still exists with live_session_id = NULL
      const attCheck = await testPool.query(
        `SELECT id, live_session_id FROM lesson_attachments WHERE id = $1`,
        [attachmentId],
      );
      expect(attCheck.rows).toHaveLength(1);
      expect(attCheck.rows[0].live_session_id).toBeNull();

      await testPool.query(`DELETE FROM lesson_attachments WHERE id = $1`, [attachmentId]);
    });

    it('returns smart next-slot suggestion for group schedule and enforces ownership', async () => {
      await testPool.query(
        `UPDATE groups SET days = 'الأحد، الثلاثاء، الخميس', time = '16:00' WHERE id = $1`,
        [world.group1],
      );

      const slotRes = await teacherAgent.get(
        `/api/teacher/groups/${world.group1}/live-sessions/next-slot?teacherTimezone=Asia/Muscat`,
      );
      expect(slotRes.status).toBe(200);
      expect(slotRes.body.matchedSchedule).toBe(true);
      expect(slotRes.body.teacherTimezone).toBe('Asia/Muscat');
      expect(
        new Date(slotRes.body.endsAt).getTime() -
          new Date(slotRes.body.startsAt).getTime(),
      ).toBe(60 * 60_000);

      // Invalid timezone -> 400
      const badTz = await teacherAgent.get(
        `/api/teacher/groups/${world.group1}/live-sessions/next-slot?teacherTimezone=Mars/Phobos`,
      );
      expect(badTz.status).toBe(400);

      // Non-owner teacher -> 403
      const forbidden = await otherTeacherAgent.get(
        `/api/teacher/groups/${world.group1}/live-sessions/next-slot`,
      );
      expect(forbidden.status).toBe(403);
    });

    it('notifies admins but not teacher when assignCohost succeeds but enableAutoRecording fails (cohostStatus = FAILED)', async () => {
      const start = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
      const end = new Date(Date.now() + 3 * 60 * 60_000).toISOString();

      fetchMock
        .mockResolvedValueOnce(
          mockResponse(200, {
            id: 'cal-evt-autorec-fail',
            hangoutLink: 'https://meet.google.com/aut-ofai-l01',
            conferenceData: { conferenceId: 'aut-ofai-l01' },
          }),
        )
        .mockResolvedValueOnce(mockResponse(200, { name: 'spaces/AF123' }))
        .mockResolvedValueOnce(mockResponse(200, { name: 'spaces/AF123/members/1' }))
        .mockResolvedValueOnce(
          mockResponse(500, { error: { message: 'Transient Meet API error' } }),
        );

      await testPool.query(`DELETE FROM inbox_notifications WHERE message LIKE '%AutoRec Failure Warning Session%'`);
      const res = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'AutoRec Failure Warning Session',
          createGoogleMeet: true,
          lessonId: world.lesson1,
          startsAt: start,
          endsAt: end,
        });

      expect(res.status).toBe(201);
      expect(res.body.cohostStatus).toBe('FAILED');

      const teacherInbox = await teacherAgent.get('/api/notifications');
      expect(teacherInbox.status).toBe(200);
      expect(
        teacherInbox.body.some((n: any) =>
          String(n.message).includes('AutoRec Failure Warning Session'),
        ),
      ).toBe(false);

      const adminInbox = await testPool.query(
        `SELECT message FROM inbox_notifications WHERE user_id = $1 AND message LIKE '%AutoRec Failure Warning Session%'`,
        [adminUserId],
      );
      expect(adminInbox.rowCount).toBeGreaterThan(0);
      expect(String(adminInbox.rows[0].message)).toContain('FAILED');
    });

    it('does not refund monthly quota when deleting a google_calendar session created via createSession', async () => {
      await setTeacherSubscription({ googleMeetEnabled: true, maxMonthlyLiveSessions: 1 });
      const start = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
      const end = new Date(Date.now() + 3 * 60 * 60_000).toISOString();

      fetchMock
        .mockResolvedValueOnce(
          mockResponse(200, {
            id: 'cal-evt-delete-quota',
            hangoutLink: 'https://meet.google.com/del-quot-a01',
            conferenceData: { conferenceId: 'del-quot-a01' },
          }),
        )
        .mockResolvedValueOnce(mockResponse(403, { error: { message: 'Personal' } }))
        .mockResolvedValueOnce(mockResponse(200, {}));

      const created = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Quota Delete Session',
          createGoogleMeet: true,
          startsAt: start,
          endsAt: end,
        });
      expect(created.status).toBe(201);

      const deleted = await teacherAgent.delete(
        `/api/teacher/live-sessions/${created.body.id}`,
      );
      expect(deleted.status).toBe(200);

      const second = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Second After Delete Blocked',
          createGoogleMeet: true,
          startsAt: new Date(Date.now() + 4 * 60 * 60_000).toISOString(),
          endsAt: new Date(Date.now() + 5 * 60 * 60_000).toISOString(),
        });
      expect(second.status).toBe(403);
      expect(second.body.error).toBe('PLAN_LIMIT_REACHED');
    });

    it('rejects changing meetingUrl on google_calendar sessions, tolerates Calendar PATCH failure, and re-arms FAILED/NOT_FOUND sync', async () => {
      const start = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
      const end = new Date(Date.now() + 3 * 60 * 60_000).toISOString();

      fetchMock
        .mockResolvedValueOnce(
          mockResponse(200, {
            id: 'cal-evt-rearm',
            hangoutLink: 'https://meet.google.com/rea-rmsy-nc1',
            conferenceData: { conferenceId: 'rea-rmsy-nc1' },
          }),
        )
        .mockResolvedValueOnce(mockResponse(403, { error: { message: 'Personal' } }));

      const created = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Rearm Sync Session',
          createGoogleMeet: true,
          lessonId: world.lesson1,
          startsAt: start,
          endsAt: end,
        });
      expect(created.status).toBe(201);
      const sessionId = created.body.id;

      // Reject changing meetingUrl on google_calendar session
      const badUrlPatch = await teacherAgent
        .patch(`/api/teacher/live-sessions/${sessionId}`)
        .send({ meetingUrl: 'https://zoom.us/j/123456789' });
      expect(badUrlPatch.status).toBe(400);

      // Simulate FAILED recording sync state, then move endsAt to a new future time even when Calendar API PATCH fails
      await testPool.query(
        `UPDATE live_sessions
         SET recording_sync_status = 'FAILED',
             recording_sync_attempts = 6,
             recording_last_error = 'Previous error',
             recording_sync_next_at = NULL
         WHERE id = $1`,
        [sessionId],
      );

      const futureEnd1 = new Date(Date.now() + 5 * 60 * 60_000).toISOString();
      fetchMock.mockResolvedValueOnce(
        mockResponse(500, { error: { message: 'Calendar temporary failure' } }),
      );

      const updatedFailed = await teacherAgent
        .patch(`/api/teacher/live-sessions/${sessionId}`)
        .send({
          title: 'Rearm Sync Updated',
          meetingUrl: created.body.meetingUrl,
          endsAt: futureEnd1,
        });
      expect(updatedFailed.status).toBe(200);
      expect(updatedFailed.body.title).toBe('Rearm Sync Updated');
      expect(updatedFailed.body.meetingUrl).toBe(created.body.meetingUrl);
      expect(updatedFailed.body.recordingSyncStatus).toBe('PENDING');
      expect(updatedFailed.body.recordingSyncAttempts).toBe(0);
      expect(updatedFailed.body.recordingLastError).toBeNull();
      expect(new Date(updatedFailed.body.recordingSyncNextAt).getTime()).toBe(
        new Date(futureEnd1).getTime() + 30 * 60_000,
      );

      // Also verify NOT_FOUND re-arms when endsAt moves to future and Google is disconnected
      await testPool.query(
        `UPDATE live_sessions
         SET recording_sync_status = 'NOT_FOUND',
             recording_sync_attempts = 6,
             recording_sync_next_at = NULL
         WHERE id = $1`,
        [sessionId],
      );
      await testPool.query(
        `UPDATE platform_google_connections SET status = 'DISCONNECTED' WHERE id = 'global'`,
      );

      const futureEnd2 = new Date(Date.now() + 6 * 60 * 60_000).toISOString();
      const updatedNotFound = await teacherAgent
        .patch(`/api/teacher/live-sessions/${sessionId}`)
        .send({ endsAt: futureEnd2 });
      expect(updatedNotFound.status).toBe(200);
      expect(updatedNotFound.body.recordingSyncStatus).toBe('PENDING');
      expect(updatedNotFound.body.recordingSyncAttempts).toBe(0);
      expect(updatedNotFound.body.recordingLastError).toBeNull();
      expect(new Date(updatedNotFound.body.recordingSyncNextAt).getTime()).toBe(
        new Date(futureEnd2).getTime() + 30 * 60_000,
      );
    });

    it('notifies admins via in-app and email with meeting details on every live session create and reschedule', async () => {
      const start = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
      const end = new Date(Date.now() + 3 * 60 * 60_000).toISOString();
      const manualUrl = 'https://meet.google.com/man-ual9-901';

      await testPool.query(
        `DELETE FROM inbox_notifications WHERE message LIKE '%Admin Notify Every Session%'`,
      );
      await testPool.query(
        `DELETE FROM notifications WHERE message LIKE '%Admin Notify Every Session%'`,
      );

      const created = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Admin Notify Every Session',
          meetingUrl: manualUrl,
          lessonId: world.lesson1,
          startsAt: start,
          endsAt: end,
          teacherTimezone: 'Asia/Muscat',
        });
      expect(created.status).toBe(201);

      const adminInbox = await testPool.query(
        `SELECT message FROM inbox_notifications WHERE user_id = $1 AND message LIKE '%Admin Notify Every Session%'`,
        [adminUserId],
      );
      expect(adminInbox.rowCount).toBe(1);
      expect(String(adminInbox.rows[0].message)).toContain(manualUrl);

      const adminEmail = await testPool.query(
        `SELECT channel, type, message FROM notifications WHERE channel = 'email' AND type = 'ADMIN' AND message LIKE '%Admin Notify Every Session%'`,
      );
      expect(adminEmail.rowCount).toBeGreaterThan(0);
      expect(String(adminEmail.rows[0].message)).toContain(manualUrl);

      // Rescheduling also notifies admins
      const newStart = new Date(Date.now() + 4 * 60 * 60_000).toISOString();
      const newEnd = new Date(Date.now() + 5 * 60 * 60_000).toISOString();
      const patched = await teacherAgent
        .patch(`/api/teacher/live-sessions/${created.body.id}`)
        .send({ startsAt: newStart, endsAt: newEnd });
      expect(patched.status).toBe(200);

      const adminInboxAfterPatch = await testPool.query(
        `SELECT message FROM inbox_notifications WHERE user_id = $1 AND message LIKE '%Admin Notify Every Session%'`,
        [adminUserId],
      );
      expect(adminInboxAfterPatch.rowCount).toBe(2);
      expect(
        adminInboxAfterPatch.rows.some((r: any) =>
          String(r.message).includes('تعديل موعد حصة مباشرة'),
        ),
      ).toBe(true);
    });

    it('sends a 1-minute pre-start admin notification once and ignores stale reschedules', async () => {
      const liveSessionsService = app.get(LiveSessionsService);
      const start = new Date(Date.now() + 45_000).toISOString();
      const end = new Date(Date.now() + 60 * 60_000).toISOString();
      const meetUrl = 'https://meet.google.com/rem-ind1-min';

      await testPool.query(
        `DELETE FROM inbox_notifications WHERE message LIKE '%One Minute Reminder Session%'`,
      );
      await testPool.query(
        `DELETE FROM notifications WHERE message LIKE '%One Minute Reminder Session%'`,
      );

      const created = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'One Minute Reminder Session',
          meetingUrl: meetUrl,
          lessonId: world.lesson1,
          startsAt: start,
          endsAt: end,
          teacherTimezone: 'Asia/Muscat',
        });
      expect(created.status).toBe(201);

      const sentCount = await liveSessionsService.sweepDueAdminStartReminders();
      expect(sentCount).toBeGreaterThanOrEqual(1);

      const adminReminderInbox = await testPool.query(
        `SELECT message FROM inbox_notifications WHERE user_id = $1 AND message LIKE '%تبدأ خلال دقيقة%' AND message LIKE '%One Minute Reminder Session%'`,
        [adminUserId],
      );
      expect(adminReminderInbox.rowCount).toBe(1);
      expect(String(adminReminderInbox.rows[0].message)).toContain(meetUrl);

      const adminReminderEmail = await testPool.query(
        `SELECT message FROM notifications WHERE channel = 'email' AND type = 'ADMIN' AND message LIKE '%تبدأ خلال دقيقة%' AND message LIKE '%One Minute Reminder Session%'`,
      );
      expect(adminReminderEmail.rowCount).toBeGreaterThan(0);

      // Re-sweeping does not send duplicate reminder
      const secondSweep = await liveSessionsService.sweepDueAdminStartReminders();
      expect(secondSweep).toBe(0);

      const afterSecondSweep = await testPool.query(
        `SELECT message FROM inbox_notifications WHERE user_id = $1 AND message LIKE '%تبدأ خلال دقيقة%' AND message LIKE '%One Minute Reminder Session%'`,
        [adminUserId],
      );
      expect(afterSecondSweep.rowCount).toBe(1);

      // Stale expectedStartsAtMs is ignored
      const staleOk = await liveSessionsService.processAdminStartReminder({
        sessionId: created.body.id,
        expectedStartsAtMs: new Date(start).getTime() + 60_000,
      });
      expect(staleOk).toBe(false);
    });
  });
});
