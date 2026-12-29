import 'dotenv/config';
import { HttpException } from '@nestjs/common';
import request from 'supertest';
import {
  ADMIN,
  TEACHER,
  closeApp,
  getApp,
  getUserByEmail,
  login,
  seedWorld,
  testPool,
} from '../../db/test-helpers';
import { TeacherEntitlementsService } from './teacher-entitlements.service';

jest.setTimeout(120000);

let app: any;
let server: any;
let world: Awaited<ReturnType<typeof seedWorld>>;
let teacherSession: Awaited<ReturnType<typeof login>>['session'];
let adminSession: Awaited<ReturnType<typeof login>>['session'];
let entitlementsService: TeacherEntitlementsService;

beforeAll(async () => {
  const got = await getApp();
  app = got.app;
  server = got.server;
  entitlementsService = app.get(TeacherEntitlementsService);
  world = await seedWorld();
  teacherSession = (await login(server, TEACHER.email, TEACHER.password)).session;
  adminSession = (await login(server, ADMIN.email, ADMIN.password)).session;
});

afterAll(async () => {
  await closeApp();
  await testPool.end();
});

describe('Teacher Subscription Snapshot & Profile Entitlements (Ticket 02)', () => {
  it('evaluates against default Free plan when no subscription exists', async () => {
    const res = await teacherSession.get('/api/teacher/entitlements');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      activePlan: {
        slug: 'free',
        tierRank: 0,
        maxStudents: 10,
        maxStorageBytes: 1073741824,
        source: 'FREE',
        status: 'FREE',
      },
      country: 'OM',
      currency: 'OMR',
      isLockedOut: false,
    });
    // In seedWorld, student 1 and student 2 are enrolled, s2 is in both group1 and group2
    expect(res.body.usage.activeStudentCount).toBe(2);
    expect(res.body.usage.activeGroupCount).toBe(2);
    expect(res.body.usage.usedStorageBytes).toBe(0);
  });

  it('deduplicates students across multiple active groups', async () => {
    // s2 is enrolled in both group1 and group2, s1 in group1 => unique count must be 2
    const res = await teacherSession.get('/api/teacher/entitlements');
    expect(res.status).toBe(200);
    expect(res.body.usage.activeStudentCount).toBe(2);
  });

  it('retains students who joined during the current calendar month even when group is archived', async () => {
    // Create a new group for world.courseId
    const { rows: grpRows } = await testPool.query(
      `INSERT INTO groups (course_id, name, join_code, is_active)
       VALUES ($1, 'Temp Group', 'OM998877', true) RETURNING id`,
      [world.courseId],
    );
    const tempGroupId = grpRows[0].id;

    // Create student 3
    await request(server)
      .post('/api/onboarding/student')
      .send({ email: 's3@student.om', password: 'Passw0rd!123', name: 'Zahra', phoneNumber: '+96890000004' });
    const s3 = await getUserByEmail('s3@student.om');

    // Enroll student 3 in temp group today (joined_at = now())
    await testPool.query(
      `INSERT INTO group_students (group_id, student_id, joined_at) VALUES ($1, $2, now())`,
      [tempGroupId, s3.id],
    );

    let res = await teacherSession.get('/api/teacher/entitlements');
    expect(res.body.usage.activeStudentCount).toBe(3);

    // Archive the group mid-month (is_active = false)
    await testPool.query(`UPDATE groups SET is_active = false WHERE id = $1`, [tempGroupId]);

    // Student 3 joined in the current calendar month, so activeStudentCount remains 3
    res = await teacherSession.get('/api/teacher/entitlements');
    expect(res.body.usage.activeStudentCount).toBe(3);

    // Clean up temp group
    await testPool.query(`DELETE FROM group_students WHERE group_id = $1`, [tempGroupId]);
    await testPool.query(`DELETE FROM groups WHERE id = $1`, [tempGroupId]);
  });

  it('calculates used storage bytes from lesson attachments across non-deleted courses', async () => {
    // Insert attachment into world.lesson1 (4096 bytes)
    const { rows: attRows } = await testPool.query(
      `INSERT INTO lesson_attachments (lesson_id, title, file_type, file_size_bytes)
       VALUES ($1, 'Test Worksheet', 'PDF', 4096) RETURNING id`,
      [world.lesson1],
    );
    const attId = attRows[0].id;

    let res = await teacherSession.get('/api/teacher/entitlements');
    expect(res.body.usage.usedStorageBytes).toBe(4096);

    // Add another attachment (8192 bytes)
    const { rows: attRows2 } = await testPool.query(
      `INSERT INTO lesson_attachments (lesson_id, title, file_type, file_size_bytes)
       VALUES ($1, 'Notes', 'PDF', 8192) RETURNING id`,
      [world.lesson1],
    );
    const attId2 = attRows2[0].id;

    res = await teacherSession.get('/api/teacher/entitlements');
    expect(res.body.usage.usedStorageBytes).toBe(12288);

    // Clean up attachments
    await testPool.query(`DELETE FROM lesson_attachments WHERE id IN ($1, $2)`, [attId, attId2]);
  });

  it('does not count storage from soft-deleted courses', async () => {
    // Create soft-deleted course for teacher
    const { rows: delCourse } = await testPool.query(
      `INSERT INTO courses (title, teacher_id, deleted_at) VALUES ('Deleted Course', $1, now()) RETURNING id`,
      [world.teacher.id],
    );
    const courseId = delCourse[0].id;
    const { rows: modRows } = await testPool.query(
      `INSERT INTO modules (course_id, title) VALUES ($1, 'Mod') RETURNING id`,
      [courseId],
    );
    const { rows: lesRows } = await testPool.query(
      `INSERT INTO lessons (module_id, title) VALUES ($1, 'Les') RETURNING id`,
      [modRows[0].id],
    );
    await testPool.query(
      `INSERT INTO lesson_attachments (lesson_id, title, file_type, file_size_bytes)
       VALUES ($1, 'Hidden Att', 'PDF', 500000)`,
      [lesRows[0].id],
    );

    const res = await teacherSession.get('/api/teacher/entitlements');
    expect(res.body.usage.usedStorageBytes).toBe(0);
  });

  it('enforces snapshot grandfathering: editing plans table does not alter active subscription snapshot', async () => {
    // Insert active Early Bird subscription snapshot for teacher expiring in 30 days
    const { rows: subRows } = await testPool.query(
      `INSERT INTO teacher_subscriptions (
         teacher_id, plan_slug, tier_rank, plan_name_ar, plan_name_en, price_paid,
         currency, billing_cycle, max_students, max_storage_bytes, starts_at, ends_at, source
       ) VALUES (
         $1, 'early-bird', 30, 'الانطلاقة المبكرة القديمة', 'Old Early Bird', 5,
         'OMR', 'TRIAL', 500, 107374182400, now(), now() + interval '30 days', 'EARLY_BIRD_TRIAL'
       ) RETURNING id`,
      [world.teacher.id],
    );
    const subId = subRows[0].id;

    try {
      // Modify catalog plan 'early-bird'
      await testPool.query(
        `UPDATE plans SET name_ar = 'اسم جديد معدل', max_students = 999 WHERE slug = 'early-bird'`,
      );

      // Entitlements must still return snapshotted values, not modified catalog values
      const res = await teacherSession.get('/api/teacher/entitlements');
      expect(res.status).toBe(200);
      expect(res.body.activePlan).toMatchObject({
        slug: 'early-bird',
        nameAr: 'الانطلاقة المبكرة القديمة',
        nameEn: 'Old Early Bird',
        tierRank: 30,
        maxStudents: 500,
        maxStorageBytes: 107374182400,
        source: 'EARLY_BIRD_TRIAL',
        status: 'TRIAL',
      });
      expect(res.body.isLockedOut).toBe(false);
    } finally {
      // Clean up subscription and restore plan
      await testPool.query(`DELETE FROM teacher_subscriptions WHERE id = $1`, [subId]);
      await testPool.query(
        `UPDATE plans SET name_ar = 'الانطلاقة المبكرة', max_students = 500 WHERE slug = 'early-bird'`,
      );
    }
  });

  it('evaluates status as EXPIRED and locks out if usage exceeds Free limits after subscription ends', async () => {
    // Insert expired subscription (ended 5 days ago)
    const { rows: subRows } = await testPool.query(
      `INSERT INTO teacher_subscriptions (
         teacher_id, plan_slug, tier_rank, plan_name_ar, plan_name_en, price_paid,
         currency, billing_cycle, max_students, max_storage_bytes, starts_at, ends_at, source
       ) VALUES (
         $1, 'pro', 10, 'المحترف', 'Pro', 10,
         'OMR', 'MONTHLY', 50, 10737418240, now() - interval '35 days', now() - interval '5 days', 'ADMIN_PAID'
       ) RETURNING id`,
      [world.teacher.id],
    );
    const subId = subRows[0].id;

    try {
      // Teacher currently has 2 students and 0 storage (< 10 students, < 1 GB)
      let res = await teacherSession.get('/api/teacher/entitlements');
      expect(res.status).toBe(200);
      expect(res.body.activePlan.status).toBe('EXPIRED');
      expect(res.body.activePlan.slug).toBe('free');
      expect(res.body.isLockedOut).toBe(false);

      // Temporarily lower Free plan limit to 1 student to simulate usage > Free limit
      await testPool.query(`UPDATE plans SET max_students = 1 WHERE slug = 'free'`);

      res = await teacherSession.get('/api/teacher/entitlements');
      expect(res.status).toBe(200);
      expect(res.body.activePlan.status).toBe('EXPIRED');
      // With 2 students and max_students = 1, isLockedOut must be true
      expect(res.body.isLockedOut).toBe(true);
    } finally {
      await testPool.query(`DELETE FROM teacher_subscriptions WHERE id = $1`, [subId]);
      await testPool.query(`UPDATE plans SET max_students = 10 WHERE slug = 'free'`);
    }
  });

  it('resolves Egypt currency EGP for Egyptian teacher', async () => {
    // Create an Egyptian teacher
    await request(server)
      .post('/api/onboarding/teacher')
      .send({
        email: 'eg-teacher@emtyazapp.com',
        password: 'Passw0rd!123',
        name: 'Mahmoud',
        phoneNumber: '+201012345678',
        subject: 'Math',
        country: 'EG',
      });

    const egSession = (await login(server, 'eg-teacher@emtyazapp.com', 'Passw0rd!123')).session;
    const res = await egSession.get('/api/teacher/entitlements');
    expect(res.status).toBe(200);
    expect(res.body.country).toBe('EG');
    expect(res.body.currency).toBe('EGP');
  });

  it('guarantees public storefront /api/public/teachers/:slug never leaks plan or usage data', async () => {
    // Publish teacher landing page
    await testPool.query(
      `UPDATE "user" SET landing_slug = 'salim-phys', landing_published = true WHERE id = $1`,
      [world.teacher.id],
    );

    const res = await request(server).get('/api/public/teachers/salim-phys');
    expect(res.status).toBe(200);
    expect(res.body.teacher).toBeDefined();
    expect(res.body.teacher.plan).toBeUndefined();
    expect(res.body.teacher.subscription).toBeUndefined();
    expect(res.body.teacher.entitlements).toBeUndefined();
    expect(res.body.teacher.usage).toBeUndefined();
    expect(res.body.teacher.activeStudentCount).toBeUndefined();
    expect(res.body.teacher.usedStorageBytes).toBeUndefined();
  });
});

describe('Google Meet Plan Gating & Monthly Cap (Ticket 03)', () => {
  it('denies automated Google Meet on Free plan with 403 FEATURE_LOCKED while allowing manual links', async () => {
    await entitlementsService.invalidateCache(world.teacher.id);

    const entRes = await teacherSession.get('/api/teacher/entitlements');
    expect(entRes.status).toBe(200);
    expect(entRes.body.activePlan.googleMeetEnabled).toBe(false);
    expect(entRes.body.activePlan.maxMonthlyLiveSessions).toBeNull();
    expect(entRes.body.usage.monthlyGoogleMeetSessionsCount).toBe(0);

    let caught: HttpException | null = null;
    try {
      await entitlementsService.assertCanCreateGoogleMeetSession(world.teacher.id);
    } catch (err) {
      caught = err as HttpException;
    }
    expect(caught).toBeInstanceOf(HttpException);
    expect(caught!.getStatus()).toBe(403);
    expect(caught!.getResponse()).toMatchObject({
      error: 'FEATURE_LOCKED',
      feature: 'GOOGLE_MEET',
    });
    const body = caught!.getResponse() as Record<string, any>;
    expect(Array.isArray(body.upgradeOptions)).toBe(true);
    expect(body).toHaveProperty('customPlanPrompt');

    // Manual meeting link remains allowed on Free plan
    const manualRes = await teacherSession
      .post(`/api/teacher/groups/${world.group1}/live-sessions`)
      .send({
        title: 'Manual Link Session',
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
        startsAt: new Date(Date.now() + 3600_000).toISOString(),
        endsAt: new Date(Date.now() + 7200_000).toISOString(),
      });
    expect(manualRes.status).toBe(201);
    expect(manualRes.body.source).toBe('manual');

    await entitlementsService.invalidateCache(world.teacher.id);
    const entAfter = await teacherSession.get('/api/teacher/entitlements');
    expect(entAfter.body.usage.monthlyGoogleMeetSessionsCount).toBe(0);

    await testPool.query(`DELETE FROM live_sessions WHERE id = $1`, [manualRes.body.id]);
  });

  it('enforces maxMonthlyLiveSessions per UTC calendar month and allows unlimited when null', async () => {
    const { rows: subRows } = await testPool.query(
      `INSERT INTO teacher_subscriptions (
         teacher_id, plan_slug, tier_rank, plan_name_ar, plan_name_en, price_paid,
         currency, billing_cycle, max_students, max_storage_bytes,
         google_meet_enabled, max_monthly_live_sessions,
         starts_at, ends_at, source
       ) VALUES (
         $1, 'pro', 10, 'المحترف', 'Pro', 10,
         'OMR', 'MONTHLY', 50, 10737418240,
         true, 2,
         now(), now() + interval '30 days', 'ADMIN_PAID'
       ) RETURNING id`,
      [world.teacher.id],
    );
    const subId = subRows[0].id;
    const insertedSessionIds: string[] = [];

    const now = new Date();
    const prevMonthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15, 12, 0, 0));
    const currentMonthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 12, 0, 0));

    try {
      // Previous month automated session MUST NOT count toward this month
      const prevRes = await testPool.query(
        `INSERT INTO live_sessions (group_id, teacher_id, title, meeting_url, source, starts_at, ends_at, created_at)
         VALUES ($1, $2, 'Last Month Auto', 'https://meet.google.com/old-meet-123', 'google_calendar', $3, $4, $3)
         RETURNING id`,
        [world.group1, world.teacher.id, prevMonthDate, new Date(prevMonthDate.getTime() + 3600_000)],
      );
      insertedSessionIds.push(prevRes.rows[0].id);

      // Current month manual session MUST NOT count
      const manualRes = await testPool.query(
        `INSERT INTO live_sessions (group_id, teacher_id, title, meeting_url, source, starts_at, ends_at, created_at)
         VALUES ($1, $2, 'This Month Manual', 'https://meet.google.com/man-meet-123', 'manual', $3, $4, $3)
         RETURNING id`,
        [world.group1, world.teacher.id, currentMonthDate, new Date(currentMonthDate.getTime() + 3600_000)],
      );
      insertedSessionIds.push(manualRes.rows[0].id);

      await entitlementsService.invalidateCache(world.teacher.id);
      await expect(
        entitlementsService.assertCanCreateGoogleMeetSession(world.teacher.id),
      ).resolves.toBeUndefined();

      // Add 1st automated session in current UTC month -> count = 1, still allowed
      const s1 = await testPool.query(
        `INSERT INTO live_sessions (group_id, teacher_id, title, meeting_url, source, starts_at, ends_at, created_at)
         VALUES ($1, $2, 'Auto 1', 'https://meet.google.com/aaa-bbbb-ccc', 'google_calendar', $3, $4, $3)
         RETURNING id`,
        [world.group1, world.teacher.id, currentMonthDate, new Date(currentMonthDate.getTime() + 3600_000)],
      );
      insertedSessionIds.push(s1.rows[0].id);

      await entitlementsService.invalidateCache(world.teacher.id);
      await expect(
        entitlementsService.assertCanCreateGoogleMeetSession(world.teacher.id),
      ).resolves.toBeUndefined();

      // Add 2nd automated session in current UTC month -> count = 2, 3rd denied with 403
      const s2 = await testPool.query(
        `INSERT INTO live_sessions (group_id, teacher_id, title, meeting_url, source, starts_at, ends_at, created_at)
         VALUES ($1, $2, 'Auto 2', 'https://meet.google.com/ddd-eeee-fff', 'google_calendar', $3, $4, $3)
         RETURNING id`,
        [world.group1, world.teacher.id, currentMonthDate, new Date(currentMonthDate.getTime() + 3600_000)],
      );
      insertedSessionIds.push(s2.rows[0].id);

      await entitlementsService.invalidateCache(world.teacher.id);
      let caught: HttpException | null = null;
      try {
        await entitlementsService.assertCanCreateGoogleMeetSession(world.teacher.id);
      } catch (err) {
        caught = err as HttpException;
      }
      expect(caught).toBeInstanceOf(HttpException);
      expect(caught!.getStatus()).toBe(403);
      expect(caught!.getResponse()).toMatchObject({
        error: 'PLAN_LIMIT_REACHED',
        limitType: 'GOOGLE_MEET_SESSIONS',
        currentUsage: 2,
        limit: 2,
      });

      // With max_monthly_live_sessions = NULL, unlimited sessions are allowed
      await testPool.query(
        `UPDATE teacher_subscriptions SET max_monthly_live_sessions = NULL WHERE id = $1`,
        [subId],
      );
      await entitlementsService.invalidateCache(world.teacher.id);
      await expect(
        entitlementsService.assertCanCreateGoogleMeetSession(world.teacher.id),
      ).resolves.toBeUndefined();
    } finally {
      if (insertedSessionIds.length > 0) {
        await testPool.query(`DELETE FROM live_sessions WHERE id = ANY($1::uuid[])`, [insertedSessionIds]);
      }
      await testPool.query(`DELETE FROM teacher_subscriptions WHERE id = $1`, [subId]);
      await entitlementsService.invalidateCache(world.teacher.id);
    }
  });

  it('snapshots googleMeetEnabled and maxMonthlyLiveSessions when assigning a subscription and preserves them after catalog edit', async () => {
    const planCreate = await adminSession
      .post('/api/admin/plans')
      .send({
        slug: 'meet-snapshot-test',
        tierRank: 15,
        nameAr: 'خطة اختبار ميت',
        nameEn: 'Meet Snapshot Test',
        googleMeetEnabled: true,
        maxMonthlyLiveSessions: 12,
        isPublic: false,
      });
    expect(planCreate.status).toBe(201);
    const planId = planCreate.body.id;

    let subId: string | null = null;
    try {
      const assignRes = await adminSession
        .post(`/api/admin/teachers/${world.teacher.id}/subscription`)
        .send({
          planId,
          currency: 'OMR',
          billingCycle: 'MONTHLY',
          durationDays: 30,
        });
      expect(assignRes.status).toBe(201);
      subId = assignRes.body.id;

      // Edit catalog plan afterwards
      const patchRes = await adminSession
        .patch(`/api/admin/plans/${planId}`)
        .send({
          googleMeetEnabled: false,
          maxMonthlyLiveSessions: 1,
        });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.googleMeetEnabled).toBe(false);
      expect(patchRes.body.maxMonthlyLiveSessions).toBe(1);

      // Teacher entitlements must still reflect snapshotted values
      const entRes = await teacherSession.get('/api/teacher/entitlements');
      expect(entRes.status).toBe(200);
      expect(entRes.body.activePlan).toMatchObject({
        slug: 'meet-snapshot-test',
        googleMeetEnabled: true,
        maxMonthlyLiveSessions: 12,
      });
    } finally {
      if (subId) {
        await testPool.query(`DELETE FROM teacher_subscriptions WHERE id = $1`, [subId]);
      }
      await testPool.query(`DELETE FROM plans WHERE id = $1`, [planId]);
      await entitlementsService.invalidateCache(world.teacher.id);
    }
  });

  it('does not refund monthly Google Meet quota when a session row is deleted', async () => {
    const { rows: subRows } = await testPool.query(
      `INSERT INTO teacher_subscriptions (
         teacher_id, plan_slug, tier_rank, plan_name_ar, plan_name_en, price_paid,
         currency, billing_cycle, max_students, max_storage_bytes,
         google_meet_enabled, max_monthly_live_sessions,
         starts_at, ends_at, source
       ) VALUES (
         $1, 'pro', 10, 'المحترف', 'Pro', 10,
         'OMR', 'MONTHLY', 50, 10737418240,
         true, 1,
         now(), now() + interval '30 days', 'ADMIN_PAID'
       ) RETURNING id`,
      [world.teacher.id],
    );
    const subId = subRows[0].id;
    let eventId: string | null = null;

    try {
      const now = new Date();
      const sRes = await testPool.query(
        `INSERT INTO live_sessions (group_id, teacher_id, title, meeting_url, source, starts_at, ends_at, created_at)
         VALUES ($1, $2, 'Counted Auto Session', 'https://meet.google.com/del-eted-123', 'google_calendar', $3, $4, $3)
         RETURNING id`,
        [world.group1, world.teacher.id, now, new Date(now.getTime() + 3600_000)],
      );
      const sessionId = sRes.rows[0].id;

      const evRes = await testPool.query(
        `INSERT INTO usage_events (user_id, role, event, entity_id, metadata, created_at)
         VALUES ($1, 'TEACHER', 'teacher.google_meet_session.created', $2, $3::jsonb, $4)
         RETURNING id`,
        [world.teacher.id, sessionId, JSON.stringify({ groupId: world.group1 }), now],
      );
      eventId = evRes.rows[0].id;

      await entitlementsService.invalidateCache(world.teacher.id);
      const entBefore = await teacherSession.get('/api/teacher/entitlements');
      expect(entBefore.status).toBe(200);
      expect(entBefore.body.usage.monthlyGoogleMeetSessionsCount).toBe(1);

      // Delete the live_sessions row -> count and cap enforcement MUST remain 1
      await testPool.query(`DELETE FROM live_sessions WHERE id = $1`, [sessionId]);
      await entitlementsService.invalidateCache(world.teacher.id);

      const entAfter = await teacherSession.get('/api/teacher/entitlements');
      expect(entAfter.status).toBe(200);
      expect(entAfter.body.usage.monthlyGoogleMeetSessionsCount).toBe(1);

      let caught: HttpException | null = null;
      try {
        await entitlementsService.assertCanCreateGoogleMeetSession(world.teacher.id);
      } catch (err) {
        caught = err as HttpException;
      }
      expect(caught).toBeInstanceOf(HttpException);
      expect(caught!.getStatus()).toBe(403);
      expect(caught!.getResponse()).toMatchObject({
        error: 'PLAN_LIMIT_REACHED',
        limitType: 'GOOGLE_MEET_SESSIONS',
        currentUsage: 1,
        limit: 1,
      });
    } finally {
      if (eventId) {
        await testPool.query(`DELETE FROM usage_events WHERE id = $1`, [eventId]);
      }
      await testPool.query(`DELETE FROM teacher_subscriptions WHERE id = $1`, [subId]);
      await entitlementsService.invalidateCache(world.teacher.id);
    }
  });
});
