import 'dotenv/config';
import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { config } from '../../config/env';
import { closeApp, getApp, getUserByEmail, seedWorld, testPool } from '../../db/test-helpers';
import { StorageService } from '../storage/storage.service';

jest.setTimeout(90000);

const VALID_MCP_KEY = randomBytes(32).toString('hex');

async function pollAuditRow(actorId: string, action: string, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { rows } = await testPool.query(
      `SELECT actor_id, action, metadata FROM audit_logs WHERE actor_id = $1 AND action = $2 ORDER BY created_at DESC LIMIT 1`,
      [actorId, action],
    );
    if (rows.length > 0) return rows;
    await new Promise((r) => setTimeout(r, 25));
  }
  const { rows } = await testPool.query(
    `SELECT actor_id, action, metadata FROM audit_logs WHERE actor_id = $1 AND action = $2 ORDER BY created_at DESC LIMIT 1`,
    [actorId, action],
  );
  return rows;
}

describe('Admin MCP & Teacher Claim Account', () => {
  let server: any;
  let world: Awaited<ReturnType<typeof seedWorld>>;
  const originalEnv = { ...process.env };

  beforeAll(async () => {
    const app = await getApp();
    server = app.server;
    world = await seedWorld();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    config.reload(process.env);
  });

  afterAll(async () => {
    await closeApp();
    await testPool.end();
  });

  function setMcpKey(key?: string) {
    const nextEnv = { ...originalEnv };
    if (key === undefined) {
      delete nextEnv.ADMIN_MCP_API_KEY;
    } else {
      nextEnv.ADMIN_MCP_API_KEY = key;
    }
    config.reload(nextEnv);
  }

  it('fails closed with 401 when ADMIN_MCP_API_KEY is unset, missing, or wrong', async () => {
    setMcpKey(undefined);
    const unsetRes = await request(server)
      .get('/api/admin/mcp/teachers')
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY);
    expect(unsetRes.status).toBe(401);

    setMcpKey(VALID_MCP_KEY);

    const missingHeader = await request(server).get('/api/admin/mcp/teachers');
    expect(missingHeader.status).toBe(401);

    const wrongKey = await request(server)
      .get('/api/admin/mcp/teachers')
      .set('X-Admin-Mcp-Key', '0'.repeat(64));
    expect(wrongKey.status).toBe(401);

    const validRes = await request(server)
      .get('/api/admin/mcp/teachers')
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY);
    expect(validRes.status).toBe(200);
    expect(Array.isArray(validRes.body.teachers)).toBe(true);
    expect(validRes.body.teachers.some((t: any) => t.id === world.teacher.id)).toBe(true);
  });

  it('provisions a teacher, writes redacted audit logs, revokes prior claim links, and manages courses/groups/exams/enrollments', async () => {
    setMcpKey(VALID_MCP_KEY);
    const adminUser = await getUserByEmail(world.admin.email);

    // 1. Create teacher + profile (include password to verify audit redaction)
    const createRes = await request(server)
      .post('/api/admin/mcp/teachers')
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY)
      .send({
        name: 'أ. خالد المعمري',
        phoneNumber: '+96895550101',
        email: 'khalid.mcp@teacher.om',
        country: 'OM',
        courseFocus: 'ACADEMIC',
        subject: 'Physics',
        slug: 'khalid-physics',
        bio: 'معلم فيزياء للصف العاشر والحادي عشر',
        password: 'InitialSecretPassword!99',
      });

    expect(createRes.status).toBe(201);
    const teacherId = createRes.body.teacher.id as string;
    expect(createRes.body.teacher.landingSlug).toBe('khalid-physics');
    expect(createRes.body.teacher.mustChangePassword).toBe(true);
    expect(createRes.body.claimUrl).toContain('/claim-account?token=');

    const firstToken = new URL(createRes.body.claimUrl).searchParams.get('token')!;
    expect(firstToken).toMatch(/^[a-f0-9]{64}$/);

    // Token is stored hashed, never plaintext
    const { rows: tokenRows1 } = await testPool.query(
      `SELECT token_hash, created_by_admin_id, used_at FROM teacher_claim_tokens WHERE user_id = $1`,
      [teacherId],
    );
    expect(tokenRows1).toHaveLength(1);
    expect(tokenRows1[0].token_hash).toBe(
      createHash('sha256').update(firstToken, 'utf8').digest('hex'),
    );
    expect(tokenRows1[0].created_by_admin_id).toBe(adminUser.id);
    expect(tokenRows1[0].used_at).toBeNull();

    // Audit log was written with actor = admin and redacted password
    const auditRows = await pollAuditRow(adminUser.id, 'mcp.teacher.create');
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0].metadata.password).toBe('[redacted]');

    // 2. Generate a fresh login link -> revokes prior unused token
    const linkRes = await request(server)
      .post(`/api/admin/mcp/teachers/${teacherId}/login-link`)
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY)
      .send({});
    expect(linkRes.status).toBe(201);
    const secondToken = new URL(linkRes.body.claimUrl).searchParams.get('token')!;
    expect(secondToken).not.toBe(firstToken);

    const { rows: tokenRows2 } = await testPool.query(
      `SELECT token_hash FROM teacher_claim_tokens WHERE user_id = $1 AND used_at IS NULL`,
      [teacherId],
    );
    expect(tokenRows2).toHaveLength(1);
    expect(tokenRows2[0].token_hash).toBe(
      createHash('sha256').update(secondToken, 'utf8').digest('hex'),
    );

    // Old token no longer works
    const oldClaimRes = await request(server)
      .post('/api/onboarding/claim-account')
      .send({ token: firstToken });
    expect(oldClaimRes.status).toBe(401);

    // 3. Publish teacher page
    const pubRes = await request(server)
      .patch(`/api/admin/mcp/teachers/${teacherId}/publish`)
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY)
      .send({ published: true, bio: 'نبذة محدثة للمعلم خالد' });
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.teacher.landingPublished).toBe(true);
    expect(pubRes.body.publicUrl).toContain('/t/khalid-physics');

    // 4. Create course + modules + lessons in one transaction
    const courseRes = await request(server)
      .post(`/api/admin/mcp/teachers/${teacherId}/courses`)
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY)
      .send({
        title: 'فيزياء الصف العاشر',
        description: 'شرح شامل لمنهج الفيزياء',
        courseType: 'ACADEMIC',
        gradeId: world.gradeId,
        modules: [
          {
            title: 'الوحدة الأولى: الحركة',
            lessons: [
              { title: 'السرعة والتسارع', content: 'ملاحظات الدرس الأول' },
              { title: 'قوانين نيوتن', content: 'ملاحظات الدرس الثاني' },
            ],
          },
        ],
      });
    expect(courseRes.status).toBe(201);
    const courseId = courseRes.body.course.id;
    const lessonId = courseRes.body.modules[0].lessons[0].id;
    expect(courseRes.body.modules).toHaveLength(1);
    expect(courseRes.body.modules[0].lessons).toHaveLength(2);

    // 5. Create group with joinCode + WhatsApp invite URL
    const groupRes = await request(server)
      .post(`/api/admin/mcp/teachers/${teacherId}/groups`)
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY)
      .send({
        courseId,
        name: 'المجموعة المسائية',
        days: 'الأحد، الثلاثاء',
        time: '5:00 PM',
        requiresEntryCode: false,
      });
    expect(groupRes.status).toBe(201);
    const groupId = groupRes.body.group.id;
    expect(groupRes.body.joinCode).toMatch(/^OM/);
    expect(groupRes.body.whatsappInviteUrl).toContain('https://wa.me/?text=');

    // 6. Quiz image presign: rejects foreign course & non-image, issues scoped key for owner
    const foreignCourseImgRes = await request(server)
      .post(`/api/admin/mcp/teachers/${teacherId}/quiz-image`)
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY)
      .send({
        courseId: world.courseId,
        fileName: 'doc.png',
        mimeType: 'image/png',
        fileSizeBytes: 1024,
      });
    expect(foreignCourseImgRes.status).toBe(403);

    const badMimeRes = await request(server)
      .post(`/api/admin/mcp/teachers/${teacherId}/quiz-image`)
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY)
      .send({
        courseId,
        fileName: 'bad.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 1024,
      });
    expect(badMimeRes.status).toBe(400);

    const presignSpy = jest
      .spyOn(StorageService.prototype, 'presignedPut')
      .mockResolvedValue('https://r2.example/presigned-put');
    let quizImageKey: string;
    try {
      const imgRes = await request(server)
        .post(`/api/admin/mcp/teachers/${teacherId}/quiz-image`)
        .set('X-Admin-Mcp-Key', VALID_MCP_KEY)
        .send({
          courseId,
          fileName: 'section-a.png',
          mimeType: 'image/png',
          fileSizeBytes: 2048,
        });
      expect(imgRes.status).toBe(201);
      expect(imgRes.body.uploadUrl).toBe('https://r2.example/presigned-put');
      expect(imgRes.body.objectKey).toMatch(new RegExp(`^courses/${courseId}/quiz/`));
      quizImageKey = imgRes.body.objectKey;
    } finally {
      presignSpy.mockRestore();
    }

    // 7. Create exam with MCQ + TRUE_FALSE questions and saveToBank: true
    const examRes = await request(server)
      .post(`/api/admin/mcp/teachers/${teacherId}/exams`)
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY)
      .send({
        title: 'اختبار الحركة',
        targetType: 'lesson',
        targetId: lessonId,
        saveToBank: true,
        questions: [
          {
            questionType: 'MCQ',
            prompt: 'ما وحدة قياس السرعة في النظام الدولي؟',
            imageKey: quizImageKey,
            options: ['م/ث', 'كم/س', 'نيوتن', 'جول'],
            correctAnswer: 'م/ث',
            points: 2,
          },
          {
            questionType: 'TRUE_FALSE',
            prompt: 'التسارع هو معدل تغير السرعة بالنسبة للزمن',
            correctAnswer: 'true',
            points: 1,
          },
        ],
      });
    expect(examRes.status).toBe(201);
    expect(examRes.body.questions).toHaveLength(2);
    expect(examRes.body.questions[0].imageKey).toBe(quizImageKey);
    expect(examRes.body.questions[0].bankItemId).toBeTruthy();
    expect(examRes.body.questions[1].bankItemId).toBeTruthy();

    const { rows: bankRows } = await testPool.query(
      `SELECT id, prompt, image_key, grade_id FROM question_bank_items WHERE teacher_id = $1`,
      [teacherId],
    );
    expect(bankRows).toHaveLength(2);
    expect(bankRows.some((r: any) => r.image_key === quizImageKey)).toBe(true);
    expect(bankRows.every((r: any) => r.grade_id === world.gradeId)).toBe(true);

    // Repeating with the same question deduplicates instead of duplicating bank rows
    const dupExamRes = await request(server)
      .post(`/api/admin/mcp/teachers/${teacherId}/exams`)
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY)
      .send({
        title: 'اختبار مراجعة',
        targetType: 'lesson',
        targetId: lessonId,
        saveToBank: true,
        questions: [
          {
            questionType: 'TRUE_FALSE',
            prompt: 'التسارع هو معدل تغير السرعة بالنسبة للزمن',
            correctAnswer: 'true',
            points: 1,
          },
        ],
      });
    expect(dupExamRes.status).toBe(201);
    expect(dupExamRes.body.questions[0].bankItemId).toBe(examRes.body.questions[1].bankItemId);
    const { rows: bankRowsAfter } = await testPool.query(
      `SELECT id FROM question_bank_items WHERE teacher_id = $1`,
      [teacherId],
    );
    expect(bankRowsAfter).toHaveLength(2);

    // 7. Enroll a newly created student AND an existing student
    const enrollNewRes = await request(server)
      .post(`/api/admin/mcp/groups/${groupId}/enroll`)
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY)
      .send({
        name: 'طالب جديد',
        phoneNumber: '+96895550202',
        country: 'OM',
      });
    expect(enrollNewRes.status).toBe(201);
    expect(enrollNewRes.body.created).toBe(true);
    expect(enrollNewRes.body.enrolled).toBe(true);

    const enrollExistingRes = await request(server)
      .post(`/api/admin/mcp/groups/${groupId}/enroll`)
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY)
      .send({ studentId: world.s1.id });
    expect(enrollExistingRes.status).toBe(201);
    expect(enrollExistingRes.body.created).toBe(false);
    expect(enrollExistingRes.body.enrolled).toBe(true);

    // 8. Summary reflects everything
    const summaryRes = await request(server)
      .get(`/api/admin/mcp/teachers/${teacherId}/summary`)
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.published).toBe(true);
    expect(summaryRes.body.studentCount).toBe(2);
    expect(summaryRes.body.courses).toHaveLength(1);
    expect(summaryRes.body.groups).toHaveLength(1);
    expect(summaryRes.body.groups[0].studentCount).toBe(2);

    // 9. No DELETE endpoints exist under /api/admin/mcp/*
    const deleteRes = await request(server)
      .delete(`/api/admin/mcp/teachers/${teacherId}`)
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY);
    expect(deleteRes.status).toBe(404);
  });

  it('enforces single-use, expiry, active user check, and mustChangePassword session on POST /api/onboarding/claim-account', async () => {
    setMcpKey(VALID_MCP_KEY);

    const createRes = await request(server)
      .post('/api/admin/mcp/teachers')
      .set('X-Admin-Mcp-Key', VALID_MCP_KEY)
      .send({
        name: 'أ. سارة الحارثية',
        phoneNumber: '+96895550303',
        country: 'OM',
        subject: 'Math',
      });
    expect(createRes.status).toBe(201);
    const teacherId = createRes.body.teacher.id as string;
    const token = new URL(createRes.body.claimUrl).searchParams.get('token')!;

    // Reset mustChangePassword to false to prove claim-account sets it to true
    await testPool.query(`UPDATE "user" SET must_change_password = false WHERE id = $1`, [teacherId]);

    // Expired token is rejected
    await testPool.query(
      `UPDATE teacher_claim_tokens SET expires_at = now() - interval '1 minute' WHERE user_id = $1`,
      [teacherId],
    );
    const expiredRes = await request(server)
      .post('/api/onboarding/claim-account')
      .send({ token });
    expect(expiredRes.status).toBe(401);

    // Restore valid expiry, but suspend teacher -> rejected with 403 and token remains unconsumed
    await testPool.query(
      `UPDATE teacher_claim_tokens SET expires_at = now() + interval '48 hours' WHERE user_id = $1`,
      [teacherId],
    );
    await testPool.query(`UPDATE "user" SET is_active = false WHERE id = $1`, [teacherId]);
    const suspendedRes = await request(server)
      .post('/api/onboarding/claim-account')
      .send({ token });
    expect(suspendedRes.status).toBe(403);

    // Reactivate teacher -> claim succeeds and issues Better Auth session cookie
    await testPool.query(`UPDATE "user" SET is_active = true WHERE id = $1`, [teacherId]);
    const agent = request.agent(server);
    const claimRes = await agent
      .post('/api/onboarding/claim-account')
      .send({ token });
    expect(claimRes.status).toBe(200);
    expect(claimRes.body.ok).toBe(true);
    expect(claimRes.body.mustChangePassword).toBe(true);
    expect(claimRes.body.user.id).toBe(teacherId);
    expect(claimRes.body.user.mustChangePassword).toBe(true);

    const setCookieHeader = claimRes.headers['set-cookie'];
    expect(setCookieHeader).toBeDefined();
    expect(
      (Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader]).some((c: string) =>
        c.includes('better-auth.session_token='),
      ),
    ).toBe(true);

    // Single-use enforcement: second use of same token fails
    const secondUseRes = await request(server)
      .post('/api/onboarding/claim-account')
      .send({ token });
    expect(secondUseRes.status).toBe(401);

    // Session is real and enforces mustChangePassword: true
    const meRes = await agent.get('/api/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.id).toBe(teacherId);
    expect(meRes.body.user.mustChangePassword).toBe(true);

    const blockedTeacherRoute = await agent.get('/api/teacher/courses');
    expect(blockedTeacherRoute.status).toBe(403);
    expect(blockedTeacherRoute.body.message).toBe('Password change required');
  });
});
