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

describe('Group-Scoped Extra Lessons & Module Reassignment', () => {
  let server: any;
  let world: Awaited<ReturnType<typeof seedWorld>>;
  let teacherAgent: Awaited<ReturnType<typeof login>>['session'];
  let s1Agent: Awaited<ReturnType<typeof login>>['session'];
  let s2Agent: Awaited<ReturnType<typeof login>>['session'];
  let s3Agent: Awaited<ReturnType<typeof login>>['session'];
  let module2Id: string;
  let otherCourseId: string;
  let otherModuleId: string;
  let emptyCourseId: string;
  let emptyCourseGroupId: string;
  let emptyCourseGroup2Id: string;
  let groupAExtraLessonId: string;
  let groupAExtraAttachmentId: string;

  beforeAll(async () => {
    const got = await getApp();
    server = got.server;
    world = await seedWorld();

    // Create student 3 enrolled ONLY in group2 so cross-group isolation is tested cleanly
    const STUDENT3 = {
      email: 's3-groupb@student.om',
      password: 'Passw0rd!123',
      name: 'Noura',
      phoneNumber: '+96890000033',
    };
    await request(server).post('/api/onboarding/student').send(STUDENT3);
    const s3User = await getUserByEmail(STUDENT3.email);
    await testPool.query(
      `INSERT INTO group_students (group_id, student_id) VALUES ($1, $2)`,
      [world.group2, s3User.id],
    );

    teacherAgent = (await login(server, TEACHER.email, TEACHER.password)).session;
    s1Agent = (await login(server, STUDENT1.email, STUDENT1.password)).session;
    s2Agent = (await login(server, STUDENT2.email, STUDENT2.password)).session;
    s3Agent = (await login(server, STUDENT3.email, STUDENT3.password)).session;

    const teacherUser = await getUserByEmail(TEACHER.email);

    // Ensure group1 & group2 unlock lessons by default so student isolation tests hit groupId check directly
    await testPool.query(
      `UPDATE groups SET unlock_all_by_default = true WHERE id IN ($1, $2)`,
      [world.group1, world.group2],
    );

    // Add a second module to world.courseId so default-latest & module move can be verified
    module2Id = (
      await testPool.query(
        `INSERT INTO modules (course_id, title, display_order) VALUES ($1, 'Module Two', 1) RETURNING id`,
        [world.courseId],
      )
    ).rows[0].id;

    // Add another course with a module for cross-course move denial
    otherCourseId = (
      await testPool.query(
        `INSERT INTO courses (title, description, course_type, teacher_id) VALUES ('Other Course', 'Desc', 'ACADEMIC', $1) RETURNING id`,
        [teacherUser.id],
      )
    ).rows[0].id;
    otherModuleId = (
      await testPool.query(
        `INSERT INTO modules (course_id, title, display_order) VALUES ($1, 'Other Module', 0) RETURNING id`,
        [otherCourseId],
      )
    ).rows[0].id;

    // Add a course with 0 modules and 2 groups to test auto-module creation & non-leakage
    emptyCourseId = (
      await testPool.query(
        `INSERT INTO courses (title, description, course_type, teacher_id, is_published) VALUES ('Empty Course', 'No modules yet', 'GENERAL', $1, true) RETURNING id`,
        [teacherUser.id],
      )
    ).rows[0].id;
    emptyCourseGroupId = (
      await testPool.query(
        `INSERT INTO groups (course_id, name, join_code) VALUES ($1, 'Empty Group', 'EMPTY001') RETURNING id`,
        [emptyCourseId],
      )
    ).rows[0].id;
    emptyCourseGroup2Id = (
      await testPool.query(
        `INSERT INTO groups (course_id, name, join_code) VALUES ($1, 'Empty Group B', 'EMPTY002') RETURNING id`,
        [emptyCourseId],
      )
    ).rows[0].id;
    await testPool.query(
      `INSERT INTO group_students (group_id, student_id) VALUES ($1, $2)`,
      [emptyCourseGroup2Id, s3User.id],
    );
  });

  afterAll(async () => {
    await closeApp();
    await testPool.end();
  });

  describe('Creating group extra lessons', () => {
    it('creates an extra lesson in an explicit module', async () => {
      const res = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/lessons`)
        .send({
          title: 'Group A Extra in Mod 1',
          content: 'Extra practice notes',
          moduleId: world.moduleId,
        });
      expect(res.status).toBe(201);
      expect(res.body.groupId).toBe(world.group1);
      expect(res.body.moduleId).toBe(world.moduleId);
      expect(res.body.title).toBe('Group A Extra in Mod 1');
      expect(res.body.moduleTitle).toBeTruthy();
      groupAExtraLessonId = res.body.id;

      // Seed a lesson attachment with r2_object_key so download isolation can be tested
      const objectKey = `courses/${world.courseId}/lessons/${groupAExtraLessonId}/extra.pdf`;
      groupAExtraAttachmentId = (
        await testPool.query(
          `INSERT INTO lesson_attachments (lesson_id, title, r2_object_key, file_type, mime_type)
           VALUES ($1, 'Extra Worksheet', $2, 'PDF', 'application/pdf')
           RETURNING id`,
          [groupAExtraLessonId, objectKey],
        )
      ).rows[0].id;
    });

    it('defaults to the latest module by displayOrder when moduleId is omitted', async () => {
      const res = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/lessons`)
        .send({ title: 'Group A Default Latest Module Lesson' });
      expect(res.status).toBe(201);
      expect(res.body.groupId).toBe(world.group1);
      expect(res.body.moduleId).toBe(module2Id);
      expect(res.body.moduleTitle).toBe('Module Two');
    });

    it('auto-creates a default module when the course has 0 modules', async () => {
      const res = await teacherAgent
        .post(`/api/teacher/groups/${emptyCourseGroupId}/lessons`)
        .send({ title: 'First Lesson In Empty Course' });
      expect(res.status).toBe(201);
      expect(res.body.groupId).toBe(emptyCourseGroupId);
      expect(res.body.moduleId).toBeTruthy();
      expect(res.body.moduleTitle).toBe('الدروس الإضافية');

      const modsRes = await testPool.query(
        `SELECT id, title FROM modules WHERE course_id = $1`,
        [emptyCourseId],
      );
      expect(modsRes.rows).toHaveLength(1);
      expect(modsRes.rows[0].id).toBe(res.body.moduleId);

      // Group B in the same course must NOT see the auto-created 'الدروس الإضافية' module
      const s3EmptyCurr = await s3Agent.get(
        `/api/student/groups/${emptyCourseGroup2Id}/curriculum`,
      );
      expect(s3EmptyCurr.status).toBe(200);
      expect(s3EmptyCurr.body.modules.map((m: any) => m.title)).not.toContain('الدروس الإضافية');
    });

    it('rejects creating an extra lesson inside another course module', async () => {
      const res = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/lessons`)
        .send({ title: 'Wrong Course Module', moduleId: otherModuleId });
      expect(res.status).toBe(403);
    });
  });

  describe('Strict cross-group & master isolation', () => {
    it('shows Group A extra lesson in Group A pacing and hides it from Group B pacing', async () => {
      const pacingA = await teacherAgent.get(`/api/teacher/groups/${world.group1}/pacing`);
      expect(pacingA.status).toBe(200);
      expect(Array.isArray(pacingA.body.modules)).toBe(true);
      expect(pacingA.body.modules.length).toBeGreaterThanOrEqual(2);
      const foundInA = pacingA.body.lessons.find((l: any) => l.id === groupAExtraLessonId);
      expect(foundInA).toBeTruthy();
      expect(foundInA.groupId).toBe(world.group1);
      expect(foundInA.moduleId).toBe(world.moduleId);
      expect(foundInA.moduleTitle).toBeTruthy();

      const pacingB = await teacherAgent.get(`/api/teacher/groups/${world.group2}/pacing`);
      expect(pacingB.status).toBe(200);
      expect(pacingB.body.lessons.find((l: any) => l.id === groupAExtraLessonId)).toBeUndefined();
    });

    it('excludes group extra lessons from master course curriculum', async () => {
      const curr = await teacherAgent.get(`/api/teacher/courses/${world.courseId}/curriculum`);
      expect(curr.status).toBe(200);
      const allLessonIds = curr.body.modules.flatMap((m: any) => m.lessons.map((l: any) => l.id));
      expect(allLessonIds).not.toContain(groupAExtraLessonId);
    });

    it('allows Group A student to see extra lesson and denies Group B-only student everywhere', async () => {
      // Curriculum: s1 enrolled in BOTH group1 and group2 sees extra lesson ONLY in group1
      const s1CurrA = await s1Agent.get(`/api/student/groups/${world.group1}/curriculum`);
      expect(s1CurrA.status).toBe(200);
      const s1ALessonIds = s1CurrA.body.modules.flatMap((m: any) => m.lessons.map((l: any) => l.id));
      expect(s1ALessonIds).toContain(groupAExtraLessonId);

      const s1CurrB = await s1Agent.get(`/api/student/groups/${world.group2}/curriculum`);
      expect(s1CurrB.status).toBe(200);
      const s1BLessonIds = s1CurrB.body.modules.flatMap((m: any) => m.lessons.map((l: any) => l.id));
      expect(s1BLessonIds).not.toContain(groupAExtraLessonId);

      // s3 enrolled ONLY in group2 does NOT see it in group2 curriculum
      const s3Curr = await s3Agent.get(`/api/student/groups/${world.group2}/curriculum`);
      expect(s3Curr.status).toBe(200);
      const s3LessonIds = s3Curr.body.modules.flatMap((m: any) => m.lessons.map((l: any) => l.id));
      expect(s3LessonIds).not.toContain(groupAExtraLessonId);

      // Direct lesson view
      const s1View = await s1Agent.get(`/api/student/lessons/${groupAExtraLessonId}/view`);
      expect(s1View.status).toBe(200);
      const s2View = await s2Agent.get(`/api/student/lessons/${groupAExtraLessonId}/view`);
      expect(s2View.status).toBe(200);
      const s1ViewWrongGroup = await s1Agent.get(
        `/api/student/lessons/${groupAExtraLessonId}/view?groupId=${world.group2}`,
      );
      expect(s1ViewWrongGroup.status).toBe(403);
      const s3View = await s3Agent.get(`/api/student/lessons/${groupAExtraLessonId}/view`);
      expect(s3View.status).toBe(403);
      const s3ViewWithGroup = await s3Agent.get(
        `/api/student/lessons/${groupAExtraLessonId}/view?groupId=${world.group2}`,
      );
      expect(s3ViewWithGroup.status).toBe(403);

      // Mark complete
      const s3Complete = await s3Agent.post(
        `/api/student/lessons/${groupAExtraLessonId}/complete?groupId=${world.group2}`,
      );
      expect(s3Complete.status).toBe(403);
      const s1CompleteWrongGroup = await s1Agent.post(
        `/api/student/lessons/${groupAExtraLessonId}/complete?groupId=${world.group2}`,
      );
      expect(s1CompleteWrongGroup.status).toBe(403);

      // Download attachment
      const s3Download = await s3Agent.get(
        `/api/storage/attachments/${groupAExtraAttachmentId}/download`,
      );
      expect(s3Download.status).toBe(403);
    });

    it('rejects linking Group A extra lesson in a Group B live session', async () => {
      const startsAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
      const endsAt = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const resB = await teacherAgent
        .post(`/api/teacher/groups/${world.group2}/live-sessions`)
        .send({
          title: 'Invalid Cross-Group Session',
          meetingUrl: 'https://meet.google.com/abc-defg-hij',
          lessonId: groupAExtraLessonId,
          startsAt,
          endsAt,
        });
      expect(resB.status).toBe(403);

      const resA = await teacherAgent
        .post(`/api/teacher/groups/${world.group1}/live-sessions`)
        .send({
          title: 'Valid Group A Extra Session',
          meetingUrl: 'https://meet.google.com/abc-defg-hij',
          lessonId: groupAExtraLessonId,
          startsAt,
          endsAt,
        });
      expect(resA.status).toBe(201);
      expect(resA.body.lessonId).toBe(groupAExtraLessonId);
    });

    it('rejects setting lesson access for another group extra lesson', async () => {
      const res = await teacherAgent
        .patch(`/api/teacher/groups/${world.group2}/lessons/${groupAExtraLessonId}/access`)
        .send({ isUnlocked: true });
      expect(res.status).toBe(403);
    });

    it('excludes group extra lessons from public course preview', async () => {
      const teacherUser = await getUserByEmail(TEACHER.email);
      await testPool.query(
        `UPDATE "user" SET landing_slug = 'extra-lesson-teacher', landing_published = true WHERE id = $1`,
        [teacherUser.id],
      );
      const res = await request(server).get(
        `/api/public/teachers/extra-lesson-teacher/courses/${world.courseId}`,
      );
      expect(res.status).toBe(200);
      const allTitles = res.body.modules.flatMap((m: any) => m.lessons);
      expect(allTitles).not.toContain('Group A Extra in Mod 1');
      expect(allTitles).not.toContain('Group A Default Latest Module Lesson');

      // Auto-created 'الدروس الإضافية' module holding only extra lessons must not leak publicly
      const emptyPublicRes = await request(server).get(
        `/api/public/teachers/extra-lesson-teacher/courses/${emptyCourseId}`,
      );
      expect(emptyPublicRes.status).toBe(200);
      expect(emptyPublicRes.body.modules.map((m: any) => m.title)).not.toContain(
        'الدروس الإضافية',
      );
    });
  });

  describe('Quiz & homework isolation on extra lessons', () => {
    let extraQuizId: string;

    it('rejects cross-group quiz visibility and quiz submissions on an extra lesson quiz', async () => {
      const quizRes = await teacherAgent
        .post(`/api/teacher/lessons/${groupAExtraLessonId}/quiz`)
        .send({
          title: 'Extra Lesson Quiz',
          questions: [
            {
              questionType: 'TRUE_FALSE',
              prompt: '1 + 1 = 2?',
              correctAnswer: 'true',
              points: 1,
            },
          ],
        });
      expect(quizRes.status).toBe(201);
      extraQuizId = quizRes.body.id;

      const crossVis = await teacherAgent
        .patch(`/api/teacher/groups/${world.group2}/quizzes/${extraQuizId}/visibility`)
        .send({ isHidden: true });
      expect(crossVis.status).toBe(403);

      const crossSubs = await teacherAgent.get(
        `/api/teacher/groups/${world.group2}/quizzes/${extraQuizId}/submissions`,
      );
      expect(crossSubs.status).toBe(403);
    });

    it('prevents a dual-enrolled student from bypassing Group A hidden quiz override', async () => {
      const hideRes = await teacherAgent
        .patch(`/api/teacher/groups/${world.group1}/quizzes/${extraQuizId}/visibility`)
        .send({ isHidden: true });
      expect(hideRes.status).toBe(200);

      const s1Read = await s1Agent.get(`/api/student/quizzes/${extraQuizId}`);
      expect(s1Read.status).toBe(403);
    });

    it('enforces group scoping on createHomework and getLessonHomework for extra lessons', async () => {
      const crossCreate = await teacherAgent
        .post(`/api/teacher/lessons/${groupAExtraLessonId}/homework`)
        .send({ title: 'Cross Group HW', groupId: world.group2 });
      expect(crossCreate.status).toBe(400);

      const defaultScoped = await teacherAgent
        .post(`/api/teacher/lessons/${groupAExtraLessonId}/homework`)
        .send({ title: 'Group A Extra HW' });
      expect(defaultScoped.status).toBe(201);
      expect(defaultScoped.body.groupId).toBe(world.group1);

      const crossList = await teacherAgent.get(
        `/api/teacher/lessons/${groupAExtraLessonId}/homework?groupId=${world.group2}`,
      );
      expect(crossList.status).toBe(403);
    });
  });

  describe('Moving and editing extra lessons', () => {
    it('moves a group extra lesson to another module in the same course and edits title/content', async () => {
      const res = await teacherAgent
        .patch(`/api/teacher/groups/${world.group1}/lessons/${groupAExtraLessonId}`)
        .send({
          title: 'Group A Extra Moved to Mod 2',
          content: 'Updated notes',
          moduleId: module2Id,
        });
      expect(res.status).toBe(200);
      expect(res.body.moduleId).toBe(module2Id);
      expect(res.body.moduleTitle).toBe('Module Two');
      expect(res.body.title).toBe('Group A Extra Moved to Mod 2');
      expect(res.body.unlocked).toBe(true);
      expect(res.body.overridden).toBe(false);
      expect(res.body.hidden).toBe(false);

      const pacing = await teacherAgent.get(`/api/teacher/groups/${world.group1}/pacing`);
      const moved = pacing.body.lessons.find((l: any) => l.id === groupAExtraLessonId);
      expect(moved.moduleId).toBe(module2Id);
      expect(moved.moduleTitle).toBe('Module Two');
    });

    it('returns access override state when editing a group extra lesson', async () => {
      const accessRes = await teacherAgent
        .patch(`/api/teacher/groups/${world.group1}/lessons/${groupAExtraLessonId}/access`)
        .send({ isUnlocked: false });
      expect(accessRes.status).toBe(200);

      const res = await teacherAgent
        .patch(`/api/teacher/groups/${world.group1}/lessons/${groupAExtraLessonId}`)
        .send({ title: 'Group A Extra Moved to Mod 2 (Locked)' });
      expect(res.status).toBe(200);
      expect(res.body.unlocked).toBe(false);
      expect(res.body.overridden).toBe(true);
      expect(res.body.hidden).toBe(false);
    });

    it('rejects editing a group extra lesson via master lesson endpoint', async () => {
      const res = await teacherAgent
        .patch(`/api/teacher/lessons/${groupAExtraLessonId}`)
        .send({ title: 'Master Endpoint Edit' });
      expect(res.status).toBe(400);
    });

    it('rejects moving an extra lesson to another course module', async () => {
      const res = await teacherAgent
        .patch(`/api/teacher/groups/${world.group1}/lessons/${groupAExtraLessonId}`)
        .send({ moduleId: otherModuleId });
      expect(res.status).toBe(403);
    });

    it('rejects editing a master course lesson via the group endpoint', async () => {
      const res = await teacherAgent
        .patch(`/api/teacher/groups/${world.group1}/lessons/${world.lesson1}`)
        .send({ title: 'Should Fail' });
      expect(res.status).toBe(403);
    });

    it('rejects editing Group A extra lesson via Group B endpoint', async () => {
      const res = await teacherAgent
        .patch(`/api/teacher/groups/${world.group2}/lessons/${groupAExtraLessonId}`)
        .send({ title: 'Cross Group Edit' });
      expect(res.status).toBe(403);
    });
  });

  describe('Deleting extra lessons', () => {
    it('rejects deleting a master course lesson via the group endpoint', async () => {
      const res = await teacherAgent.delete(
        `/api/teacher/groups/${world.group1}/lessons/${world.lesson1}`,
      );
      expect(res.status).toBe(403);
    });

    it('rejects deleting Group A extra lesson via Group B endpoint', async () => {
      const res = await teacherAgent.delete(
        `/api/teacher/groups/${world.group2}/lessons/${groupAExtraLessonId}`,
      );
      expect(res.status).toBe(403);
    });

    it('rejects deleting a group extra lesson via master lesson endpoint', async () => {
      const res = await teacherAgent.delete(`/api/teacher/lessons/${groupAExtraLessonId}`);
      expect(res.status).toBe(400);
    });

    it('rejects deleting a module that contains group extra lessons', async () => {
      const res = await teacherAgent.delete(`/api/teacher/modules/${module2Id}`);
      expect(res.status).toBe(400);
    });

    it('deletes a group extra lesson via its own group endpoint', async () => {
      const res = await teacherAgent.delete(
        `/api/teacher/groups/${world.group1}/lessons/${groupAExtraLessonId}`,
      );
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);

      const pacing = await teacherAgent.get(`/api/teacher/groups/${world.group1}/pacing`);
      expect(pacing.body.lessons.find((l: any) => l.id === groupAExtraLessonId)).toBeUndefined();
    });
  });
});
