import type {
  Attachment,
  CertificateDto,
  Course,
  GradeItem,
  Group,
  GroupEntryCode,
  HomeworkDto,
  HomeworkSubmissionDto,
  InboxItem,
  Lesson,
  LiveSessionDto,
  LiveSessionJoinDto,
  ManualGradeCell,
  ManualGradeColumn,
  Module,
  QuestionBankItemDto,
  QuestionType,
  QuizAttempt,
  Role,
  TaughtGrade,
  TeacherNotificationRuleDto,
  TeacherReviewItem,
  TeacherTheme,
  TelegramTargetDto,
  User,
} from '../../../shared/api';

export type DemoRole = Extract<Role, 'TEACHER' | 'STUDENT' | 'PARENT'>;

export interface DemoQuestion {
  id: string;
  questionType: QuestionType;
  prompt: string;
  imageUrl: string | null;
  imageKey: string | null;
  options: string[] | null;
  correctAnswer: string;
  points: number;
  explanation?: string | null;
}

export interface DemoQuiz {
  id: string;
  lessonId: string | null;
  moduleId: string | null;
  courseId: string | null;
  title: string;
  displayOrder: number;
  questions: DemoQuestion[];
}

export interface DemoStudent {
  id: string;
  name: string;
  email: string;
  phoneNumber: string;
  gradeId: string;
  monitoringCode: string;
  createdAt: string;
}

export interface DemoParentReport {
  id: string;
  studentId: string;
  message: string;
  createdAt: string;
}

export interface DemoLessonAccess {
  groupId: string;
  lessonId: string;
  unlocked: boolean;
  overridden: boolean;
  hidden: boolean;
}

export interface DemoQuizVisibility {
  groupId: string;
  quizId: string;
  hidden: boolean;
}

export interface DemoLessonCompletion {
  studentId: string;
  lessonId: string;
  completedAt: string;
}

export interface DemoAttendanceRecord {
  groupId: string;
  lessonId: string;
  studentId: string;
  isPresent: boolean;
  markedAt: string;
}

export interface DemoHomeworkGroupAccess {
  id: string;
  groupId: string;
  homeworkId: string;
  dueDate: string | null;
  isHidden: boolean;
  createdAt: string;
}

export interface DemoNotification extends InboxItem {
  userId: string;
}

export interface DemoState {
  version: 1;
  activeRole: DemoRole;
  activeStudentId: string;
  teacher: User;
  parent: User;
  students: DemoStudent[];
  parentChildLinks: Array<{ parentId: string; studentId: string }>;
  parentReports: DemoParentReport[];
  courses: Course[];
  groups: Group[];
  enrollments: Array<{ groupId: string; studentId: string; joinedAt: string }>;
  entryCodes: GroupEntryCode[];
  modules: Module[];
  lessons: Lesson[];
  lessonAccess: DemoLessonAccess[];
  lessonCompletions: DemoLessonCompletion[];
  attachments: Attachment[];
  quizzes: DemoQuiz[];
  quizVisibility: DemoQuizVisibility[];
  quizAttempts: QuizAttempt[];
  homeworks: HomeworkDto[];
  homeworkGroupAccess: DemoHomeworkGroupAccess[];
  homeworkSubmissions: HomeworkSubmissionDto[];
  manualColumns: ManualGradeColumn[];
  manualCells: ManualGradeCell[];
  attendance: DemoAttendanceRecord[];
  liveSessions: LiveSessionDto[];
  liveSessionJoins: LiveSessionJoinDto[];
  notifications: DemoNotification[];
  certificates?: CertificateDto[];
  questionBank?: QuestionBankItemDto[];
  reviews?: TeacherReviewItem[];
  notificationRules?: TeacherNotificationRuleDto[];
  telegramTargets?: TelegramTargetDto[];
}

export const DEMO_TEACHER_ID = 'demo-teacher-1';
export const DEMO_STUDENT_ID = 'demo-student-1';
export const DEMO_PARENT_ID = 'demo-parent-1';
export const DEMO_TEACHER_SLUG = 'demo-teacher';

export const DEMO_TAUGHT_GRADES: GradeItem[] = [
  { id: 'grade-10', name: 'Grade 10', nameAr: 'الصف العاشر', nameEn: 'Grade 10', country: 'OTHER', displayOrder: 10 },
  { id: 'grade-11', name: 'Grade 11', nameAr: 'الصف الحادي عشر', nameEn: 'Grade 11', country: 'OTHER', displayOrder: 11 },
  { id: 'grade-12', name: 'Grade 12', nameAr: 'الصف الثاني عشر', nameEn: 'Grade 12', country: 'OTHER', displayOrder: 12 },
];

export const DEMO_GRADES: GradeItem[] = [
  { id: 'grade-7', name: 'Grade 7', nameAr: 'الصف السابع', nameEn: 'Grade 7', country: 'OTHER', displayOrder: 7 },
  { id: 'grade-8', name: 'Grade 8', nameAr: 'الصف الثامن', nameEn: 'Grade 8', country: 'OTHER', displayOrder: 8 },
  { id: 'grade-9', name: 'Grade 9', nameAr: 'الصف التاسع', nameEn: 'Grade 9', country: 'OTHER', displayOrder: 9 },
  ...DEMO_TAUGHT_GRADES,
];

export const DEMO_CATEGORIES = [
  { id: 'cat-physics', name: 'Physics', nameAr: 'الفيزياء', nameEn: 'Physics' },
  { id: 'cat-math', name: 'Math', nameAr: 'الرياضيات', nameEn: 'Math' },
  { id: 'cat-sciences', name: 'Sciences', nameAr: 'العلوم', nameEn: 'Sciences' },
  { id: 'cat-english', name: 'English', nameAr: 'الإنجليزية', nameEn: 'English' },
];

export const DEMO_SEMESTERS = [
  { id: 'sem-1', name: 'الفصل الدراسي الأول' },
  { id: 'sem-2', name: 'الفصل الدراسي الثاني' },
];

function localTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function createDemoSeed(role: DemoRole = 'TEACHER'): DemoState {
  const teacherTimezone = localTimezone();
  const now = Date.now();
  const nowDate = new Date(now);
  const isoOffset = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  const todayUtcAt = (hour: number) =>
    new Date(
      Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate(), hour, 0, 0),
    ).toISOString();
  const baseCreated = isoOffset(-60 * 24 * 14);
  const onboardedAt = isoOffset(-60 * 24 * 14);

  const teacherTheme: TeacherTheme = {
    layout: 'banner',
    primary: '#0F766E',
    secondary: '#EA580C',
    marquee: 'أهلاً بكم في منصة أ. أحمد الشريف للفيزياء — التسجيل مفتوح للمجموعات الصباحية والمسائية',
    arabicFont: 'cairo',
    englishFont: 'dm-sans',
  };

  const teacher: User = {
    id: DEMO_TEACHER_ID,
    name: 'أ. أحمد الشريف',
    email: 'ahmed.alsharif@demo.emtyazapp.com',
    emailVerified: true,
    googleCalendarEmail: null,
    phoneNumber: '+99900000000',
    phoneNumberVerified: true,
    role: 'TEACHER',
    country: 'OTHER',
    courseFocus: 'ACADEMIC',
    onboardingCompletedAt: onboardedAt,
    taughtGrades: DEMO_TAUGHT_GRADES,
    monitoringCode: null,
    landingSlug: DEMO_TEACHER_SLUG,
    landingBio:
      'أ. أحمد الشريف — الفيزياء. خبرة ١٢ عاماً في تدريس مناهج الفيزياء للمرحلة الثانوية بأسلوب مبسط وتطبيقات عملية واختبارات فورية.',
    landingTheme: teacherTheme,
    landingPublished: true,
    isTopTeacher: true,
    isActive: true,
    mustChangePassword: false,
    dateOfBirth: null,
    subjectCategoryId: 'cat-physics',
    gradeId: null,
    createdAt: baseCreated,
    updatedAt: baseCreated,
  };

  const parent: User = {
    id: DEMO_PARENT_ID,
    name: 'ولي أمر: والد الطالب يوسف',
    email: 'parent.yousef@demo.emtyazapp.com',
    emailVerified: true,
    phoneNumber: '+99900000101',
    phoneNumberVerified: true,
    role: 'PARENT',
    country: 'OTHER',
    onboardingCompletedAt: onboardedAt,
    monitoringCode: null,
    landingSlug: null,
    landingBio: null,
    landingTheme: null,
    landingPublished: false,
    isTopTeacher: false,
    isActive: true,
    mustChangePassword: false,
    dateOfBirth: null,
    subjectCategoryId: null,
    gradeId: null,
    createdAt: baseCreated,
    updatedAt: baseCreated,
  };

  const students: DemoStudent[] = [
    {
      id: 'demo-student-1',
      name: 'يوسف سالم',
      email: 'yousef.salem@demo.emtyazapp.com',
      phoneNumber: '+99900000001',
      gradeId: 'grade-11',
      monitoringCode: 'DEMO2026',
      createdAt: isoOffset(-60 * 24 * 12),
    },
    {
      id: 'demo-student-2',
      name: 'سارة محمد',
      email: 'sara.mohammed@demo.emtyazapp.com',
      phoneNumber: '+99900000002',
      gradeId: 'grade-11',
      monitoringCode: 'SARA2026',
      createdAt: isoOffset(-60 * 24 * 12),
    },
    {
      id: 'demo-student-3',
      name: 'عمر خالد',
      email: 'omar.khaled@demo.emtyazapp.com',
      phoneNumber: '+99900000003',
      gradeId: 'grade-11',
      monitoringCode: 'OMAR2026',
      createdAt: isoOffset(-60 * 24 * 11),
    },
    {
      id: 'demo-student-4',
      name: 'مريم عبدالله',
      email: 'mariam.abdullah@demo.emtyazapp.com',
      phoneNumber: '+99900000004',
      gradeId: 'grade-11',
      monitoringCode: 'MARY2026',
      createdAt: isoOffset(-60 * 24 * 10),
    },
    {
      id: 'demo-student-5',
      name: 'طارق ناصر',
      email: 'tariq.nasser@demo.emtyazapp.com',
      phoneNumber: '+99900000005',
      gradeId: 'grade-11',
      monitoringCode: 'TARQ2026',
      createdAt: isoOffset(-60 * 24 * 10),
    },
    {
      id: 'demo-student-6',
      name: 'فاطمة علي',
      email: 'fatma.ali@demo.emtyazapp.com',
      phoneNumber: '+99900000006',
      gradeId: 'grade-11',
      monitoringCode: 'FATM2026',
      createdAt: isoOffset(-60 * 24 * 9),
    },
    {
      id: 'demo-student-7',
      name: 'مازن سعيد',
      email: 'mazen.saeed@demo.emtyazapp.com',
      phoneNumber: '+99900000007',
      gradeId: 'grade-11',
      monitoringCode: 'MAZN2026',
      createdAt: isoOffset(-60 * 24 * 9),
    },
    {
      id: 'demo-student-8',
      name: 'نور حمد',
      email: 'noor.hamad@demo.emtyazapp.com',
      phoneNumber: '+99900000008',
      gradeId: 'grade-11',
      monitoringCode: 'NOOR2026',
      createdAt: isoOffset(-60 * 24 * 8),
    },
  ];

  const courses: Course[] = [
    {
      id: 'demo-course-1',
      title: 'الفيزياء — الصف الحادي عشر (الفصل الأول)',
      description:
        'شرح منهجي شامل لوحدتي الحركة في خط مستقيم وقوانين نيوتن، مع ملخصات مركزة، واجبات منزلية، واختبارات تفاعلية تصحّح تلقائياً.',
      courseType: 'ACADEMIC',
      teacherId: DEMO_TEACHER_ID,
      gradeId: 'grade-11',
      semester: 'الفصل الدراسي الأول',
      categoryId: 'cat-physics',
      image: null,
      previewUrl: null,
      isPublished: true,
      createdAt: baseCreated,
    },
  ];

  const groups: Group[] = [
    {
      id: 'demo-group-1',
      courseId: 'demo-course-1',
      name: 'المجموعة الصباحية',
      joinCode: 'PHY101',
      days: 'Sun, Tue',
      time: '09:00',
      whatsappMessage: 'أهلاً بكم في المجموعة الصباحية للفيزياء مع أ. أحمد الشريف! رمز الانضمام: ',
      requiresEntryCode: true,
      unlockAllByDefault: false,
      isActive: true,
      createdAt: isoOffset(-60 * 24 * 13),
    },
    {
      id: 'demo-group-2',
      courseId: 'demo-course-1',
      name: 'المجموعة المسائية',
      joinCode: 'PHY202',
      days: 'Mon, Wed',
      time: '17:30',
      whatsappMessage: 'أهلاً بكم في المجموعة المسائية للفيزياء مع أ. أحمد الشريف! رمز الانضمام: ',
      requiresEntryCode: false,
      unlockAllByDefault: false,
      isActive: true,
      createdAt: isoOffset(-60 * 24 * 12),
    },
  ];

  const enrollments = [
    { groupId: 'demo-group-1', studentId: 'demo-student-1', joinedAt: isoOffset(-60 * 24 * 12) },
    { groupId: 'demo-group-1', studentId: 'demo-student-2', joinedAt: isoOffset(-60 * 24 * 12) },
    { groupId: 'demo-group-1', studentId: 'demo-student-3', joinedAt: isoOffset(-60 * 24 * 11) },
    { groupId: 'demo-group-1', studentId: 'demo-student-4', joinedAt: isoOffset(-60 * 24 * 10) },
    { groupId: 'demo-group-1', studentId: 'demo-student-5', joinedAt: isoOffset(-60 * 24 * 10) },
    { groupId: 'demo-group-2', studentId: 'demo-student-6', joinedAt: isoOffset(-60 * 24 * 9) },
    { groupId: 'demo-group-2', studentId: 'demo-student-7', joinedAt: isoOffset(-60 * 24 * 9) },
    { groupId: 'demo-group-2', studentId: 'demo-student-8', joinedAt: isoOffset(-60 * 24 * 8) },
  ];

  const entryCodes: GroupEntryCode[] = [
    {
      id: 'demo-code-1',
      groupId: 'demo-group-1',
      code: 'PHY26A',
      maxUses: 10,
      usedCount: 5,
      usedUp: false,
      createdAt: isoOffset(-60 * 24 * 12),
      uses: students.slice(0, 5).map((s, idx) => ({
        studentId: s.id,
        name: s.name,
        phoneNumber: s.phoneNumber,
        usedAt: isoOffset(-60 * 24 * (12 - idx)),
      })),
    },
    {
      id: 'demo-code-2',
      groupId: 'demo-group-1',
      code: 'PHY26B',
      maxUses: 5,
      usedCount: 0,
      usedUp: false,
      createdAt: isoOffset(-60 * 24 * 5),
      uses: [],
    },
  ];

  const modules: Module[] = [
    {
      id: 'demo-mod-1',
      courseId: 'demo-course-1',
      title: 'الوحدة الأولى: الحركة في خط مستقيم',
      displayOrder: 0,
    },
    {
      id: 'demo-mod-2',
      courseId: 'demo-course-1',
      title: 'الوحدة الثانية: قوانين نيوتن للحركة',
      displayOrder: 1,
    },
  ];

  const lessons: Lesson[] = [
    {
      id: 'demo-lesson-1',
      moduleId: 'demo-mod-1',
      groupId: null,
      title: 'الدرس الأول: الإزاحة والسرعة المتجهة',
      content:
        'الإزاحة (Δx) هي التغير في موضع الجسم باتجاه محدد وتُقاس بالمتر (m)، وهي كمية متجهة بخلاف المسافة القياسية.\n\nالسرعة المتجهة المتوسطة:\nv = Δx / Δt\n\nمثال تطبيقي: تحركت سيارة مسافة 120 متراً شرقاً خلال 15 ثانية، إذن سرعتها المتجهة المتوسطة = 120 / 15 = 8 m/s شرقاً.',
      displayOrder: 0,
      createdAt: isoOffset(-60 * 24 * 12),
    },
    {
      id: 'demo-lesson-2',
      moduleId: 'demo-mod-1',
      groupId: null,
      title: 'الدرس الثاني: التسارع المنتظم ومعادلات الحركة',
      content:
        'التسارع (a) هو معدل تغير السرعة المتجهة بالنسبة للزمن: a = (v - u) / t، ويُقاس بوحدة m/s².\n\nمعادلات الحركة بتسارع منتظم:\n1) v = u + at\n2) Δx = ut + ½at²\n3) v² = u² + 2aΔx\n\nتأكد من حل الاختبار التفاعلي المكون من 5 أسئلة بعد قراءة المعادلات.',
      displayOrder: 1,
      createdAt: isoOffset(-60 * 24 * 9),
    },
    {
      id: 'demo-lesson-3',
      moduleId: 'demo-mod-2',
      groupId: null,
      title: 'الدرس الثالث: القانون الأول والثاني لنيوتن',
      content:
        'القانون الأول (القصور الذاتي): يبقى الجسم على حالته من السكون أو الحركة المنتظمة في خط مستقيم ما لم تؤثر عليه قوة محصلة.\n\nالقانون الثاني: تتناسب القوة المحصلة طردياً مع التسارع:\nF = m · a',
      displayOrder: 0,
      createdAt: isoOffset(-60 * 24 * 5),
    },
    {
      id: 'demo-lesson-4',
      moduleId: 'demo-mod-2',
      groupId: null,
      title: 'الدرس الرابع: القانون الثالث وتطبيقات القوى',
      content:
        'لكل فعل رد فعل مساوٍ له في المقدار ومعاكس له في الاتجاه، وتؤثر القوتان في جسمين مختلفين.\n\nتطبيقات: قوة الشد في الحبال، القوة العمودية، وحركة المصاعد.',
      displayOrder: 1,
      createdAt: isoOffset(-60 * 24 * 2),
    },
  ];

  // 3 unlocked, 1 locked (demo-lesson-4) for drip-unlock demonstration
  const lessonAccess: DemoLessonAccess[] = [
    { groupId: 'demo-group-1', lessonId: 'demo-lesson-1', unlocked: true, overridden: false, hidden: false },
    { groupId: 'demo-group-1', lessonId: 'demo-lesson-2', unlocked: true, overridden: false, hidden: false },
    { groupId: 'demo-group-1', lessonId: 'demo-lesson-3', unlocked: true, overridden: true, hidden: false },
    { groupId: 'demo-group-1', lessonId: 'demo-lesson-4', unlocked: false, overridden: false, hidden: false },
    { groupId: 'demo-group-2', lessonId: 'demo-lesson-1', unlocked: true, overridden: false, hidden: false },
    { groupId: 'demo-group-2', lessonId: 'demo-lesson-2', unlocked: true, overridden: false, hidden: false },
    { groupId: 'demo-group-2', lessonId: 'demo-lesson-3', unlocked: true, overridden: false, hidden: false },
    { groupId: 'demo-group-2', lessonId: 'demo-lesson-4', unlocked: false, overridden: false, hidden: false },
  ];

  const lessonCompletions: DemoLessonCompletion[] = [
    { studentId: 'demo-student-1', lessonId: 'demo-lesson-1', completedAt: isoOffset(-60 * 24 * 8) },
    { studentId: 'demo-student-2', lessonId: 'demo-lesson-1', completedAt: isoOffset(-60 * 24 * 8) },
    { studentId: 'demo-student-2', lessonId: 'demo-lesson-2', completedAt: isoOffset(-60 * 24 * 5) },
    { studentId: 'demo-student-3', lessonId: 'demo-lesson-1', completedAt: isoOffset(-60 * 24 * 8) },
    { studentId: 'demo-student-3', lessonId: 'demo-lesson-2', completedAt: isoOffset(-60 * 24 * 4) },
    { studentId: 'demo-student-3', lessonId: 'demo-lesson-3', completedAt: isoOffset(-60 * 24 * 2) },
    { studentId: 'demo-student-4', lessonId: 'demo-lesson-1', completedAt: isoOffset(-60 * 24 * 7) },
    { studentId: 'demo-student-6', lessonId: 'demo-lesson-1', completedAt: isoOffset(-60 * 24 * 6) },
    { studentId: 'demo-student-6', lessonId: 'demo-lesson-2', completedAt: isoOffset(-60 * 24 * 4) },
    { studentId: 'demo-student-7', lessonId: 'demo-lesson-1', completedAt: isoOffset(-60 * 24 * 6) },
  ];

  const attachments: Attachment[] = [
    {
      id: 'demo-att-1',
      lessonId: 'demo-lesson-1',
      groupId: null,
      title: 'محاكاة تفاعلية: الحركة والسرعة (PhET)',
      r2ObjectKey: null,
      url: 'https://phet.colorado.edu/sims/html/moving-man/latest/moving-man_all.html',
      fileType: 'LINK',
      provider: 'R2',
      externalId: null,
      liveSessionId: null,
      fileSizeBytes: null,
      mimeType: null,
      createdAt: isoOffset(-60 * 24 * 12),
    },
    {
      id: 'demo-att-2',
      lessonId: 'demo-lesson-2',
      groupId: null,
      title: 'ورقة القوانين: معادلات التسارع المنتظم',
      r2ObjectKey: null,
      url: 'https://phet.colorado.edu/sims/html/forces-and-motion-basics/latest/forces-and-motion-basics_all.html',
      fileType: 'LINK',
      provider: 'R2',
      externalId: null,
      liveSessionId: null,
      fileSizeBytes: null,
      mimeType: null,
      createdAt: isoOffset(-60 * 24 * 9),
    },
  ];

  const quizzes: DemoQuiz[] = [
    {
      id: 'demo-quiz-1',
      lessonId: 'demo-lesson-1',
      moduleId: null,
      courseId: null,
      title: 'اختبار الدرس الأول: مفاهيم الحركة',
      displayOrder: 0,
      questions: [
        {
          id: 'dq1-1',
          questionType: 'MCQ',
          prompt: 'ما الوحدة الدولية لقياس السرعة المتجهة؟',
          imageUrl: null,
          imageKey: null,
          options: ['m/s', 'm/s²', 'N', 'kg·m'],
          correctAnswer: 'm/s',
          points: 4,
          explanation: 'السرعة تساوي الإزاحة (بالمتر) مقسومة على الزمن (بالثانية) أي m/s.',
        },
        {
          id: 'dq1-2',
          questionType: 'MCQ',
          prompt: 'قطع طالب إزاحة 60 متراً خلال 12 ثانية شمالاً. ما سرعته المتجهة المتوسطة؟',
          imageUrl: null,
          imageKey: null,
          options: ['5 m/s شمالاً', '12 m/s شمالاً', '72 m/s شمالاً', '0.2 m/s شمالاً'],
          correctAnswer: '5 m/s شمالاً',
          points: 4,
          explanation: 'v = Δx / Δt = 60 / 12 = 5 m/s شمالاً.',
        },
        {
          id: 'dq1-3',
          questionType: 'TRUE_FALSE',
          prompt: 'الإزاحة كمية فيزيائية متجهة تعتمد على نقطة البداية ونقطة النهاية فقط.',
          imageUrl: null,
          imageKey: null,
          options: null,
          correctAnswer: 'true',
          points: 2,
          explanation: 'صحيح؛ الإزاحة هي أقصر خط مستقيم متجه من نقطة البداية إلى النهاية.',
        },
      ],
    },
    {
      id: 'demo-quiz-2',
      lessonId: 'demo-lesson-2',
      moduleId: null,
      courseId: null,
      title: 'الاختبار التفاعلي: التسارع ومعادلات الحركة',
      displayOrder: 0,
      questions: [
        {
          id: 'dq2-1',
          questionType: 'MCQ',
          prompt: 'ما وحدة قياس التسارع في النظام الدولي للوحدات (SI)؟',
          imageUrl: null,
          imageKey: null,
          options: ['m/s²', 'm/s', 'N/m', 'kg/s'],
          correctAnswer: 'm/s²',
          points: 2,
          explanation: 'التسارع هو تغير السرعة (m/s) مقسوماً على الزمن (s)، فتكون وحدته m/s².',
        },
        {
          id: 'dq2-2',
          questionType: 'MCQ',
          prompt: 'انطلقت سيارة من السكون بتسارع منتظم 3 m/s² لمدة 4 ثوانٍ. ما سرعتها النهائية؟',
          imageUrl: null,
          imageKey: null,
          options: ['12 m/s', '7 m/s', '0.75 m/s', '24 m/s'],
          correctAnswer: '12 m/s',
          points: 2,
          explanation: 'باستخدام v = u + at: u = 0، إذن v = 0 + (3 × 4) = 12 m/s.',
        },
        {
          id: 'dq2-3',
          questionType: 'MCQ',
          prompt: 'عندما يتحرك جسم بسرعة متجهة ثابتة المقدار والاتجاه، فإن تسارعه يساوي:',
          imageUrl: null,
          imageKey: null,
          options: ['صفراً', '9.8 m/s²', '1 m/s²', 'قيمة سالبة دائماً'],
          correctAnswer: 'صفراً',
          points: 2,
          explanation: 'التسارع يساوي Δv / Δt، وبما أن السرعة ثابتة فإن Δv = 0 والتسارع = 0.',
        },
        {
          id: 'dq2-4',
          questionType: 'MCQ',
          prompt: 'يمثل الميل (Slope) في منحنى (السرعة المتجهة - الزمن):',
          imageUrl: null,
          imageKey: null,
          options: ['التسارع', 'الإزاحة', 'الزمن الدوري', 'الكتلة'],
          correctAnswer: 'التسارع',
          points: 2,
          explanation: 'الميل = المحور الصادي (Δv) / المحور السيني (Δt) = التسارع.',
        },
        {
          id: 'dq2-5',
          questionType: 'MCQ',
          prompt: 'سقط حجر سقوطاً حراً من السكون في مجال الجاذبية (g ≈ 10 m/s²). ما المسافة التي يقطعها خلال ثانيتين؟',
          imageUrl: null,
          imageKey: null,
          options: ['20 m', '10 m', '40 m', '5 m'],
          correctAnswer: '20 m',
          points: 2,
          explanation: 'Δx = ut + ½gt² = 0 + ½ × 10 × 2² = 20 m.',
        },
      ],
    },
  ];

  const quizVisibility: DemoQuizVisibility[] = [
    { groupId: 'demo-group-1', quizId: 'demo-quiz-1', hidden: false },
    { groupId: 'demo-group-1', quizId: 'demo-quiz-2', hidden: false },
    { groupId: 'demo-group-2', quizId: 'demo-quiz-1', hidden: false },
    { groupId: 'demo-group-2', quizId: 'demo-quiz-2', hidden: false },
  ];

  // Quiz 1 is completed by Yusuf (8/10) and classmates; Quiz 2 is open for Yusuf to take live!
  const quizAttempts: QuizAttempt[] = [
    {
      id: 'demo-attempt-1',
      quizId: 'demo-quiz-1',
      studentId: 'demo-student-1',
      groupId: 'demo-group-1',
      score: 8,
      maxScore: 10,
      answersJson: { 'dq1-1': 'm/s', 'dq1-2': '5 m/s شمالاً', 'dq1-3': 'false' },
      pending: false,
      writtenGrades: null,
      submittedAt: todayUtcAt(9),
    },
    {
      id: 'demo-attempt-2',
      quizId: 'demo-quiz-1',
      studentId: 'demo-student-2',
      groupId: 'demo-group-1',
      score: 10,
      maxScore: 10,
      answersJson: { 'dq1-1': 'm/s', 'dq1-2': '5 m/s شمالاً', 'dq1-3': 'true' },
      pending: false,
      writtenGrades: null,
      submittedAt: isoOffset(-60 * 24 * 7),
    },
    {
      id: 'demo-attempt-3',
      quizId: 'demo-quiz-1',
      studentId: 'demo-student-3',
      groupId: 'demo-group-1',
      score: 10,
      maxScore: 10,
      answersJson: { 'dq1-1': 'm/s', 'dq1-2': '5 m/s شمالاً', 'dq1-3': 'true' },
      pending: false,
      writtenGrades: null,
      submittedAt: isoOffset(-60 * 24 * 6),
    },
    {
      id: 'demo-attempt-4',
      quizId: 'demo-quiz-1',
      studentId: 'demo-student-4',
      groupId: 'demo-group-1',
      score: 6,
      maxScore: 10,
      answersJson: { 'dq1-1': 'm/s', 'dq1-2': '12 m/s شمالاً', 'dq1-3': 'true' },
      pending: false,
      writtenGrades: null,
      submittedAt: isoOffset(-60 * 24 * 6),
    },
    {
      id: 'demo-attempt-5',
      quizId: 'demo-quiz-2',
      studentId: 'demo-student-2',
      groupId: 'demo-group-1',
      score: 8,
      maxScore: 10,
      answersJson: {
        'dq2-1': 'm/s²',
        'dq2-2': '12 m/s',
        'dq2-3': 'صفراً',
        'dq2-4': 'التسارع',
        'dq2-5': '40 m',
      },
      pending: false,
      writtenGrades: null,
      submittedAt: isoOffset(-60 * 24 * 3),
    },
    {
      id: 'demo-attempt-6',
      quizId: 'demo-quiz-2',
      studentId: 'demo-student-3',
      groupId: 'demo-group-1',
      score: 10,
      maxScore: 10,
      answersJson: {
        'dq2-1': 'm/s²',
        'dq2-2': '12 m/s',
        'dq2-3': 'صفراً',
        'dq2-4': 'التسارع',
        'dq2-5': '20 m',
      },
      pending: false,
      writtenGrades: null,
      submittedAt: isoOffset(-60 * 24 * 3),
    },
    {
      id: 'demo-attempt-7',
      quizId: 'demo-quiz-1',
      studentId: 'demo-student-6',
      groupId: 'demo-group-2',
      score: 10,
      maxScore: 10,
      answersJson: { 'dq1-1': 'm/s', 'dq1-2': '5 m/s شمالاً', 'dq1-3': 'true' },
      pending: false,
      writtenGrades: null,
      submittedAt: isoOffset(-60 * 24 * 5),
    },
  ];

  const homeworks: HomeworkDto[] = [
    {
      id: 'demo-hw-1',
      lessonId: 'demo-lesson-1',
      groupId: null,
      title: 'واجب: مسائل الإزاحة والسرعة المتجهة',
      instructions:
        'تحرك عدّاء مسافة 400 متر شرقاً ثم عاد 100 متر غرباً خلال زمن كلي قدره 50 ثانية. احسب المسافة الكلية والإزاحة والسرعة المتجهة المتوسطة.',
      attachmentType: 'NONE',
      r2ObjectKey: null,
      url: null,
      fileSizeBytes: null,
      mimeType: null,
      maxScore: 10,
      displayOrder: 0,
      createdAt: isoOffset(-60 * 24 * 11),
    },
    {
      id: 'demo-hw-2',
      lessonId: 'demo-lesson-2',
      groupId: null,
      title: 'واجب: تطبيقات التسارع والسقوط الحر',
      instructions:
        'تتسارع دراجة من سرعة ابتدائية 4 m/s بتسارع ثابت 2 m/s² لمدة 6 ثوانٍ. أوجد السرعة النهائية والإزاحة المقطوعة.',
      attachmentType: 'NONE',
      r2ObjectKey: null,
      url: null,
      fileSizeBytes: null,
      mimeType: null,
      maxScore: 10,
      displayOrder: 0,
      createdAt: isoOffset(-60 * 24 * 4),
    },
  ];

  const homeworkGroupAccess: DemoHomeworkGroupAccess[] = [
    {
      id: 'demo-hwa-1',
      groupId: 'demo-group-1',
      homeworkId: 'demo-hw-1',
      dueDate: isoOffset(60 * 24 * 4),
      isHidden: false,
      createdAt: isoOffset(-60 * 24 * 11),
    },
    {
      id: 'demo-hwa-2',
      groupId: 'demo-group-1',
      homeworkId: 'demo-hw-2',
      dueDate: isoOffset(60 * 24 * 2),
      isHidden: false,
      createdAt: isoOffset(-60 * 24 * 4),
    },
    {
      id: 'demo-hwa-3',
      groupId: 'demo-group-2',
      homeworkId: 'demo-hw-1',
      dueDate: isoOffset(60 * 24 * 4),
      isHidden: false,
      createdAt: isoOffset(-60 * 24 * 11),
    },
  ];

  const homeworkSubmissions: HomeworkSubmissionDto[] = [
    {
      id: 'demo-hwsub-1',
      homeworkId: 'demo-hw-1',
      groupId: 'demo-group-1',
      studentId: 'demo-student-1',
      studentName: 'يوسف سالم',
      content: 'المسافة الكلية = 500 م، الإزاحة = 300 م شرقاً، السرعة المتجهة المتوسطة = 300 / 50 = 6 m/s شرقاً.',
      attachmentType: 'NONE',
      r2ObjectKey: null,
      url: null,
      fileSizeBytes: null,
      mimeType: null,
      status: 'GRADED',
      isLate: false,
      revisionCount: 0,
      score: 9,
      maxScore: 10,
      teacherFeedback: 'حل دقيق ومنظم يا يوسف! واصل هذا المستوى المتميز.',
      submittedAt: todayUtcAt(8),
      gradedAt: todayUtcAt(11),
    },
    {
      id: 'demo-hwsub-2',
      homeworkId: 'demo-hw-1',
      groupId: 'demo-group-1',
      studentId: 'demo-student-2',
      studentName: 'سارة محمد',
      content: 'المسافة = 500 متر، الإزاحة = 300 متر شرقاً، السرعة المتجهة = 6 m/s شرقاً.',
      attachmentType: 'NONE',
      r2ObjectKey: null,
      url: null,
      fileSizeBytes: null,
      mimeType: null,
      status: 'SUBMITTED',
      isLate: false,
      revisionCount: 0,
      score: null,
      maxScore: 10,
      teacherFeedback: null,
      submittedAt: isoOffset(-60 * 12),
      gradedAt: null,
    },
    {
      id: 'demo-hwsub-3',
      homeworkId: 'demo-hw-1',
      groupId: 'demo-group-1',
      studentId: 'demo-student-3',
      studentName: 'عمر خالد',
      content: 'الإزاحة = 400 - 100 = 300 م شرقاً، السرعة = 6 m/s شرقاً.',
      attachmentType: 'NONE',
      r2ObjectKey: null,
      url: null,
      fileSizeBytes: null,
      mimeType: null,
      status: 'GRADED',
      isLate: false,
      revisionCount: 0,
      score: 10,
      maxScore: 10,
      teacherFeedback: 'إجابة نموذجية.',
      submittedAt: isoOffset(-60 * 24 * 7),
      gradedAt: isoOffset(-60 * 24 * 6),
    },
  ];

  const manualColumns: ManualGradeColumn[] = [
    {
      id: 'demo-col-1',
      groupId: 'demo-group-1',
      title: 'المشاركة والتفاعل',
      maxScore: 10,
      displayOrder: 0,
      createdAt: isoOffset(-60 * 24 * 10),
    },
    {
      id: 'demo-col-2',
      groupId: 'demo-group-2',
      title: 'المشاركة والتفاعل',
      maxScore: 10,
      displayOrder: 0,
      createdAt: isoOffset(-60 * 24 * 10),
    },
  ];

  const manualCells: ManualGradeCell[] = [
    { columnId: 'demo-col-1', studentId: 'demo-student-1', score: 9, note: 'مشاركة فعّالة' },
    { columnId: 'demo-col-1', studentId: 'demo-student-2', score: 10, note: null },
    { columnId: 'demo-col-1', studentId: 'demo-student-3', score: 9, note: null },
    { columnId: 'demo-col-1', studentId: 'demo-student-4', score: 8, note: null },
    { columnId: 'demo-col-1', studentId: 'demo-student-5', score: 7, note: null },
    { columnId: 'demo-col-2', studentId: 'demo-student-6', score: 10, note: null },
    { columnId: 'demo-col-2', studentId: 'demo-student-7', score: 8, note: null },
    { columnId: 'demo-col-2', studentId: 'demo-student-8', score: 9, note: null },
  ];

  const attendance: DemoAttendanceRecord[] = [
    { groupId: 'demo-group-1', lessonId: 'demo-lesson-1', studentId: 'demo-student-1', isPresent: true, markedAt: todayUtcAt(7) },
    { groupId: 'demo-group-1', lessonId: 'demo-lesson-1', studentId: 'demo-student-2', isPresent: true, markedAt: isoOffset(-60 * 24 * 10) },
    { groupId: 'demo-group-1', lessonId: 'demo-lesson-1', studentId: 'demo-student-3', isPresent: true, markedAt: isoOffset(-60 * 24 * 10) },
    { groupId: 'demo-group-1', lessonId: 'demo-lesson-1', studentId: 'demo-student-4', isPresent: true, markedAt: isoOffset(-60 * 24 * 10) },
    { groupId: 'demo-group-1', lessonId: 'demo-lesson-1', studentId: 'demo-student-5', isPresent: false, markedAt: isoOffset(-60 * 24 * 10) },
    { groupId: 'demo-group-1', lessonId: 'demo-lesson-2', studentId: 'demo-student-2', isPresent: true, markedAt: isoOffset(-60 * 24 * 3) },
    { groupId: 'demo-group-1', lessonId: 'demo-lesson-2', studentId: 'demo-student-3', isPresent: true, markedAt: isoOffset(-60 * 24 * 3) },
    { groupId: 'demo-group-2', lessonId: 'demo-lesson-1', studentId: 'demo-student-6', isPresent: true, markedAt: isoOffset(-60 * 24 * 9) },
    { groupId: 'demo-group-2', lessonId: 'demo-lesson-1', studentId: 'demo-student-7', isPresent: true, markedAt: isoOffset(-60 * 24 * 9) },
    { groupId: 'demo-group-2', lessonId: 'demo-lesson-1', studentId: 'demo-student-8', isPresent: true, markedAt: isoOffset(-60 * 24 * 9) },
  ];

  const liveSessions: LiveSessionDto[] = [
    {
      id: 'demo-live-1',
      groupId: 'demo-group-1',
      teacherId: DEMO_TEACHER_ID,
      lessonId: 'demo-lesson-2',
      lessonTitle: 'الدرس الثاني: التسارع المنتظم ومعادلات الحركة',
      groupName: 'المجموعة الصباحية',
      courseId: 'demo-course-1',
      courseTitle: 'الفيزياء — الصف الحادي عشر (الفصل الأول)',
      teacherName: 'أ. أحمد الشريف',
      title: 'حصة مراجعة وحل مسائل التسارع — Google Meet',
      meetingUrl: 'https://meet.google.com/emt-demo-phy',
      source: 'manual',
      cohostStatus: 'NOT_APPLICABLE',
      recordingSyncStatus: 'NOT_APPLICABLE',
      recordingSyncAttempts: 0,
      recordingSyncNextAt: null,
      recordingLastError: null,
      recordingSyncedAt: null,
      startsAt: isoOffset(-15),
      endsAt: isoOffset(45),
      teacherTimezone,
      autoMarkAttendance: true,
      joinCount: 2,
      createdAt: isoOffset(-60 * 24),
      updatedAt: isoOffset(-60 * 24),
    },
    {
      id: 'demo-live-2',
      groupId: 'demo-group-2',
      teacherId: DEMO_TEACHER_ID,
      lessonId: 'demo-lesson-3',
      lessonTitle: 'الدرس الثالث: القانون الأول والثاني لنيوتن',
      groupName: 'المجموعة المسائية',
      courseId: 'demo-course-1',
      courseTitle: 'الفيزياء — الصف الحادي عشر (الفصل الأول)',
      teacherName: 'أ. أحمد الشريف',
      title: 'شرح قوانين نيوتن للحركة — بث مباشر',
      meetingUrl: 'https://meet.google.com/emt-demo-phy2',
      source: 'manual',
      cohostStatus: 'NOT_APPLICABLE',
      recordingSyncStatus: 'NOT_APPLICABLE',
      recordingSyncAttempts: 0,
      recordingSyncNextAt: null,
      recordingLastError: null,
      recordingSyncedAt: null,
      startsAt: isoOffset(60 * 24),
      endsAt: isoOffset(60 * 25),
      teacherTimezone,
      autoMarkAttendance: true,
      joinCount: 0,
      createdAt: isoOffset(-60 * 12),
      updatedAt: isoOffset(-60 * 12),
    },
  ];

  const liveSessionJoins: LiveSessionJoinDto[] = [
    {
      id: 'demo-join-1',
      sessionId: 'demo-live-1',
      studentId: 'demo-student-2',
      studentName: 'سارة محمد',
      studentPhone: '+99900000002',
      joinedAt: isoOffset(-12),
    },
    {
      id: 'demo-join-2',
      sessionId: 'demo-live-1',
      studentId: 'demo-student-3',
      studentName: 'عمر خالد',
      studentPhone: '+99900000003',
      joinedAt: isoOffset(-10),
    },
  ];

  const parentReports: DemoParentReport[] = [
    {
      id: 'demo-report-1',
      studentId: DEMO_STUDENT_ID,
      message: 'ملخص أسبوعي: حضر يوسف الدرس الأول وأتمّ واجب الإزاحة والسرعة بدرجة 9/10.',
      createdAt: isoOffset(-60 * 24 * 5),
    },
    {
      id: 'demo-report-2',
      studentId: DEMO_STUDENT_ID,
      message: 'تذكير: اختبار الدرس الثاني (التسارع ومعادلات الحركة) متاح الآن للطالب.',
      createdAt: isoOffset(-60 * 24),
    },
  ];

  const notifications: DemoNotification[] = [
    {
      id: 'demo-notif-t1',
      userId: DEMO_TEACHER_ID,
      type: 'HOMEWORK_SUBMITTED',
      message: 'سلّمت الطالبة سارة محمد واجب «مسائل الإزاحة والسرعة المتجهة» — بانتظار التصحيح.',
      readAt: null,
      createdAt: isoOffset(-60 * 12),
    },
    {
      id: 'demo-notif-s1',
      userId: DEMO_STUDENT_ID,
      type: 'LIVE_SESSION',
      message: 'الحصة المباشرة «حصة مراجعة وحل مسائل التسارع» بدأت الآن عبر Google Meet.',
      readAt: null,
      createdAt: isoOffset(-15),
    },
    {
      id: 'demo-notif-s2',
      userId: DEMO_STUDENT_ID,
      type: 'ANNOUNCEMENT',
      message: 'أ. أحمد الشريف: أحسنتم في واجب الإزاحة! لا تنسوا حل الاختبار التفاعلي للدرس الثاني.',
      readAt: isoOffset(-60 * 24 * 2),
      createdAt: isoOffset(-60 * 24 * 3),
    },
    {
      id: 'demo-notif-p1',
      userId: DEMO_PARENT_ID,
      type: 'REPORT',
      message: 'تم إصدار التقرير الأسبوعي للطالب يوسف سالم في مادة الفيزياء.',
      readAt: null,
      createdAt: isoOffset(-60 * 24),
    },
  ];

  const certificates: CertificateDto[] = [
    {
      id: 'demo-cert-1',
      verificationCode: 'EMT-DEMO-2026-01',
      teacherId: DEMO_TEACHER_ID,
      studentId: DEMO_STUDENT_ID,
      groupId: 'demo-group-1',
      courseId: 'demo-course-1',
      studentName: 'يوسف سالم',
      teacherName: 'أ. أحمد الشريف',
      courseTitle: 'الفيزياء — الصف الحادي عشر (الفصل الأول)',
      groupName: 'المجموعة الصباحية',
      scoreSummary: '96%',
      status: 'valid',
      issuedAt: isoOffset(-60 * 24 * 3),
      revokedAt: null,
      revokedReason: null,
      createdAt: isoOffset(-60 * 24 * 3),
    },
    {
      id: 'demo-cert-2',
      verificationCode: 'EMT-DEMO-2026-02',
      teacherId: DEMO_TEACHER_ID,
      studentId: DEMO_STUDENT_ID,
      groupId: 'demo-group-1',
      courseId: 'demo-course-1',
      studentName: 'يوسف سالم',
      teacherName: 'أ. أحمد الشريف',
      courseTitle: 'الوحدة الأولى: الحركة في خط مستقيم',
      groupName: 'المجموعة الصباحية',
      scoreSummary: null,
      status: 'valid',
      issuedAt: isoOffset(-60 * 24 * 10),
      revokedAt: null,
      revokedReason: null,
      createdAt: isoOffset(-60 * 24 * 10),
    },
  ];

  const questionBank: QuestionBankItemDto[] = [
    {
      id: 'demo-qb-1',
      teacherId: DEMO_TEACHER_ID,
      subject: 'الفيزياء',
      gradeId: 'grade-11',
      gradeName: 'Grade 11',
      difficulty: 'easy',
      tags: ['الحركة', 'الوحدة الأولى'],
      questionType: 'MCQ',
      prompt: 'ما الوحدة الدولية لقياس الإزاحة؟',
      imageKey: null,
      imageUrl: null,
      options: ['المتر (m)', 'المتر لكل ثانية (m/s)', 'النيوتن (N)', 'الجول (J)'],
      correctAnswer: 'المتر (m)',
      explanation: 'الإزاحة طول متجه، لذا تقاس بوحدة المتر (m) في النظام الدولي.',
      points: 2,
      createdAt: isoOffset(-60 * 24 * 12),
      updatedAt: isoOffset(-60 * 24 * 12),
    },
    {
      id: 'demo-qb-2',
      teacherId: DEMO_TEACHER_ID,
      subject: 'الفيزياء',
      gradeId: 'grade-11',
      gradeName: 'Grade 11',
      difficulty: 'medium',
      tags: ['التسارع', 'معادلات الحركة'],
      questionType: 'MCQ',
      prompt: 'تسارعت سيارة من 4 m/s إلى 16 m/s خلال 3 ثوانٍ. ما قيمة تسارعها؟',
      imageKey: null,
      imageUrl: null,
      options: ['4 m/s²', '6.67 m/s²', '12 m/s²', '3 m/s²'],
      correctAnswer: '4 m/s²',
      explanation: 'a = (v - u) / t = (16 - 4) / 3 = 4 m/s².',
      points: 3,
      createdAt: isoOffset(-60 * 24 * 11),
      updatedAt: isoOffset(-60 * 24 * 11),
    },
    {
      id: 'demo-qb-3',
      teacherId: DEMO_TEACHER_ID,
      subject: 'الفيزياء',
      gradeId: 'grade-11',
      gradeName: 'Grade 11',
      difficulty: 'easy',
      tags: ['نيوتن', 'القوى'],
      questionType: 'TRUE_FALSE',
      prompt: 'وفق القانون الأول لنيوتن، يبقى الجسم الساكن ساكناً ما لم تؤثر عليه قوة محصلة غير متزنة.',
      imageKey: null,
      imageUrl: null,
      options: null,
      correctAnswer: 'true',
      explanation: 'صحيح، هذا هو نص قانون القصور الذاتي.',
      points: 2,
      createdAt: isoOffset(-60 * 24 * 10),
      updatedAt: isoOffset(-60 * 24 * 10),
    },
    {
      id: 'demo-qb-4',
      teacherId: DEMO_TEACHER_ID,
      subject: 'الفيزياء',
      gradeId: 'grade-11',
      gradeName: 'Grade 11',
      difficulty: 'hard',
      tags: ['نيوتن', 'القوى', 'تطبيقات'],
      questionType: 'WRITTEN',
      prompt: 'اشرح لماذا يشعر ركاب الحافلة بالاندفاع نحو الأمام عند توقفها فجأة، مستعيناً بقانون نيوتن الأول.',
      imageKey: null,
      imageUrl: null,
      options: null,
      correctAnswer: 'لأن أجسام الركاب تميل بحكم القصور الذاتي إلى الاستمرار في حالتها الحركية نحو الأمام عند توقف الحافلة.',
      explanation: 'يتم تقييم الإجابة بناءً على ذكر مفهوم القصور الذاتي ومقاومة التغير في الحالة الحركية.',
      points: 5,
      createdAt: isoOffset(-60 * 24 * 9),
      updatedAt: isoOffset(-60 * 24 * 9),
    },
    {
      id: 'demo-qb-5',
      teacherId: DEMO_TEACHER_ID,
      subject: 'Physics',
      gradeId: 'grade-12',
      gradeName: 'Grade 12',
      difficulty: 'hard',
      tags: ['Momentum', 'Forces'],
      questionType: 'MCQ',
      prompt: 'A 2 kg object moves at 6 m/s. What is its linear momentum?',
      imageKey: null,
      imageUrl: null,
      options: ['12 kg·m/s', '3 kg·m/s', '8 kg·m/s', '36 kg·m/s'],
      correctAnswer: '12 kg·m/s',
      explanation: 'p = m × v = 2 × 6 = 12 kg·m/s.',
      points: 3,
      createdAt: isoOffset(-60 * 24 * 8),
      updatedAt: isoOffset(-60 * 24 * 8),
    },
    {
      id: 'demo-qb-6',
      teacherId: DEMO_TEACHER_ID,
      subject: 'الفيزياء',
      gradeId: 'grade-10',
      gradeName: 'Grade 10',
      difficulty: 'easy',
      tags: ['القياس', 'الوحدات'],
      questionType: 'MCQ',
      prompt: 'أي من الكميات التالية تُعد كمية قياسية؟',
      imageKey: null,
      imageUrl: null,
      options: ['المسافة', 'الإزاحة', 'السرعة المتجهة', 'التسارع'],
      correctAnswer: 'المسافة',
      explanation: 'المسافة تُحدد بالمقدار فقط دون اتجاه.',
      points: 2,
      createdAt: isoOffset(-60 * 24 * 7),
      updatedAt: isoOffset(-60 * 24 * 7),
    },
    {
      id: 'demo-qb-7',
      teacherId: DEMO_TEACHER_ID,
      subject: 'الفيزياء',
      gradeId: 'grade-12',
      gradeName: 'Grade 12',
      difficulty: 'medium',
      tags: ['الطاقة', 'الشغل'],
      questionType: 'TRUE_FALSE',
      prompt: 'لا يُبذل شغل فيزيائي عندما تكون القوة المؤثرة عمودية على اتجاه الإزاحة.',
      imageKey: null,
      imageUrl: null,
      options: null,
      correctAnswer: 'true',
      explanation: 'لأن W = F·d·cos(90°) = 0.',
      points: 2,
      createdAt: isoOffset(-60 * 24 * 6),
      updatedAt: isoOffset(-60 * 24 * 6),
    },
    {
      id: 'demo-qb-8',
      teacherId: DEMO_TEACHER_ID,
      subject: 'الرياضيات',
      gradeId: 'grade-10',
      gradeName: 'Grade 10',
      difficulty: 'medium',
      tags: ['المعادلات', 'الجبر'],
      questionType: 'WRITTEN',
      prompt: 'أوجد ميل الخط المستقيم المار بالنقطتين (2, 5) و (6, 17).',
      imageKey: null,
      imageUrl: null,
      options: null,
      correctAnswer: '3',
      explanation: 'الميل = (17 - 5) / (6 - 2) = 12 / 4 = 3.',
      points: 4,
      createdAt: isoOffset(-60 * 24 * 5),
      updatedAt: isoOffset(-60 * 24 * 5),
    },
  ];

  const reviews: TeacherReviewItem[] = [
    {
      id: 'demo-review-1',
      teacherId: DEMO_TEACHER_ID,
      studentId: 'demo-student-2',
      authorName: 'سارة محمد',
      authorRole: 'STUDENT',
      rating: 5,
      comment: 'شرح الأستاذ أحمد منظم جداً والأمثلة التفاعلية سهّلت علينا فهم معادلات الحركة بالكامل.',
      verified: true,
      status: 'APPROVED',
      createdAt: isoOffset(-60 * 24 * 2),
      updatedAt: isoOffset(-60 * 24 * 2),
    },
    {
      id: 'demo-review-2',
      teacherId: DEMO_TEACHER_ID,
      studentId: 'demo-student-3',
      authorName: 'عمر خالد',
      authorRole: 'STUDENT',
      rating: 5,
      comment: 'الاختبارات الفورية بعد كل درس ساعدتني في تثبيت القوانين قبل الامتحان.',
      verified: true,
      status: 'APPROVED',
      createdAt: isoOffset(-60 * 24 * 4),
      updatedAt: isoOffset(-60 * 24 * 4),
    },
    {
      id: 'demo-review-3',
      teacherId: DEMO_TEACHER_ID,
      studentId: 'demo-student-4',
      authorName: 'مريم عبدالله',
      authorRole: 'STUDENT',
      rating: 4,
      comment: 'أسلوب واضح ومبسط، خاصة في حل مسائل القوى والتسارع.',
      verified: true,
      status: 'APPROVED',
      createdAt: isoOffset(-60 * 24 * 6),
      updatedAt: isoOffset(-60 * 24 * 6),
    },
    {
      id: 'demo-review-4',
      teacherId: DEMO_TEACHER_ID,
      studentId: null,
      authorName: 'والدة الطالبة فاطمة',
      authorRole: 'PARENT',
      rating: 5,
      comment: 'متابعة ممتازة عبر تقارير ولي الأمر، ولاحظنا تحسناً واضحاً في درجات ابنتنا.',
      verified: true,
      status: 'APPROVED',
      createdAt: isoOffset(-60 * 24 * 8),
      updatedAt: isoOffset(-60 * 24 * 8),
    },
    {
      id: 'demo-review-5',
      teacherId: DEMO_TEACHER_ID,
      studentId: null,
      authorName: 'خالد كريم (دفعة 2025)',
      authorRole: 'TEACHER_ADDED',
      rating: 5,
      comment: 'حصلت على 97% في الفيزياء بفضل الله ثم المراجعات المركزة مع أ. أحمد.',
      verified: false,
      status: 'APPROVED',
      createdAt: isoOffset(-60 * 24 * 12),
      updatedAt: isoOffset(-60 * 24 * 12),
    },
    {
      id: 'demo-review-6',
      teacherId: DEMO_TEACHER_ID,
      studentId: 'demo-student-5',
      authorName: 'طارق ناصر',
      authorRole: 'STUDENT',
      rating: 4,
      comment: 'حصص المراجعة المباشرة مفيدة جداً قبل الاختبارات القصيرة.',
      verified: true,
      status: 'PENDING',
      createdAt: isoOffset(-60 * 14),
      updatedAt: isoOffset(-60 * 14),
    },
    {
      id: 'demo-review-7',
      teacherId: DEMO_TEACHER_ID,
      studentId: 'demo-student-6',
      authorName: 'فاطمة علي',
      authorRole: 'STUDENT',
      rating: 5,
      comment: 'أتمنى الاستمرار على نفس أسلوب أوراق القوانين الملخصة.',
      verified: true,
      status: 'PENDING',
      createdAt: isoOffset(-60 * 6),
      updatedAt: isoOffset(-60 * 6),
    },
    {
      id: 'demo-review-8',
      teacherId: DEMO_TEACHER_ID,
      studentId: null,
      authorName: 'تعليق أرشيفي تجريبي',
      authorRole: 'TEACHER_ADDED',
      rating: 3,
      comment: 'تقييم مخفي لا يظهر على الصفحة العامة للمعلم.',
      verified: false,
      status: 'HIDDEN',
      createdAt: isoOffset(-60 * 24 * 15),
      updatedAt: isoOffset(-60 * 24 * 15),
    },
  ];

  return {
    version: 1,
    activeRole: role,
    activeStudentId: DEMO_STUDENT_ID,
    teacher,
    parent,
    students,
    parentChildLinks: [{ parentId: DEMO_PARENT_ID, studentId: DEMO_STUDENT_ID }],
    parentReports,
    courses,
    groups,
    enrollments,
    entryCodes,
    modules,
    lessons,
    lessonAccess,
    lessonCompletions,
    attachments,
    quizzes,
    quizVisibility,
    quizAttempts,
    homeworks,
    homeworkGroupAccess,
    homeworkSubmissions,
    manualColumns,
    manualCells,
    attendance,
    liveSessions,
    liveSessionJoins,
    notifications,
    certificates,
    questionBank,
    reviews,
  };
}
