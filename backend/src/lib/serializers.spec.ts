import {
  serializeAttachment,
  serializeInboxItem,
  serializeLesson,
  serializePlan,
  serializePublicPlan,
  serializePublicTeacher,
  serializeQuestionBankItem,
  serializeStudentAttachment,
  serializeTeacherQuizQuestion,
  serializeTeacherSummary,
  serializeUser,
} from './serializers';

const date = new Date('2026-01-01T00:00:00.000Z');

describe('response serializers', () => {
  it('keeps only contract user fields', () => {
    const user = serializeUser({
      id: 'u1',
      name: 'Aisha',
      email: 'aisha@test.om',
      emailVerified: true,
      googleCalendarEmail: 'aisha.calendar@gmail.com',
      phoneNumber: null,
      phoneNumberVerified: null,
      image: 'avatars/u1/x.png',
      role: 'STUDENT',
      country: 'OM',
      adminRoleId: 'role-1',
      landingSlug: null,
      landingBio: null,
      landingBanner: 'banners/u1/x.png',
      landingTheme: null,
      landingPublished: false,
      isTopTeacher: true,
      isActive: true,
      monitoringCode: 'ABCDEFGH',
      dateOfBirth: null,
      subjectCategoryId: null,
      gradeId: null,
      createdAt: date,
      updatedAt: date,
      deletedAt: null,
    } as any);

    expect(user.createdAt).toBe(date.toISOString());
    expect(user.googleCalendarEmail).toBe('aisha.calendar@gmail.com');
    expect(user.monitoringCode).toBe('ABCDEFGH');
    expect(user.isTopTeacher).toBe(true);
    expect(user).not.toHaveProperty('adminRoleId');
    expect(user).not.toHaveProperty('image');
    expect(user).not.toHaveProperty('landingBanner');
    expect(user).not.toHaveProperty('deletedAt');
  });

  it('hides storage keys and inbox ownership', () => {
    const attachment = serializeStudentAttachment({
      id: 'a1',
      lessonId: 'l1',
      groupId: null,
      title: 'Worksheet',
      r2ObjectKey: 'courses/c/lessons/l/x.pdf',
      url: null,
      fileType: 'PDF',
      provider: 'GOOGLE_DRIVE',
      externalId: 'drive-file-123',
      liveSessionId: 'session-1',
      fileSizeBytes: 10,
      mimeType: 'application/pdf',
      createdAt: date,
    });
    expect(attachment).not.toHaveProperty('r2ObjectKey');
    expect(attachment.provider).toBe('GOOGLE_DRIVE');
    expect(attachment.externalId).toBe('drive-file-123');
    expect(attachment.liveSessionId).toBe('session-1');

    const teacherAttachment = serializeAttachment({
      id: 'a2',
      lessonId: 'l1',
      groupId: 'g1',
      title: 'Recording',
      r2ObjectKey: null,
      url: 'https://drive.google.com/file/d/1AbC_dEf-1234567890XYZ/view',
      fileType: 'VIDEO',
      provider: 'GOOGLE_DRIVE',
      externalId: '1AbC_dEf-1234567890XYZ',
      liveSessionId: 'session-2',
      fileSizeBytes: null,
      mimeType: 'video/mp4',
      createdAt: date,
    });
    expect(teacherAttachment.provider).toBe('GOOGLE_DRIVE');
    expect(teacherAttachment.externalId).toBe('1AbC_dEf-1234567890XYZ');
    expect(teacherAttachment.liveSessionId).toBe('session-2');

    const item = serializeInboxItem({
      id: 'n1',
      userId: 'u1',
      type: 'SYSTEM',
      message: 'Hello',
      readAt: null,
      createdAt: date,
    });
    expect(item).toEqual({
      id: 'n1',
      type: 'SYSTEM',
      message: 'Hello',
      readAt: null,
      createdAt: date.toISOString(),
    });
    expect(item).not.toHaveProperty('userId');
  });

  it('serializes public teacher and teacher summary with isTopTeacher', () => {
    const pub = serializePublicTeacher({
      name: 'Salim',
      email: 'salim@test.om',
      phoneNumber: '+96890000001',
      bio: 'Physics guru',
      subject: 'Physics',
      avatarUrl: '/api/public/teachers/salim/avatar',
      theme: null,
      bannerUrl: null,
      isTopTeacher: true,
    });
    expect(pub.isTopTeacher).toBe(true);
    expect(pub.name).toBe('Salim');

    const summary = serializeTeacherSummary({
      id: 't1',
      name: 'Salim',
      landingSlug: 'salim-physics',
      image: '/api/public/teachers/salim-physics/avatar',
      subject: 'Physics',
      landingBio: 'Bio',
      isTopTeacher: true,
    });
    expect(summary).toEqual({
      id: 't1',
      name: 'Salim',
      landingSlug: 'salim-physics',
      image: '/api/public/teachers/salim-physics/avatar',
      subject: 'Physics',
      landingBio: 'Bio',
      isTopTeacher: true,
    });
  });

  it('serializes billing plans with ISO date strings matching shared Plan contract', () => {
    const plan = serializePlan({
      id: 'p1',
      slug: 'pro',
      tierRank: 2,
      nameAr: 'احترافي',
      nameEn: 'Pro',
      descriptionAr: null,
      descriptionEn: null,
      monthlyPriceOmr: 10,
      yearlyMonthlyPriceOmr: 8,
      monthlyPriceEgp: 500,
      yearlyMonthlyPriceEgp: 400,
      monthlyPriceUsd: 25,
      yearlyMonthlyPriceUsd: 19,
      maxStudents: 100,
      maxStorageBytes: 5368709120,
      maxGroups: 10,
      googleMeetEnabled: true,
      maxMonthlyLiveSessions: 40,
      trialDays: 14,
      isPublic: true,
      isDefault: false,
      displayOrder: 2,
      createdAt: date,
      updatedAt: date,
    });
    expect(plan.createdAt).toBe(date.toISOString());
    expect(plan.updatedAt).toBe(date.toISOString());
    expect(plan.maxStorageBytes).toBe(5368709120);
    expect(plan.googleMeetEnabled).toBe(true);
    expect(plan.maxMonthlyLiveSessions).toBe(40);

    const publicPlan = serializePublicPlan({
      id: 'p2',
      slug: 'early-bird',
      tierRank: 3,
      nameAr: 'انطلاقة',
      nameEn: 'Early Bird',
      descriptionAr: null,
      descriptionEn: null,
      monthlyPriceOmr: 5,
      yearlyMonthlyPriceOmr: 5,
      monthlyPriceEgp: 300,
      yearlyMonthlyPriceEgp: 300,
      monthlyPriceUsd: 12,
      yearlyMonthlyPriceUsd: 10,
      maxStudents: 500,
      maxStorageBytes: 107374182400,
      maxGroups: null,
      googleMeetEnabled: true,
      maxMonthlyLiveSessions: null,
      trialDays: 30,
      isPublic: true,
      isDefault: false,
      displayOrder: 1,
      createdAt: date,
      updatedAt: date,
    });
    expect(publicPlan.googleMeetEnabled).toBe(true);
    expect(publicPlan.maxMonthlyLiveSessions).toBeNull();
  });

  it('serializes Lesson.groupId for both master and group-only lessons', () => {
    const masterLesson = serializeLesson({
      id: 'l1',
      moduleId: 'm1',
      groupId: null,
      title: 'Intro',
      content: null,
      displayOrder: 0,
      createdAt: date,
    });
    expect(masterLesson.groupId).toBeNull();

    const groupLesson = serializeLesson({
      id: 'l2',
      moduleId: 'm1',
      groupId: 'g1',
      title: 'Extra Session',
      content: 'Notes',
      displayOrder: 1,
      createdAt: date,
    });
    expect(groupLesson.groupId).toBe('g1');
  });

  it('serializes question bank items with imageKey/imageUrl and teacher quiz questions with explanation/bankItemId', () => {
    const bankItem = serializeQuestionBankItem(
      {
        id: 'qb-1',
        teacherId: 't1',
        subject: 'Physics',
        gradeId: 'g1',
        difficulty: 'medium',
        tags: ['optics'],
        questionType: 'MCQ',
        prompt: 'What bends light?',
        imageKey: 'question-bank/t1/lens.png',
        options: ['Lens', 'Wall'],
        correctAnswer: 'Lens',
        explanation: 'Refraction occurs in a lens.',
        points: 2,
        createdAt: date,
        updatedAt: date,
      },
      'Grade 10',
      'https://cdn.example/lens.png',
    );
    expect(bankItem.imageKey).toBe('question-bank/t1/lens.png');
    expect(bankItem.imageUrl).toBe('https://cdn.example/lens.png');
    expect(bankItem.gradeName).toBe('Grade 10');

    const question = serializeTeacherQuizQuestion(
      {
        id: 'qq-1',
        quizId: 'qz-1',
        bankItemId: 'qb-1',
        questionType: 'MCQ',
        prompt: 'What bends light?',
        imageKey: 'question-bank/t1/lens.png',
        options: ['Lens', 'Wall'],
        correctAnswer: 'Lens',
        explanation: 'Refraction occurs in a lens.',
        points: 2,
        displayOrder: 0,
      },
      'https://cdn.example/lens.png',
    );
    expect(question.explanation).toBe('Refraction occurs in a lens.');
    expect(question.bankItemId).toBe('qb-1');
    expect(question.imageUrl).toBe('https://cdn.example/lens.png');
  });
});
