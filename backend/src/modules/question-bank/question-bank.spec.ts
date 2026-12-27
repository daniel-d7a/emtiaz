import 'dotenv/config';
import request from 'supertest';
import {
  STUDENT1,
  TEACHER,
  closeApp,
  getApp,
  getUserByEmail,
  login,
  seedWorld,
  testPool,
} from '../../db/test-helpers';

jest.setTimeout(120000);

let server: any;
let world: Awaited<ReturnType<typeof seedWorld>>;

const TEACHER2 = {
  email: 't2-qbank@teacher.om',
  password: 'Passw0rd!123',
  name: 'Nadia',
  phoneNumber: '+96890000099',
  subject: 'Mathematics',
};

describe('Question Bank & Timed/Randomized Quizzes', () => {
  let t1: Awaited<ReturnType<typeof login>>['session'];
  let t2: Awaited<ReturnType<typeof login>>['session'];
  let s1: Awaited<ReturnType<typeof login>>['session'];
  let t2Id: string;

  beforeAll(async () => {
    const got = await getApp();
    server = got.server;
    world = await seedWorld();

    await request(server).post('/api/onboarding/teacher').send(TEACHER2);
    t2Id = (await getUserByEmail(TEACHER2.email)).id;

    t1 = (await login(server, TEACHER.email, TEACHER.password)).session;
    t2 = (await login(server, TEACHER2.email, TEACHER2.password)).session;
    s1 = (await login(server, STUDENT1.email, STUDENT1.password)).session;
  });

  afterAll(async () => {
    await closeApp();
    await testPool.end();
  });

  describe('Question Bank CRUD, Filtering & Cross-Teacher Isolation', () => {
    let qMcqId: string;
    let qTfId: string;
    let qWrittenId: string;
    let t2ItemId: string;

    it('rejects unauthenticated and non-teacher access', async () => {
      expect((await request(server).get('/api/teacher/question-bank')).status).toBe(403);
      expect((await s1.get('/api/teacher/question-bank')).status).toBe(403);
      expect(
        (
          await s1.post('/api/teacher/question-bank').send({
            questionType: 'TRUE_FALSE',
            prompt: 'Student cannot create',
            correctAnswer: 'true',
          })
        ).status,
      ).toBe(403);
    });

    it('validates question bank payloads', async () => {
      const badMcq = await t1.post('/api/teacher/question-bank').send({
        questionType: 'MCQ',
        prompt: 'Pick one',
        options: ['A', 'B'],
        correctAnswer: 'C',
      });
      expect(badMcq.status).toBe(400);

      const badTf = await t1.post('/api/teacher/question-bank').send({
        questionType: 'TRUE_FALSE',
        prompt: 'True or false?',
        correctAnswer: 'maybe',
      });
      expect(badTf.status).toBe(400);

      const badGrade = await t1.post('/api/teacher/question-bank').send({
        questionType: 'TRUE_FALSE',
        prompt: 'Bad grade',
        correctAnswer: 'true',
        gradeId: '00000000-0000-4000-8000-000000000000',
      });
      expect(badGrade.status).toBe(400);
    });

    it('creates, filters, updates, and deletes items scoped to owning teacher', async () => {
      const r1 = await t1.post('/api/teacher/question-bank').send({
        subject: 'Physics',
        gradeId: world.gradeId,
        difficulty: 'easy',
        tags: ['kinematics', 'unit-1'],
        questionType: 'MCQ',
        prompt: 'What is the SI unit of force?',
        options: ['Joule', 'Newton', 'Watt', 'Pascal'],
        correctAnswer: 'Newton',
        explanation: 'Force is measured in Newtons (N).',
        points: 2,
      });
      expect(r1.status).toBe(201);
      expect(r1.body.teacherId).toBe(world.teacher.id);
      expect(r1.body.gradeName).toBe('Grade 10');
      expect(r1.body.tags).toEqual(['kinematics', 'unit-1']);
      qMcqId = r1.body.id;

      const r2 = await t1.post('/api/teacher/question-bank').send({
        subject: 'Physics',
        difficulty: 'hard',
        tags: ['gravity', 'unit-1'],
        questionType: 'TRUE_FALSE',
        prompt: 'Acceleration due to gravity on Earth is approximately 9.8 m/s².',
        correctAnswer: 'TRUE',
        explanation: 'Standard g ≈ 9.8 m/s².',
      });
      expect(r2.status).toBe(201);
      expect(r2.body.correctAnswer).toBe('true');
      expect(r2.body.options).toBeNull();
      qTfId = r2.body.id;

      const r3 = await t1.post('/api/teacher/question-bank').send({
        subject: 'Chemistry',
        difficulty: 'medium',
        tags: ['acids'],
        questionType: 'WRITTEN',
        prompt: 'Explain the pH scale.',
        correctAnswer: 'Measures hydrogen ion concentration from 0 to 14.',
      });
      expect(r3.status).toBe(201);
      expect(r3.body.points).toBe(10);
      qWrittenId = r3.body.id;

      // Teacher 2 creates an item
      const t2Create = await t2.post('/api/teacher/question-bank').send({
        subject: 'Math',
        difficulty: 'easy',
        tags: ['algebra'],
        questionType: 'MCQ',
        prompt: '2 + 2 = ?',
        options: ['3', '4', '5'],
        correctAnswer: '4',
      });
      expect(t2Create.status).toBe(201);
      t2ItemId = t2Create.body.id;

      // List isolation
      const t1All = await t1.get('/api/teacher/question-bank');
      expect(t1All.status).toBe(200);
      expect(t1All.body).toHaveLength(3);
      expect(t1All.body.some((x: any) => x.id === t2ItemId)).toBe(false);

      const t2All = await t2.get('/api/teacher/question-bank');
      expect(t2All.status).toBe(200);
      expect(t2All.body).toHaveLength(1);
      expect(t2All.body[0].id).toBe(t2ItemId);

      // Filtering
      const byDiff = await t1.get('/api/teacher/question-bank').query({ difficulty: 'hard' });
      expect(byDiff.body.map((x: any) => x.id)).toEqual([qTfId]);

      const byGrade = await t1.get('/api/teacher/question-bank').query({ gradeId: world.gradeId });
      expect(byGrade.body.map((x: any) => x.id)).toEqual([qMcqId]);

      const bySubject = await t1.get('/api/teacher/question-bank').query({ subject: 'physics' });
      expect(bySubject.body).toHaveLength(2);

      const byTag = await t1.get('/api/teacher/question-bank').query({ tag: 'unit-1' });
      expect(byTag.body).toHaveLength(2);

      const bySearch = await t1.get('/api/teacher/question-bank').query({ search: 'pH scale' });
      expect(bySearch.body.map((x: any) => x.id)).toEqual([qWrittenId]);

      // Update
      const patched = await t1.patch(`/api/teacher/question-bank/${qMcqId}`).send({
        difficulty: 'medium',
        points: 3,
      });
      expect(patched.status).toBe(200);
      expect(patched.body.difficulty).toBe('medium');
      expect(patched.body.points).toBe(3);

      // Invalid partial update (correctAnswer not in options)
      const badPatch = await t1
        .patch(`/api/teacher/question-bank/${qMcqId}`)
        .send({ correctAnswer: 'InvalidOption' });
      expect(badPatch.status).toBe(400);

      // Cross-teacher isolation on PATCH / DELETE
      expect(
        (await t2.patch(`/api/teacher/question-bank/${qMcqId}`).send({ prompt: 'Hijack' })).status,
      ).toBe(403);
      expect((await t2.delete(`/api/teacher/question-bank/${qMcqId}`)).status).toBe(403);

      // 404 for unknown UUID
      expect(
        (await t1.delete('/api/teacher/question-bank/00000000-0000-4000-8000-000000000000')).status,
      ).toBe(404);

      // Delete own written item
      expect((await t1.delete(`/api/teacher/question-bank/${qWrittenId}`)).status).toBe(200);
      expect((await t1.get('/api/teacher/question-bank')).body).toHaveLength(2);
    });

    it('imports explicit items and random filtered items into a quiz with ownership checks', async () => {
      // Create a couple more items for random picking
      const extra1 = await t1.post('/api/teacher/question-bank').send({
        subject: 'Physics',
        difficulty: 'medium',
        tags: ['waves'],
        questionType: 'MCQ',
        prompt: 'Unit of frequency?',
        options: ['Hertz', 'Meter', 'Second', 'Volt'],
        correctAnswer: 'Hertz',
      });
      const extra2 = await t1.post('/api/teacher/question-bank').send({
        subject: 'Physics',
        difficulty: 'medium',
        tags: ['waves'],
        questionType: 'TRUE_FALSE',
        prompt: 'Sound needs a medium to travel.',
        correctAnswer: 'true',
      });
      expect(extra1.status).toBe(201);
      expect(extra2.status).toBe(201);

      // Create an empty-ish quiz via createQuiz (1 initial question)
      const createdQuizRes = await t1
        .post(`/api/teacher/courses/${world.courseId}/quizzes`)
        .send({
          title: 'Bank Imported Quiz',
          targetType: 'course',
          targetId: world.courseId,
          questions: [
            {
              questionType: 'TRUE_FALSE',
              prompt: 'Initial manual question',
              correctAnswer: 'true',
              points: 1,
              displayOrder: 0,
            },
          ],
        });
      expect(createdQuizRes.status).toBe(201);
      const quizId = createdQuizRes.body.id;

      // Cross-teacher: Teacher 2 cannot import into Teacher 1's quiz
      const foreignQuizImport = await t2
        .post(`/api/teacher/quizzes/${quizId}/import-from-bank`)
        .send({ itemIds: [t2ItemId] });
      expect(foreignQuizImport.status).toBe(403);

      // Cross-teacher: Teacher 1 cannot import Teacher 2's bank item
      const foreignItemImport = await t1
        .post(`/api/teacher/quizzes/${quizId}/import-from-bank`)
        .send({ itemIds: [t2ItemId] });
      expect(foreignItemImport.status).toBe(403);

      // Explicit import
      const explicitImport = await t1
        .post(`/api/teacher/quizzes/${quizId}/import-from-bank`)
        .send({ itemIds: [qMcqId, qTfId] });
      expect(explicitImport.status).toBe(201);
      expect(explicitImport.body.importedCount).toBe(2);
      expect(explicitImport.body.quiz.questions).toHaveLength(3);
      expect(explicitImport.body.quiz.questions[1].prompt).toBe('What is the SI unit of force?');

      // Random import with tag filter
      const randomImport = await t1
        .post(`/api/teacher/quizzes/${quizId}/import-from-bank`)
        .send({ randomCount: 1, tag: 'waves', difficulty: 'medium' });
      expect(randomImport.status).toBe(201);
      expect(randomImport.body.importedCount).toBe(1);
      expect(randomImport.body.quiz.questions).toHaveLength(4);

      // Random import with no matches -> 400
      const noMatch = await t1
        .post(`/api/teacher/quizzes/${quizId}/import-from-bank`)
        .send({ randomCount: 2, tag: 'non-existent-tag-xyz' });
      expect(noMatch.status).toBe(400);

      // Clean up quiz
      await t1.delete(`/api/teacher/quizzes/${quizId}`);
      void t2Id;
    });

    it('supports optional imageKey on question bank items, preserves it on import, and auto-saves quiz questions with dedup/opt-out', async () => {
      // 1. Presigned upload validation for question-bank-image (bad mime rejected)
      const badUpload = await t1.post('/api/storage/question-bank-image').send({
        fileName: 'diagram.svg',
        mimeType: 'image/svg+xml',
        fileSizeBytes: 1024,
      });
      expect(badUpload.status).toBe(400);

      // 2. Reject foreign teacher's imageKey prefix
      const foreignImg = await t1.post('/api/teacher/question-bank').send({
        questionType: 'TRUE_FALSE',
        prompt: 'Foreign image attempt',
        imageKey: `question-bank/${t2Id}/hack.png`,
        correctAnswer: 'true',
      });
      expect(foreignImg.status).toBe(403);

      // 3. Create image-only bank item with own prefix
      const bankImgKey = `question-bank/${world.teacher.id}/diagram-1.png`;
      const imgItem = await t1.post('/api/teacher/question-bank').send({
        subject: 'Physics',
        difficulty: 'easy',
        questionType: 'TRUE_FALSE',
        prompt: '',
        imageKey: bankImgKey,
        correctAnswer: 'true',
        explanation: 'Look at the diagram arrow.',
      });
      expect(imgItem.status).toBe(201);
      expect(imgItem.body.imageKey).toBe(bankImgKey);
      expect(imgItem.body).toHaveProperty('imageUrl');

      // 4. Create quiz with saveToBank omitted (default false) -> should NOT add to bank
      const bankCountBefore = (await t1.get('/api/teacher/question-bank')).body.length;
      const optOutQuiz = await t1
        .post(`/api/teacher/courses/${world.courseId}/quizzes`)
        .send({
          title: 'Opt-out Quiz',
          targetType: 'course',
          targetId: world.courseId,
          questions: [
            {
              questionType: 'TRUE_FALSE',
              prompt: 'Opt-out question unique xyz123',
              correctAnswer: 'false',
              points: 1,
              displayOrder: 0,
            },
          ],
        });
      expect(optOutQuiz.status).toBe(201);
      expect(optOutQuiz.body.questions[0].bankItemId).toBeNull();
      expect((await t1.get('/api/teacher/question-bank')).body).toHaveLength(bankCountBefore);

      // 5. Create quiz with saveToBank: true -> auto-adds & deduplicates identical question and existing bankItemId
      const autoQuiz = await t1
        .post(`/api/teacher/courses/${world.courseId}/quizzes`)
        .send({
          title: 'Auto-bank Quiz',
          targetType: 'course',
          targetId: world.courseId,
          saveToBank: true,
          questions: [
            {
              questionType: 'MCQ',
              prompt: 'Auto-saved unique prompt abc999',
              options: ['Alpha', 'Beta'],
              correctAnswer: 'Alpha',
              explanation: 'Alpha is correct.',
              points: 2,
              displayOrder: 0,
            },
            {
              questionType: 'MCQ',
              prompt: '  auto-saved unique prompt abc999  ',
              options: ['Alpha', 'Beta'],
              correctAnswer: 'Alpha',
              points: 2,
              displayOrder: 1,
            },
            {
              questionType: 'TRUE_FALSE',
              prompt: '',
              imageKey: bankImgKey,
              correctAnswer: 'true',
              bankItemId: imgItem.body.id,
              points: 1,
              displayOrder: 2,
            },
          ],
        });
      expect(autoQuiz.status).toBe(201);
      const q0 = autoQuiz.body.questions[0];
      const q1 = autoQuiz.body.questions[1];
      const q2 = autoQuiz.body.questions[2];
      expect(q0.bankItemId).toBeTruthy();
      expect(q0.explanation).toBe('Alpha is correct.');
      expect(q1.bankItemId).toBe(q0.bankItemId);
      expect(q2.bankItemId).toBe(imgItem.body.id);
      expect(q2.imageKey).toBe(bankImgKey);
      expect((await t1.get('/api/teacher/question-bank')).body).toHaveLength(bankCountBefore + 1);

      // 6. Import image bank item into quiz -> preserves imageKey and sets bankItemId
      const importRes = await t1
        .post(`/api/teacher/quizzes/${optOutQuiz.body.id}/import-from-bank`)
        .send({ itemIds: [imgItem.body.id] });
      expect(importRes.status).toBe(201);
      const imported = importRes.body.quiz.questions[1];
      expect(imported.bankItemId).toBe(imgItem.body.id);
      expect(imported.imageKey).toBe(bankImgKey);

      await t1.delete(`/api/teacher/quizzes/${optOutQuiz.body.id}`);
      await t1.delete(`/api/teacher/quizzes/${autoQuiz.body.id}`);
      await t1.delete(`/api/teacher/question-bank/${q0.bankItemId}`);
      await t1.delete(`/api/teacher/question-bank/${imgItem.body.id}`);
    });

    it('returns paginated and searchable entry-code usages scoped to owning teacher and group', async () => {
      // Create an entry code on group 1 and have s1 use a fresh student to redeem it
      const codeRes = await t1
        .post(`/api/teacher/groups/${world.group1}/entry-codes`)
        .send({ maxUses: 5 });
      expect(codeRes.status).toBe(201);
      const codeId = codeRes.body.code.id;
      const entryCode = codeRes.body.code.code;

      const sExtra = {
        email: 'entry-search@student.om',
        password: 'Passw0rd!123',
        name: 'Tariq Al-Busaidi',
        phoneNumber: '+96895551234',
      };
      await request(server).post('/api/onboarding/student').send(sExtra);
      const sExtraUser = await getUserByEmail(sExtra.email);
      await testPool.query(
        `INSERT INTO group_entry_code_uses (entry_code_id, student_id) VALUES ($1, $2)`,
        [codeId, sExtraUser.id],
      );
      await testPool.query(
        `UPDATE group_entry_codes SET used_count = 1 WHERE id = $1`,
        [codeId],
      );

      // Cross-teacher rejected (403)
      const foreign = await t2.get(
        `/api/teacher/groups/${world.group1}/entry-codes/${codeId}/usages`,
      );
      expect(foreign.status).toBe(403);

      // Wrong group rejected (404)
      const wrongGroup = await t1.get(
        `/api/teacher/groups/${world.group2}/entry-codes/${codeId}/usages`,
      );
      expect(wrongGroup.status).toBe(404);

      // Search by name matches
      const byName = await t1
        .get(`/api/teacher/groups/${world.group1}/entry-codes/${codeId}/usages`)
        .query({ page: 1, limit: 10, q: 'tariq' });
      expect(byName.status).toBe(200);
      expect(byName.body.code.code).toBe(entryCode);
      expect(byName.body.items).toHaveLength(1);
      expect(byName.body.items[0].name).toBe('Tariq Al-Busaidi');
      expect(byName.body.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      });

      // Search by phone matches
      const byPhone = await t1
        .get(`/api/teacher/groups/${world.group1}/entry-codes/${codeId}/usages`)
        .query({ q: '95551234' });
      expect(byPhone.status).toBe(200);
      expect(byPhone.body.items).toHaveLength(1);

      // Non-matching search returns empty page
      const empty = await t1
        .get(`/api/teacher/groups/${world.group1}/entry-codes/${codeId}/usages`)
        .query({ q: 'does-not-exist-zzz' });
      expect(empty.status).toBe(200);
      expect(empty.body.items).toEqual([]);
      expect(empty.body.pagination.total).toBe(0);
      expect(empty.body.pagination.totalPages).toBe(1);
    });
  });

  describe('Timed & Randomized Quiz Execution', () => {
    it('supports shuffleQuestions/shuffleOptions and grades shuffled answers accurately', async () => {
      const createRes = await t1
        .post(`/api/teacher/courses/${world.courseId}/quizzes`)
        .send({
          title: 'Shuffled Quiz',
          targetType: 'course',
          targetId: world.courseId,
          shuffleQuestions: true,
          shuffleOptions: true,
          questions: [
            {
              questionType: 'MCQ',
              prompt: 'Q1: Capital of Oman?',
              options: ['Dubai', 'Muscat', 'Riyadh', 'Doha'],
              correctAnswer: 'Muscat',
              points: 2,
              displayOrder: 0,
            },
            {
              questionType: 'MCQ',
              prompt: 'Q2: 3 * 4 = ?',
              options: ['7', '10', '12', '16'],
              correctAnswer: '12',
              points: 3,
              displayOrder: 1,
            },
            {
              questionType: 'TRUE_FALSE',
              prompt: 'Q3: Water freezes at 0°C.',
              correctAnswer: 'true',
              points: 1,
              displayOrder: 2,
            },
          ],
        });
      expect(createRes.status).toBe(201);
      expect(createRes.body.shuffleQuestions).toBe(true);
      expect(createRes.body.shuffleOptions).toBe(true);
      const quizId = createRes.body.id;
      const q1Id = createRes.body.questions[0].id;
      const q2Id = createRes.body.questions[1].id;
      const q3Id = createRes.body.questions[2].id;

      // Start quiz
      const startRes = await s1
        .post(`/api/student/quizzes/${quizId}/start`)
        .send({ groupId: world.group1 });
      expect(startRes.status).toBe(201);
      expect(startRes.body.session.questionOrder).toHaveLength(3);
      expect(new Set(startRes.body.session.questionOrder)).toEqual(new Set([q1Id, q2Id, q3Id]));
      expect(startRes.body.session.optionOrders[q1Id]).toHaveLength(4);
      expect(startRes.body.session.optionOrders[q2Id]).toHaveLength(4);

      const presentedQ1 = startRes.body.questions.find((q: any) => q.id === q1Id);
      expect(new Set(presentedQ1.options)).toEqual(new Set(['Dubai', 'Muscat', 'Riyadh', 'Doha']));

      // Idempotent resume returns same session & order
      const resumeRes = await s1
        .post(`/api/student/quizzes/${quizId}/start`)
        .send({ groupId: world.group1 });
      expect(resumeRes.status).toBe(201);
      expect(resumeRes.body.session.id).toBe(startRes.body.session.id);
      expect(resumeRes.body.session.questionOrder).toEqual(startRes.body.session.questionOrder);
      expect(resumeRes.body.session.optionOrders).toEqual(startRes.body.session.optionOrders);

      // Submit answers using the presented option text
      const submitRes = await s1
        .post(`/api/student/quizzes/${quizId}/submit`)
        .send({
          groupId: world.group1,
          sessionId: startRes.body.session.id,
          answers: {
            [q1Id]: 'Muscat',
            [q2Id]: '12',
            [q3Id]: 'true',
          },
        });
      expect(submitRes.status).toBe(201);
      expect(submitRes.body.score).toBe(6);
      expect(submitRes.body.maxScore).toBe(6);
      expect(submitRes.body.result.every((r: any) => r.correct)).toBe(true);

      // Re-submitting the same already-submitted sessionId is rejected
      const dupSubmit = await s1
        .post(`/api/student/quizzes/${quizId}/submit`)
        .send({
          groupId: world.group1,
          sessionId: startRes.body.session.id,
          answers: { [q1Id]: 'Muscat' },
        });
      expect(dupSubmit.status).toBe(400);

      await t1.delete(`/api/teacher/quizzes/${quizId}`);
    });

    it('enforces server-side timer expiry (with 15s grace window)', async () => {
      const createRes = await t1
        .post(`/api/teacher/courses/${world.courseId}/quizzes`)
        .send({
          title: 'Timed Quiz',
          targetType: 'course',
          targetId: world.courseId,
          timeLimitMinutes: 5,
          questions: [
            {
              questionType: 'MCQ',
              prompt: 'Speed unit?',
              options: ['m/s', 'kg'],
              correctAnswer: 'm/s',
              points: 2,
              displayOrder: 0,
            },
          ],
        });
      expect(createRes.status).toBe(201);
      expect(createRes.body.timeLimitMinutes).toBe(5);
      const quizId = createRes.body.id;
      const qId = createRes.body.questions[0].id;

      // Before starting, GET omits questions to prevent peeking
      const preGet = await s1.get(`/api/student/groups/${world.group1}/quizzes/${quizId}`);
      expect(preGet.status).toBe(200);
      expect(preGet.body.questions).toEqual([]);
      expect(preGet.body.activeSession).toBeNull();

      // Submitting without calling /start fails
      const noStartSubmit = await s1
        .post(`/api/student/quizzes/${quizId}/submit`)
        .send({ groupId: world.group1, answers: { [qId]: 'm/s' } });
      expect(noStartSubmit.status).toBe(400);

      // Start timed session
      const start1 = await s1
        .post(`/api/student/quizzes/${quizId}/start`)
        .send({ groupId: world.group1 });
      expect(start1.status).toBe(201);
      expect(start1.body.session.expiresAt).toBeTruthy();
      expect(start1.body.questions).toHaveLength(1);

      // Backdate expires_at by 30 seconds (past 15s grace window)
      await testPool.query(
        `UPDATE quiz_attempt_sessions SET expires_at = now() - interval '30 seconds' WHERE id = $1`,
        [start1.body.session.id],
      );

      const expiredSubmit = await s1
        .post(`/api/student/quizzes/${quizId}/submit`)
        .send({
          groupId: world.group1,
          sessionId: start1.body.session.id,
          answers: { [qId]: 'm/s' },
        });
      expect(expiredSubmit.status).toBe(400);
      expect(expiredSubmit.body.message).toContain('expired');

      // Start a fresh attempt (unlimited maxAttempts) and test 5s within 15s grace window
      const start2 = await s1
        .post(`/api/student/quizzes/${quizId}/start`)
        .send({ groupId: world.group1 });
      expect(start2.status).toBe(201);
      expect(start2.body.session.id).not.toBe(start1.body.session.id);

      await testPool.query(
        `UPDATE quiz_attempt_sessions SET expires_at = now() - interval '5 seconds' WHERE id = $1`,
        [start2.body.session.id],
      );

      const graceSubmit = await s1
        .post(`/api/student/quizzes/${quizId}/submit`)
        .send({
          groupId: world.group1,
          sessionId: start2.body.session.id,
          answers: { [qId]: 'm/s' },
        });
      expect(graceSubmit.status).toBe(201);
      expect(graceSubmit.body.score).toBe(2);

      await t1.delete(`/api/teacher/quizzes/${quizId}`);
    });

    it('enforces maxAttempts across submitted and expired attempts', async () => {
      const createRes = await t1
        .post(`/api/teacher/courses/${world.courseId}/quizzes`)
        .send({
          title: 'Limited Attempts Quiz',
          targetType: 'course',
          targetId: world.courseId,
          timeLimitMinutes: 10,
          maxAttempts: 2,
          questions: [
            {
              questionType: 'TRUE_FALSE',
              prompt: 'Sun rises in the east.',
              correctAnswer: 'true',
              points: 1,
              displayOrder: 0,
            },
          ],
        });
      expect(createRes.status).toBe(201);
      expect(createRes.body.maxAttempts).toBe(2);
      const quizId = createRes.body.id;
      const qId = createRes.body.questions[0].id;

      // Attempt 1: start and submit
      const s1Start1 = await s1
        .post(`/api/student/quizzes/${quizId}/start`)
        .send({ groupId: world.group1 });
      expect(s1Start1.status).toBe(201);
      const sub1 = await s1
        .post(`/api/student/quizzes/${quizId}/submit`)
        .send({
          groupId: world.group1,
          sessionId: s1Start1.body.session.id,
          answers: { [qId]: 'false' },
        });
      expect(sub1.status).toBe(201);
      expect(sub1.body.score).toBe(0);

      // Attempt 2: start and let it expire without submitting
      const s1Start2 = await s1
        .post(`/api/student/quizzes/${quizId}/start`)
        .send({ groupId: world.group1 });
      expect(s1Start2.status).toBe(201);
      expect(s1Start2.body.attemptsUsed).toBe(1);

      await testPool.query(
        `UPDATE quiz_attempt_sessions SET expires_at = now() - interval '30 seconds' WHERE id = $1`,
        [s1Start2.body.session.id],
      );

      // Attempt 3 cannot be started because 1 submitted + 1 expired = 2 maxAttempts
      const s1Start3 = await s1
        .post(`/api/student/quizzes/${quizId}/start`)
        .send({ groupId: world.group1 });
      expect(s1Start3.status).toBe(400);
      expect(s1Start3.body.message).toContain('Maximum number of attempts');

      await t1.delete(`/api/teacher/quizzes/${quizId}`);
    });
  });
});
