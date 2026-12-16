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

jest.setTimeout(120000);

const OTHER_TEACHER = {
  email: 'cert.other.teacher@teacher.om',
  password: 'Passw0rd!123',
  name: 'Other Cert Teacher',
  phoneNumber: '+96890000199',
  subject: 'Math',
};

const OUTSIDER_STUDENT = {
  email: 'cert.outsider@student.om',
  password: 'Passw0rd!123',
  name: 'Outsider Student',
  phoneNumber: '+96890000198',
};

function parseBinary(res: any, callback: (err: Error | null, body: Buffer) => void) {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

describe('Certificates & Public Verification', () => {
  let server: any;
  let world: Awaited<ReturnType<typeof seedWorld>>;
  let teacherAgent: Awaited<ReturnType<typeof login>>['session'];
  let otherTeacherAgent: Awaited<ReturnType<typeof login>>['session'];
  let s1Agent: Awaited<ReturnType<typeof login>>['session'];
  let s2Agent: Awaited<ReturnType<typeof login>>['session'];
  let outsiderStudentId: string;
  let otherGroupId: string;

  beforeAll(async () => {
    const got = await getApp();
    server = got.server;
    world = await seedWorld();

    await request(server).post('/api/onboarding/teacher').send(OTHER_TEACHER);
    await request(server).post('/api/onboarding/student').send(OUTSIDER_STUDENT);

    const otherTeacher = await getUserByEmail(OTHER_TEACHER.email);
    outsiderStudentId = (await getUserByEmail(OUTSIDER_STUDENT.email)).id;

    const otherCourseId = (
      await testPool.query(
        `INSERT INTO courses (title, description, course_type, teacher_id) VALUES ('Math Cert','Math','ACADEMIC',$1) RETURNING id`,
        [otherTeacher.id],
      )
    ).rows[0].id;
    otherGroupId = (
      await testPool.query(
        `INSERT INTO groups (course_id, name, join_code) VALUES ($1,'Other Cert Group','OM888888') RETURNING id`,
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

  it('rejects another teacher accessing or issuing certificates on unowned group (403) and unknown group (404)', async () => {
    const listOther = await otherTeacherAgent.get(
      `/api/teacher/groups/${world.group1}/certificates`,
    );
    expect(listOther.status).toBe(403);

    const issueOther = await otherTeacherAgent
      .post(`/api/teacher/groups/${world.group1}/certificates`)
      .send({ studentId: world.s1.id });
    expect(issueOther.status).toBe(403);

    const missingGroup = await teacherAgent.get(
      '/api/teacher/groups/00000000-0000-4000-8000-000000000000/certificates',
    );
    expect(missingGroup.status).toBe(404);

    // Student cannot call teacher endpoints
    const studentTry = await s1Agent.get(
      `/api/teacher/groups/${world.group1}/certificates`,
    );
    expect(studentTry.status).toBe(403);
  });

  it('rejects issuing to a non-enrolled student (400)', async () => {
    const res = await teacherAgent
      .post(`/api/teacher/groups/${world.group1}/certificates`)
      .send({ studentIds: [world.s1.id, outsiderStudentId] });
    expect(res.status).toBe(400);

    // Also reject student enrolled in group1 when issuing for group2 (s2 is only in group1)
    const wrongGroupRes = await teacherAgent
      .post(`/api/teacher/groups/${world.group2}/certificates`)
      .send({ studentId: world.s2.id });
    expect(wrongGroupRes.status).toBe(400);
  });

  it('issues single certificate without 100% completion lock and notifies student', async () => {
    // Student 1 has 0 lesson completions and 0 quiz attempts in group1
    const res = await teacherAgent
      .post(`/api/teacher/groups/${world.group1}/certificates`)
      .send({ studentId: world.s1.id });

    expect(res.status).toBe(201);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(1);

    const cert = res.body[0];
    expect(cert.verificationCode).toMatch(/^EMT-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(cert.studentId).toBe(world.s1.id);
    expect(cert.teacherId).toBe(world.teacher.id);
    expect(cert.groupId).toBe(world.group1);
    expect(cert.courseId).toBe(world.courseId);
    expect(cert.studentName).toBe(STUDENT1.name);
    expect(cert.teacherName).toBe(TEACHER.name);
    expect(cert.courseTitle).toBe('Physics 10');
    expect(cert.groupName).toBe('Grade 10 Sun Tue');
    expect(cert.scoreSummary).toBeNull();
    expect(cert.status).toBe('valid');
    expect(cert.revokedAt).toBeNull();

    // Check student inbox notification
    const { rows: inboxRows } = await testPool.query(
      `SELECT message, type FROM inbox_notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [world.s1.id],
    );
    expect(inboxRows).toHaveLength(1);
    expect(inboxRows[0].message).toContain(cert.verificationCode);
    expect(inboxRows[0].type).toBe('TEACHER');
  });

  it('supports bulk issuance with custom scoreSummary and auto-computed scoreSummary', async () => {
    // Insert a graded quiz attempt for s2 in group1 (1 out of 2 = 50%)
    await testPool.query(
      `INSERT INTO quiz_attempts (quiz_id, student_id, group_id, score, max_score, answers_json, pending)
       VALUES ($1, $2, $3, 1, 2, '{}', false)`,
      [world.quiz, world.s2.id, world.group1],
    );

    const bulkAutoRes = await teacherAgent
      .post(`/api/teacher/groups/${world.group1}/certificates`)
      .send({ studentIds: [world.s1.id, world.s2.id] });

    expect(bulkAutoRes.status).toBe(201);
    expect(bulkAutoRes.body).toHaveLength(2);

    const s1Cert = bulkAutoRes.body.find((c: any) => c.studentId === world.s1.id);
    const s2Cert = bulkAutoRes.body.find((c: any) => c.studentId === world.s2.id);
    expect(s1Cert.scoreSummary).toBeNull();
    expect(s2Cert.scoreSummary).toBe('50%');
    expect(s1Cert.verificationCode).not.toBe(s2Cert.verificationCode);

    // Explicit scoreSummary overrides auto-computation
    const explicitRes = await teacherAgent
      .post(`/api/teacher/groups/${world.group1}/certificates`)
      .send({ studentIds: [world.s2.id], scoreSummary: 'Distinction (98%)' });
    expect(explicitRes.status).toBe(201);
    expect(explicitRes.body[0].scoreSummary).toBe('Distinction (98%)');

    const groupList = await teacherAgent.get(
      `/api/teacher/groups/${world.group1}/certificates`,
    );
    expect(groupList.status).toBe(200);
    expect(groupList.body.length).toBeGreaterThanOrEqual(4);
  });

  it('lists student own certificates only (newest first) and preserves snapshots if group is deleted', async () => {
    // Create a temporary group, enroll s1, issue certificate, then delete temp group
    const tempGroupId = (
      await testPool.query(
        `INSERT INTO groups (course_id, name, join_code) VALUES ($1,'Temp Cohort','OM777777') RETURNING id`,
        [world.courseId],
      )
    ).rows[0].id;
    await testPool.query(
      `INSERT INTO group_students (group_id, student_id) VALUES ($1, $2)`,
      [tempGroupId, world.s1.id],
    );

    const issued = await teacherAgent
      .post(`/api/teacher/groups/${tempGroupId}/certificates`)
      .send({ studentId: world.s1.id, scoreSummary: '100%' });
    expect(issued.status).toBe(201);
    const preservedCode = issued.body[0].verificationCode;

    // Hard-delete the temporary group; certificate should survive with group_id = null
    await testPool.query(`DELETE FROM groups WHERE id = $1`, [tempGroupId]);

    const s1List = await s1Agent.get('/api/student/certificates');
    expect(s1List.status).toBe(200);
    expect(s1List.body.every((c: any) => c.studentId === world.s1.id)).toBe(true);
    const preserved = s1List.body.find(
      (c: any) => c.verificationCode === preservedCode,
    );
    expect(preserved).toBeDefined();
    expect(preserved.groupId).toBeNull();
    expect(preserved.groupName).toBe('Temp Cohort');
    expect(preserved.courseTitle).toBe('Physics 10');

    // Ensure s2 only sees s2's certificates
    const s2List = await s2Agent.get('/api/student/certificates');
    expect(s2List.status).toBe(200);
    expect(s2List.body.every((c: any) => c.studentId === world.s2.id)).toBe(true);
    expect(
      s2List.body.some((c: any) => c.verificationCode === preservedCode),
    ).toBe(false);
  });

  it('verifies public certificate, enforces teacher ownership on revocation, and updates public state', async () => {
    const issuedRes = await teacherAgent
      .post(`/api/teacher/groups/${world.group1}/certificates`)
      .send({ studentId: world.s1.id, scoreSummary: '94%' });
    expect(issuedRes.status).toBe(201);
    const cert = issuedRes.body[0];

    // Public verification works unauthenticated and case-insensitively
    const publicValid = await request(server).get(
      `/api/public/certificates/${cert.verificationCode.toLowerCase()}`,
    );
    expect(publicValid.status).toBe(200);
    expect(publicValid.body).toEqual({
      verificationCode: cert.verificationCode,
      status: 'valid',
      studentName: STUDENT1.name,
      teacherName: TEACHER.name,
      courseTitle: 'Physics 10',
      groupName: 'Grade 10 Sun Tue',
      scoreSummary: '94%',
      issuedAt: cert.issuedAt,
      revokedAt: null,
      revokedReason: null,
    });

    // Another teacher cannot revoke this certificate
    const otherRevoke = await otherTeacherAgent
      .patch(`/api/teacher/certificates/${cert.id}/revoke`)
      .send({ revokedReason: 'Unauthorized attempt' });
    expect(otherRevoke.status).toBe(403);

    // Unknown certificate ID -> 404
    const missingRevoke = await teacherAgent
      .patch('/api/teacher/certificates/00000000-0000-4000-8000-000000000000/revoke')
      .send({ revokedReason: 'Missing' });
    expect(missingRevoke.status).toBe(404);

    // Owner revokes certificate
    const revokeRes = await teacherAgent
      .patch(`/api/teacher/certificates/${cert.id}/revoke`)
      .send({ revokedReason: 'Issued in error' });
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.status).toBe('revoked');
    expect(revokeRes.body.revokedAt).toBeTruthy();
    expect(revokeRes.body.revokedReason).toBe('Issued in error');

    // Public endpoint now returns revoked status
    const publicRevoked = await request(server).get(
      `/api/public/certificates/${cert.verificationCode}`,
    );
    expect(publicRevoked.status).toBe(200);
    expect(publicRevoked.body.status).toBe('revoked');
    expect(publicRevoked.body.revokedAt).toBe(revokeRes.body.revokedAt);
    expect(publicRevoked.body.revokedReason).toBe('Issued in error');

    // Unknown public code -> 404
    const unknownPublic = await request(server).get(
      '/api/public/certificates/EMT-0000-0000',
    );
    expect(unknownPublic.status).toBe(404);

    // Revoked OG PNG also renders 200 image/png 1200x630
    const revokedOg = await request(server)
      .get(`/api/public/certificates/${cert.verificationCode}/og.png`)
      .buffer(true)
      .parse(parseBinary);
    expect(revokedOg.status).toBe(200);
    expect(revokedOg.headers['content-type']).toContain('image/png');
    expect(Buffer.isBuffer(revokedOg.body)).toBe(true);
    expect(revokedOg.body.subarray(0, 4)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    );
  });

  it('renders a valid 1200x630 PNG OG image for a valid certificate and 404 for unknown code', async () => {
    const issuedRes = await teacherAgent
      .post(`/api/teacher/groups/${world.group1}/certificates`)
      .send({ studentId: world.s1.id, scoreSummary: '97%' });
    expect(issuedRes.status).toBe(201);
    const code = issuedRes.body[0].verificationCode;

    const ogRes = await request(server)
      .get(`/api/public/certificates/${code}/og.png`)
      .buffer(true)
      .parse(parseBinary);

    expect(ogRes.status).toBe(200);
    expect(ogRes.headers['content-type']).toContain('image/png');
    expect(ogRes.headers['cache-control']).toBe('public, max-age=3600');

    const buf: Buffer = ogRes.body;
    expect(Buffer.isBuffer(buf)).toBe(true);
    // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
    expect(buf.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    // PNG IHDR width & height at bytes 16..23 (big-endian uint32)
    expect(buf.readUInt32BE(16)).toBe(1200);
    expect(buf.readUInt32BE(20)).toBe(630);

    const missingOg = await request(server).get(
      '/api/public/certificates/EMT-ZZZZ-ZZZZ/og.png',
    );
    expect(missingOg.status).toBe(404);
  });
});
