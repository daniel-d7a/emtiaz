import 'dotenv/config';
import request from 'supertest';
import { of } from 'rxjs';
import {
  ADMIN,
  STUDENT1,
  TEACHER,
  closeApp,
  getApp,
  getUserByEmail,
  login,
  seedWorld,
  testPool,
} from '../../db/test-helpers';
import { auth } from '../../auth/auth';
import { IMPERSONATION_TTL_MS } from '../../auth/impersonation-context';
import { AuditInterceptor } from './audit.interceptor';

jest.setTimeout(120000);

let server: any;
let world: Awaited<ReturnType<typeof seedWorld>>;
let adminId: string;
let teacherId: string;
let studentId: string;

beforeAll(async () => {
  const started = await getApp();
  server = started.server;
  world = await seedWorld();
  adminId = (await getUserByEmail(ADMIN.email)).id;
  teacherId = world.teacher.id;
  studentId = world.s1.id;
});

afterAll(async () => {
  await closeApp();
  await testPool.end();
});

async function waitForAudit(
  action: string,
  actorId: string,
  extraWhere = '',
  extraParams: unknown[] = [],
) {
  for (let i = 0; i < 60; i += 1) {
    const { rows } = await testPool.query(
      `SELECT id, actor_id AS "actorId", action, target_type AS "targetType", target_id AS "targetId",
              endpoint, response_type AS "responseType", metadata
       FROM audit_logs
       WHERE action = $1 AND actor_id = $2 ${extraWhere}
       ORDER BY created_at DESC
       LIMIT 1`,
      [action, actorId, ...extraParams],
    );
    if (rows[0]) return rows[0];
    await new Promise((r) => setTimeout(r, 30));
  }
  return null;
}

function getSetCookies(res: request.Response): string[] {
  const raw = res.headers['set-cookie'];
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [String(raw)];
}

function cookiePair(setCookieHeader: string): string {
  return setCookieHeader.split(';')[0];
}

describe('Teacher Impersonation (Admin)', () => {
  it('happy path: start, use teacher routes, /api/me & /api/me/impersonation, stop & single audit rows', async () => {
    const { session: agent, status } = await login(server, ADMIN.email, ADMIN.password);
    expect(status).toBe(200);

    // Baseline: not impersonating
    const meBefore = await agent.get('/api/me/impersonation');
    expect(meBefore.status).toBe(200);
    expect(meBefore.body).toEqual({ impersonation: null });

    await testPool.query(
      `DELETE FROM audit_logs WHERE action IN ('admin.impersonate.start', 'admin.impersonate.stop')`,
    );

    const startRes = await agent.post(`/api/admin/teachers/${teacherId}/impersonate`);
    expect(startRes.status).toBe(200);
    expect(startRes.body).toMatchObject({
      ok: true,
      teacher: {
        id: teacherId,
        name: TEACHER.name,
        email: TEACHER.email,
      },
      impersonation: {
        adminId,
        adminName: ADMIN.name,
        adminEmail: ADMIN.email,
      },
    });
    expect(typeof startRes.body.impersonation.startedAt).toBe('string');
    expect(typeof startRes.body.impersonation.expiresAt).toBe('string');

    // Verify cookies: session_token set, dont_remember set, session_data cleared
    const startCookies = getSetCookies(startRes);
    expect(startCookies.some((c) => c.includes('session_token='))).toBe(true);
    expect(startCookies.some((c) => c.includes('dont_remember=true.'))).toBe(true);
    expect(
      startCookies.some(
        (c) =>
          c.includes('session_data=') &&
          (c.includes('Expires=Thu, 01 Jan 1970') || c.includes('Max-Age=0')),
      ),
    ).toBe(true);

    // Teacher endpoint works as impersonated teacher
    const coursesRes = await agent.get('/api/teacher/courses');
    expect(coursesRes.status).toBe(200);
    expect(Array.isArray(coursesRes.body)).toBe(true);

    // GET /api/me and GET /api/me/impersonation return impersonator metadata
    const meRes = await agent.get('/api/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.id).toBe(teacherId);
    expect(meRes.body.impersonation).toMatchObject({
      adminId,
      adminName: ADMIN.name,
      adminEmail: ADMIN.email,
    });

    const meImpRes = await agent.get('/api/me/impersonation');
    expect(meImpRes.status).toBe(200);
    expect(meImpRes.body.impersonation).toMatchObject({
      adminId,
      adminName: ADMIN.name,
      adminEmail: ADMIN.email,
    });

    // Verify DB row exists with impersonated_by and impersonator_session_id
    const { rows: impSessions } = await testPool.query(
      `SELECT id, user_id, impersonated_by, impersonator_session_id, created_at, expires_at
       FROM session WHERE impersonated_by = $1`,
      [adminId],
    );
    expect(impSessions.length).toBe(1);
    expect(impSessions[0].user_id).toBe(teacherId);
    expect(impSessions[0].impersonator_session_id).toBeTruthy();

    // Stop impersonation
    const stopRes = await agent.post('/api/admin/impersonation/stop');
    expect(stopRes.status).toBe(200);
    expect(stopRes.body).toEqual({ ok: true });

    const stopCookies = getSetCookies(stopRes);
    expect(stopCookies.some((c) => c.includes('session_token='))).toBe(true);
    expect(
      stopCookies.some(
        (c) =>
          c.includes('dont_remember=') &&
          (c.includes('Expires=Thu, 01 Jan 1970') || c.includes('Max-Age=0')),
      ),
    ).toBe(true);
    expect(
      stopCookies.some(
        (c) =>
          c.includes('session_data=') &&
          (c.includes('Expires=Thu, 01 Jan 1970') || c.includes('Max-Age=0')),
      ),
    ).toBe(true);

    // Impersonation session row deleted
    const { rows: remainingImp } = await testPool.query(
      `SELECT id FROM session WHERE id = $1`,
      [impSessions[0].id],
    );
    expect(remainingImp.length).toBe(0);

    // Admin endpoints work again after restoring admin session
    const adminTeachersRes = await agent.get('/api/admin/teachers');
    expect(adminTeachersRes.status).toBe(200);

    const meAfter = await agent.get('/api/me/impersonation');
    expect(meAfter.status).toBe(200);
    expect(meAfter.body).toEqual({ impersonation: null });

    // Exactly 1 start and 1 stop audit row (no duplicates from AuditInterceptor)
    await new Promise((r) => setTimeout(r, 150));
    const { rows: startAudits } = await testPool.query(
      `SELECT actor_id, target_id, action, endpoint FROM audit_logs WHERE action = 'admin.impersonate.start'`,
    );
    const { rows: stopAudits } = await testPool.query(
      `SELECT actor_id, target_id, action, endpoint FROM audit_logs WHERE action = 'admin.impersonate.stop'`,
    );
    expect(startAudits.length).toBe(1);
    expect(startAudits[0]).toMatchObject({ actor_id: adminId, target_id: teacherId });
    expect(stopAudits.length).toBe(1);
    expect(stopAudits[0]).toMatchObject({ actor_id: adminId, target_id: teacherId });

    // Confirm no raw POST /api/admin/teachers/:teacherId/impersonate or stop auto-audit rows exist
    const { rows: dupAudits } = await testPool.query(
      `SELECT action FROM audit_logs WHERE action LIKE 'POST /api/admin/%impersonat%'`,
    );
    expect(dupAudits.length).toBe(0);
  });

  it('prevents 2h impersonation TTL from being extended to 30d and enforces hard createdAt + 2h cap', async () => {
    const { session: agent } = await login(server, ADMIN.email, ADMIN.password);
    const startRes = await agent.post(`/api/admin/teachers/${teacherId}/impersonate`);
    expect(startRes.status).toBe(200);

    const startCookies = getSetCookies(startRes);
    const sessionTokenCookie = startCookies.find((c) => c.includes('session_token='))!;
    expect(sessionTokenCookie).toBeTruthy();

    const { rows: initialRows } = await testPool.query(
      `SELECT id, created_at, expires_at FROM session WHERE impersonated_by = $1 ORDER BY created_at DESC LIMIT 1`,
      [adminId],
    );
    const impRow = initialRows[0];
    const createdAtMs = new Date(impRow.created_at).getTime();
    const initialExpiresMs = new Date(impRow.expires_at).getTime();
    expect(initialExpiresMs - createdAtMs).toBeLessThanOrEqual(IMPERSONATION_TTL_MS + 5000);
    expect(initialExpiresMs - createdAtMs).toBeGreaterThan(IMPERSONATION_TTL_MS - 60_000);

    // 1. Normal GET /api/auth/get-session (without disableRefresh query param)
    const gs1 = await agent.get('/api/auth/get-session');
    expect(gs1.status).toBe(200);
    expect(gs1.body?.session?.impersonatedBy).toBe(adminId);

    // 2. GET /api/auth/get-session?disableRefresh=false stripping dont_remember cookie
    const gs2 = await request(server)
      .get('/api/auth/get-session?disableRefresh=false')
      .set('Cookie', cookiePair(sessionTokenCookie));
    expect(gs2.status).toBe(200);

    // 3. Direct Better Auth call without disableRefresh or dont_remember (hits databaseHooks.session.update.before!)
    await auth.api.getSession({
      headers: new Headers({ cookie: cookiePair(sessionTokenCookie) }),
    });

    const { rows: afterRows } = await testPool.query(
      `SELECT created_at, expires_at FROM session WHERE id = $1`,
      [impRow.id],
    );
    const afterExpiresMs = new Date(afterRows[0].expires_at).getTime();
    expect(afterExpiresMs).toBeLessThanOrEqual(createdAtMs + IMPERSONATION_TTL_MS + 5000);

    // 4. Backdate created_at by 3 hours (even while expires_at is still in the future!) -> 403 + deleted
    await testPool.query(
      `UPDATE session SET created_at = now() - interval '3 hours', expires_at = now() + interval '1 hour' WHERE id = $1`,
      [impRow.id],
    );
    const expiredRes = await agent.get('/api/teacher/courses');
    expect(expiredRes.status).toBe(403);

    const { rows: deletedCheck } = await testPool.query(
      `SELECT id FROM session WHERE id = $1`,
      [impRow.id],
    );
    expect(deletedCheck.length).toBe(0);
  });

  it('enforces strict /api/auth/* allowlist while impersonating and attributes sign-out to impersonator', async () => {
    const { session: agent } = await login(server, ADMIN.email, ADMIN.password);
    const startRes = await agent.post(`/api/admin/teachers/${teacherId}/impersonate`);
    expect(startRes.status).toBe(200);

    // Allowed: GET /api/auth/get-session
    const getSessionRes = await agent.get('/api/auth/get-session');
    expect(getSessionRes.status).toBe(200);

    // Blocked GET endpoints (sensitive reads / state-changing GET callbacks)
    const listSessionsRes = await agent.get('/api/auth/list-sessions');
    expect(listSessionsRes.status).toBe(403);
    expect(listSessionsRes.body.message).toBe('Action not allowed while impersonating');

    const listAccountsRes = await agent.get('/api/auth/list-accounts');
    expect(listAccountsRes.status).toBe(403);
    expect(listAccountsRes.body.message).toBe('Action not allowed while impersonating');

    const verifyEmailRes = await agent.get('/api/auth/verify-email?token=fake-token');
    expect(verifyEmailRes.status).toBe(403);
    expect(verifyEmailRes.body.message).toBe('Action not allowed while impersonating');

    const changePwRes = await agent.post('/api/auth/change-password').send({
      currentPassword: TEACHER.password,
      newPassword: 'NewPassword!999',
    });
    expect(changePwRes.status).toBe(403);
    expect(changePwRes.body.message).toBe('Action not allowed while impersonating');

    const updateUserRes = await agent
      .post('/api/auth/update-user')
      .send({ name: 'Hijacked Name' });
    expect(updateUserRes.status).toBe(403);
    expect(updateUserRes.body.message).toBe('Action not allowed while impersonating');

    const revokeRes = await agent.post('/api/auth/revoke-sessions').send({});
    expect(revokeRes.status).toBe(403);

    // Sign-out remains allowed and is attributed to impersonator
    await testPool.query(`DELETE FROM audit_logs WHERE action = 'auth.logout'`);
    const signOutRes = await agent.post('/api/auth/sign-out').send({});
    expect(signOutRes.status).toBe(200);

    const logoutAudit = await waitForAudit('auth.logout', adminId);
    expect(logoutAudit).toBeTruthy();
    expect(logoutAudit.actorId).toBe(adminId);
    expect(logoutAudit.targetId).toBe(teacherId);
    expect(logoutAudit.metadata).toMatchObject({
      impersonatedUserId: teacherId,
      impersonatedUserRole: 'TEACHER',
    });
  });

  it('attributes both AuditInterceptor writes and direct service-level this.admin.audit() writes to admin and prevents body spoofing', async () => {
    const { session: agent } = await login(server, ADMIN.email, ADMIN.password);
    const startRes = await agent.post(`/api/admin/teachers/${teacherId}/impersonate`);
    expect(startRes.status).toBe(200);

    await testPool.query(
      `DELETE FROM audit_logs WHERE action IN ('lesson.create', 'POST /api/teacher/courses/:courseId/modules')`,
    );

    // 1. Route audited via AuditInterceptor (with spoofed body fields)
    const modRes = await agent
      .post(`/api/teacher/courses/${world.courseId}/modules`)
      .send({
        title: 'Impersonated Unit',
        impersonatedUserId: 'spoofed-id',
        impersonatedUserRole: 'ADMIN',
      });
    expect(modRes.status).toBe(201);

    const interceptorAudit = await waitForAudit(
      'POST /api/teacher/courses/:courseId/modules',
      adminId,
    );
    expect(interceptorAudit).toBeTruthy();
    expect(interceptorAudit.actorId).toBe(adminId);
    expect(interceptorAudit.metadata).toMatchObject({
      impersonatedUserId: teacherId,
      impersonatedUserRole: 'TEACHER',
    });

    // 2. Direct service-level this.admin.audit(user.id, 'lesson.create', ...) via AsyncLocalStorage
    const lessonRes = await agent
      .post(`/api/teacher/modules/${world.moduleId}/lessons`)
      .send({ title: 'Impersonated Lesson', content: 'notes' });
    expect(lessonRes.status).toBe(201);

    const serviceAudit = await waitForAudit('lesson.create', adminId);
    expect(serviceAudit).toBeTruthy();
    expect(serviceAudit.actorId).toBe(adminId);
    expect(serviceAudit.metadata).toMatchObject({
      impersonatedUserId: teacherId,
      impersonatedUserRole: 'TEACHER',
    });

    // 3. Direct unit check on AuditInterceptor with @AuditAction spreading bodyFields:
    //    impersonatedUserId & impersonatedUserRole spread LAST cannot be overwritten by req.body.
    const auditMock = jest.fn().mockResolvedValue(undefined);
    const interceptor = new AuditInterceptor({ audit: auditMock } as any);
    const handler = function testHandler() {};
    Reflect.defineMetadata(
      'audit_action',
      { action: 'teacher.update', targetType: 'user', targetIdParam: 'id' },
      handler,
    );
    const mockCtx: any = {
      getHandler: () => handler,
      getClass: () => class {},
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'PATCH',
          path: '/api/teacher/test',
          route: { path: '/api/teacher/test' },
          params: { id: teacherId },
          query: {},
          body: {
            name: 'Valid',
            impersonatedUserId: 'spoofed-attacker',
            impersonatedUserRole: 'ADMIN',
          },
          user: { id: teacherId, role: 'TEACHER', isActive: true },
          impersonator: { id: adminId, name: ADMIN.name, email: ADMIN.email },
        }),
        getResponse: () => ({ statusCode: 200 }),
      }),
    };
    await new Promise<void>((resolve) => {
      interceptor.intercept(mockCtx, { handle: () => of({ ok: true }) }).subscribe({
        complete: () => resolve(),
      });
    });
    expect(auditMock).toHaveBeenCalledWith(
      adminId,
      'teacher.update',
      'user',
      teacherId,
      expect.objectContaining({
        impersonatedUserId: teacherId,
        impersonatedUserRole: 'TEACHER',
      }),
      expect.objectContaining({ responseType: 'success' }),
    );

    await agent.post('/api/admin/impersonation/stop');
  });

  it('bypasses target teacher mustChangePassword, blocks /api/me/change-password, and makes /api/me/changelog-seen a no-op', async () => {
    await testPool.query(
      `UPDATE "user" SET must_change_password = true, last_seen_changelog_id = 'v1.0.0' WHERE id = $1`,
      [teacherId],
    );
    try {
      const { session: agent } = await login(server, ADMIN.email, ADMIN.password);
      const startRes = await agent.post(`/api/admin/teachers/${teacherId}/impersonate`);
      expect(startRes.status).toBe(200);

      // Teacher with mustChangePassword=true is accessible while impersonating
      const coursesRes = await agent.get('/api/teacher/courses');
      expect(coursesRes.status).toBe(200);

      // POST /api/me/change-password rejected with 403
      const pwRes = await agent.post('/api/me/change-password').send({
        currentPassword: TEACHER.password,
        newPassword: 'NewPassword!123',
      });
      expect(pwRes.status).toBe(403);
      expect(pwRes.body.message).toBe('Cannot change password while impersonating');

      // PATCH /api/me/changelog-seen returns 200 without writing to DB
      const clRes = await agent
        .patch('/api/me/changelog-seen')
        .send({ lastSeenChangelogId: 'v9.9.9' });
      expect(clRes.status).toBe(200);
      expect(clRes.body).toEqual({ ok: true, lastSeenChangelogId: 'v9.9.9' });

      const { rows } = await testPool.query(
        `SELECT last_seen_changelog_id FROM "user" WHERE id = $1`,
        [teacherId],
      );
      expect(rows[0].last_seen_changelog_id).toBe('v1.0.0');

      await agent.post('/api/admin/impersonation/stop');
    } finally {
      await testPool.query(`UPDATE "user" SET must_change_password = false WHERE id = $1`, [
        teacherId,
      ]);
    }
  });

  it('revokes impersonated_by sessions on admin password reset, suspend, and mustChangePassword=true without allowing stop resurrection', async () => {
    const admin2Email = 'admin2-imp@emtyazapp.com';
    const admin2Password = 'Passw0rd!123';
    await request(server).post('/api/auth/sign-up/email').send({
      email: admin2Email,
      password: admin2Password,
      name: 'Second Admin',
      role: 'ADMIN',
      phoneNumber: '+96890009911',
    });
    const admin2 = await getUserByEmail(admin2Email);

    const { session: primaryAdmin } = await login(server, ADMIN.email, ADMIN.password);

    // 1. Admin password reset deletes impersonated_by sessions & prevents stop resurrection
    const { session: admin2Agent1 } = await login(server, admin2Email, admin2Password);
    const imp1 = await admin2Agent1.post(`/api/admin/teachers/${teacherId}/impersonate`);
    expect(imp1.status).toBe(200);

    const resetRes = await primaryAdmin
      .post(`/api/admin/users/${admin2.id}/reset-password`)
      .send({ password: 'ResetPass!123' });
    expect(resetRes.status).toBe(201);

    const { rows: afterResetSessions } = await testPool.query(
      `SELECT id FROM session WHERE user_id = $1 OR impersonated_by = $1`,
      [admin2.id],
    );
    expect(afterResetSessions.length).toBe(0);

    expect((await admin2Agent1.get('/api/teacher/courses')).status).toBe(403);
    expect((await admin2Agent1.post('/api/admin/impersonation/stop')).status).toBe(403);

    // Re-enable admin2 for next checks
    await testPool.query(`UPDATE "user" SET must_change_password = false WHERE id = $1`, [
      admin2.id,
    ]);

    // 2. Setting must_change_password = true on admin mid-session immediately invalidates & deletes session
    const { session: admin2Agent2 } = await login(server, admin2Email, 'ResetPass!123');
    expect(
      (await admin2Agent2.post(`/api/admin/teachers/${teacherId}/impersonate`)).status,
    ).toBe(200);

    await testPool.query(`UPDATE "user" SET must_change_password = true WHERE id = $1`, [
      admin2.id,
    ]);
    const mustChangeFail = await admin2Agent2.get('/api/teacher/courses');
    expect(mustChangeFail.status).toBe(403);
    const clearedCookies = getSetCookies(mustChangeFail);
    expect(clearedCookies.some((c) => c.includes('session_token='))).toBe(true);
    expect(clearedCookies.some((c) => c.includes('dont_remember='))).toBe(true);

    const { rows: afterMustChange } = await testPool.query(
      `SELECT id FROM session WHERE impersonated_by = $1`,
      [admin2.id],
    );
    expect(afterMustChange.length).toBe(0);

    // 3. Suspending admin mid-session immediately invalidates & deletes impersonation sessions
    await testPool.query(`UPDATE "user" SET must_change_password = false WHERE id = $1`, [
      admin2.id,
    ]);
    const { session: admin2Agent3 } = await login(server, admin2Email, 'ResetPass!123');
    expect(
      (await admin2Agent3.post(`/api/admin/teachers/${teacherId}/impersonate`)).status,
    ).toBe(200);

    const suspendRes = await primaryAdmin
      .patch(`/api/admin/users/${admin2.id}/status`)
      .send({ isActive: false });
    expect(suspendRes.status).toBe(200);

    const { rows: afterSuspend } = await testPool.query(
      `SELECT id FROM session WHERE impersonated_by = $1`,
      [admin2.id],
    );
    expect(afterSuspend.length).toBe(0);
    expect((await admin2Agent3.get('/api/teacher/courses')).status).toBe(403);
    expect((await admin2Agent3.post('/api/admin/impersonation/stop')).status).toBe(403);

    // 3b. Soft-deleting admin mid-session immediately deletes impersonated_by sessions
    await testPool.query(`UPDATE "user" SET is_active = true WHERE id = $1`, [admin2.id]);
    const { session: admin2Agent4 } = await login(server, admin2Email, 'ResetPass!123');
    expect(
      (await admin2Agent4.post(`/api/admin/teachers/${teacherId}/impersonate`)).status,
    ).toBe(200);
    const deleteRes = await primaryAdmin.delete(`/api/admin/users/${admin2.id}`);
    expect(deleteRes.status).toBe(200);
    const { rows: afterDelete } = await testPool.query(
      `SELECT id FROM session WHERE impersonated_by = $1`,
      [admin2.id],
    );
    expect(afterDelete.length).toBe(0);
    expect((await admin2Agent4.get('/api/teacher/courses')).status).toBe(403);
    expect((await admin2Agent4.post('/api/admin/impersonation/stop')).status).toBe(403);

    // 4. Suspending the teacher mid-session keeps GET /api/me/impersonation and stop callable so UI can exit cleanly
    const { session: adminExitAgent } = await login(server, ADMIN.email, ADMIN.password);
    expect(
      (await adminExitAgent.post(`/api/admin/teachers/${teacherId}/impersonate`)).status,
    ).toBe(200);
    await testPool.query(`UPDATE "user" SET is_active = false WHERE id = $1`, [teacherId]);
    try {
      expect((await adminExitAgent.get('/api/teacher/courses')).status).toBe(403);
      const meImpWhileSuspended = await adminExitAgent.get('/api/me/impersonation');
      expect(meImpWhileSuspended.status).toBe(200);
      expect(meImpWhileSuspended.body.impersonation).toMatchObject({
        adminId,
        adminName: ADMIN.name,
        adminEmail: ADMIN.email,
      });
      const exitRes = await adminExitAgent.post('/api/admin/impersonation/stop');
      expect(exitRes.status).toBe(200);
      expect((await adminExitAgent.get('/api/admin/teachers')).status).toBe(200);
    } finally {
      await testPool.query(`UPDATE "user" SET is_active = true WHERE id = $1`, [teacherId]);
    }
  });

  it('revokes impersonation sessions on self-service password change, Better Auth session revocation, and mid-session teachers permission revocation', async () => {
    const admin3Email = 'admin3-imp@emtyazapp.com';
    const admin3Password1 = 'Passw0rd!123';
    const admin3Password2 = 'Passw0rd!456';
    await request(server).post('/api/auth/sign-up/email').send({
      email: admin3Email,
      password: admin3Password1,
      name: 'Third Admin',
      role: 'ADMIN',
      phoneNumber: '+96890009955',
    });
    const admin3 = await getUserByEmail(admin3Email);
    const { session: primaryAdmin } = await login(server, ADMIN.email, ADMIN.password);

    // 1. Better Auth session revocation (/api/auth/revoke-sessions) deletes linked impersonation sessions via databaseHooks.session.delete.after
    const { session: impBrowser1 } = await login(server, admin3Email, admin3Password1);
    const { session: adminBrowser2 } = await login(server, admin3Email, admin3Password1);
    expect(
      (await impBrowser1.post(`/api/admin/teachers/${teacherId}/impersonate`)).status,
    ).toBe(200);

    const revokeAllRes = await adminBrowser2.post('/api/auth/revoke-sessions').send({});
    expect(revokeAllRes.status).toBe(200);

    const { rows: afterRevokeAll } = await testPool.query(
      `SELECT id FROM session WHERE impersonated_by = $1`,
      [admin3.id],
    );
    expect(afterRevokeAll.length).toBe(0);
    expect((await impBrowser1.get('/api/teacher/courses')).status).toBe(403);
    expect((await impBrowser1.post('/api/admin/impersonation/stop')).status).toBe(403);

    // 2. Self-service password change (POST /api/me/change-password) revokes impersonated_by sessions and prevents stop resurrection
    const { session: impBrowser2 } = await login(server, admin3Email, admin3Password1);
    const { session: adminBrowser3 } = await login(server, admin3Email, admin3Password1);
    expect(
      (await impBrowser2.post(`/api/admin/teachers/${teacherId}/impersonate`)).status,
    ).toBe(200);

    const selfChangePwRes = await adminBrowser3.post('/api/me/change-password').send({
      currentPassword: admin3Password1,
      newPassword: admin3Password2,
    });
    expect(selfChangePwRes.status).toBe(201);

    const { rows: afterSelfChangePw } = await testPool.query(
      `SELECT id FROM session WHERE impersonated_by = $1`,
      [admin3.id],
    );
    expect(afterSelfChangePw.length).toBe(0);
    expect((await impBrowser2.get('/api/teacher/courses')).status).toBe(403);
    expect((await impBrowser2.post('/api/admin/impersonation/stop')).status).toBe(403);

    // 3. Mid-session 'teachers' permission revocation via role update & role reassignment immediately terminates impersonation
    const teachersRoleRes = await primaryAdmin
      .post('/api/admin/roles')
      .send({ name: 'Teachers Manager', permissions: ['overview', 'teachers'] });
    expect(teachersRoleRes.status).toBe(201);
    const teachersRoleId = teachersRoleRes.body.id as string;

    const overviewRoleRes = await primaryAdmin
      .post('/api/admin/roles')
      .send({ name: 'Overview Reader', permissions: ['overview'] });
    expect(overviewRoleRes.status).toBe(201);
    const overviewRoleId = overviewRoleRes.body.id as string;

    expect(
      (
        await primaryAdmin
          .patch(`/api/admin/admins/${admin3.id}/role`)
          .send({ roleId: teachersRoleId })
      ).status,
    ).toBe(200);

    const { session: impBrowser3 } = await login(server, admin3Email, admin3Password2);
    expect(
      (await impBrowser3.post(`/api/admin/teachers/${teacherId}/impersonate`)).status,
    ).toBe(200);
    expect((await impBrowser3.get('/api/teacher/courses')).status).toBe(200);

    // 3a. Super-admin removes 'teachers' from the role mid-session
    expect(
      (
        await primaryAdmin
          .patch(`/api/admin/roles/${teachersRoleId}`)
          .send({ permissions: ['overview'] })
      ).status,
    ).toBe(200);

    const revokedPermRes = await impBrowser3.get('/api/teacher/courses');
    expect(revokedPermRes.status).toBe(403);
    const clearedCookies = getSetCookies(revokedPermRes);
    expect(clearedCookies.some((c) => c.includes('session_token='))).toBe(true);
    expect(clearedCookies.some((c) => c.includes('dont_remember='))).toBe(true);
    const { rows: afterRolePatch } = await testPool.query(
      `SELECT id FROM session WHERE impersonated_by = $1`,
      [admin3.id],
    );
    expect(afterRolePatch.length).toBe(0);
    expect((await impBrowser3.post('/api/admin/impersonation/stop')).status).toBe(403);

    // 3b. Re-grant 'teachers', start impersonation again, then reassign admin to overview-only role
    expect(
      (
        await primaryAdmin
          .patch(`/api/admin/roles/${teachersRoleId}`)
          .send({ permissions: ['overview', 'teachers'] })
      ).status,
    ).toBe(200);
    const { session: impBrowser4 } = await login(server, admin3Email, admin3Password2);
    expect(
      (await impBrowser4.post(`/api/admin/teachers/${teacherId}/impersonate`)).status,
    ).toBe(200);

    expect(
      (
        await primaryAdmin
          .patch(`/api/admin/admins/${admin3.id}/role`)
          .send({ roleId: overviewRoleId })
      ).status,
    ).toBe(200);

    expect((await impBrowser4.post('/api/admin/impersonation/stop')).status).toBe(403);
    const { rows: afterReassign } = await testPool.query(
      `SELECT id FROM session WHERE impersonated_by = $1`,
      [admin3.id],
    );
    expect(afterReassign.length).toBe(0);
  });

  it('enforces authorization and edge cases (permissions, roles, suspended/deleted targets, nested impersonation, stop when not impersonating)', async () => {
    const { session: adminAgent } = await login(server, ADMIN.email, ADMIN.password);
    const { session: teacherAgent } = await login(server, TEACHER.email, TEACHER.password);
    const { session: studentAgent } = await login(server, STUDENT1.email, STUDENT1.password);

    // Non-admin rejected (403)
    expect(
      (await teacherAgent.post(`/api/admin/teachers/${teacherId}/impersonate`)).status,
    ).toBe(403);
    expect(
      (await studentAgent.post(`/api/admin/teachers/${teacherId}/impersonate`)).status,
    ).toBe(403);

    // Calling stop when not impersonating -> 403
    expect((await adminAgent.post('/api/admin/impersonation/stop')).status).toBe(403);
    expect((await teacherAgent.post('/api/admin/impersonation/stop')).status).toBe(403);

    // Admin lacking 'teachers' permission -> 403
    const restrictedEmail = 'restricted-admin@emtyazapp.com';
    await request(server).post('/api/auth/sign-up/email').send({
      email: restrictedEmail,
      password: 'Passw0rd!123',
      name: 'Restricted Admin',
      role: 'ADMIN',
      phoneNumber: '+96890009922',
    });
    const restrictedAdmin = await getUserByEmail(restrictedEmail);
    const { rows: roleRows } = await testPool.query(
      `INSERT INTO admin_roles (name, permissions) VALUES ('Overview Only', '["overview"]'::jsonb) RETURNING id`,
    );
    await testPool.query(`UPDATE "user" SET admin_role_id = $1 WHERE id = $2`, [
      roleRows[0].id,
      restrictedAdmin.id,
    ]);
    const { session: restrictedAgent } = await login(server, restrictedEmail, 'Passw0rd!123');
    expect(
      (await restrictedAgent.post(`/api/admin/teachers/${teacherId}/impersonate`)).status,
    ).toBe(403);

    // Impersonating non-teacher (admin, student, parent) -> 400
    const parentEmail = 'p-imp@parent.om';
    await request(server).post('/api/onboarding/parent').send({
      email: parentEmail,
      password: 'Passw0rd!123',
      name: 'Parent User',
      phoneNumber: '+96890009944',
    });
    const parent = await getUserByEmail(parentEmail);

    expect(
      (await adminAgent.post(`/api/admin/teachers/${adminId}/impersonate`)).status,
    ).toBe(400);
    expect(
      (await adminAgent.post(`/api/admin/teachers/${studentId}/impersonate`)).status,
    ).toBe(400);
    expect(
      (await adminAgent.post(`/api/admin/teachers/${parent.id}/impersonate`)).status,
    ).toBe(400);

    // Missing teacher -> 404
    expect(
      (await adminAgent.post('/api/admin/teachers/non-existent-teacher/impersonate')).status,
    ).toBe(404);

    // Create a second teacher for suspended, soft-deleted, and nested tests
    const t2Email = 't2-imp@teacher.om';
    await request(server).post('/api/onboarding/teacher').send({
      email: t2Email,
      password: 'Passw0rd!123',
      name: 'Second Teacher',
      phoneNumber: '+96890009933',
      subject: 'Math',
    });
    const t2 = await getUserByEmail(t2Email);

    // Suspended teacher -> 400
    await testPool.query(`UPDATE "user" SET is_active = false WHERE id = $1`, [t2.id]);
    expect((await adminAgent.post(`/api/admin/teachers/${t2.id}/impersonate`)).status).toBe(
      400,
    );

    // Soft-deleted teacher -> 404
    await testPool.query(
      `UPDATE "user" SET deleted_at = now(), is_active = false WHERE id = $1`,
      [t2.id],
    );
    expect((await adminAgent.post(`/api/admin/teachers/${t2.id}/impersonate`)).status).toBe(
      404,
    );

    // Restore t2 and test nested/chained impersonation -> 403
    await testPool.query(
      `UPDATE "user" SET deleted_at = null, is_active = true WHERE id = $1`,
      [t2.id],
    );
    expect(
      (await adminAgent.post(`/api/admin/teachers/${teacherId}/impersonate`)).status,
    ).toBe(200);
    expect((await adminAgent.post(`/api/admin/teachers/${t2.id}/impersonate`)).status).toBe(
      403,
    );
    expect((await adminAgent.post('/api/admin/impersonation/stop')).status).toBe(200);
  });
});
