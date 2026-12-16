import 'dotenv/config';
import request from 'supertest';
import {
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
import { isWithinAttendanceWindow } from './live-sessions.service';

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
});
