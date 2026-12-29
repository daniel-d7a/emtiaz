import type {
  AdminAuditEntry,
  AdminCourseRow,
  AdminDeliveredReport,
  AdminGroupRow,
  AdminNotification,
  AdminParentChild,
  AdminParentLink,
  AdminParentProfile,
  AdminParentReport,
  AdminParentRow,
  AdminRole,
  AdminStudentGroup,
  AdminStudentProfile,
  AdminStudentRow,
  AdminTeacherRow,
  AdminUser,
  Attachment,
  CategoryItem,
  Course,
  GradeItem,
  Group,
  GroupHomeworkAccessDto,
  HomeworkAttachmentType,
  HomeworkDto,
  HomeworkSubmissionDto,
  HomeworkSubmissionStatus,
  ImpersonationInfo,
  InboxItem,
  Lesson,
  ManualGradeColumn,
  MeResponse,
  Module,
  Plan,
  PublicCourseCard,
  PublicCoursePage,
  PublicPlan,
  PublicSupport,
  PublicTeacher,
  PublicTeacherReview,
  QuestionBankItemDto,
  Quiz,
  QuizAttempt,
  QuizAttemptSessionDto,
  QuizQuestion,
  StudentAttachment,
  TaughtGrade,
  TeacherQuizQuestion,
  TeacherReviewItem,
  TeacherSummary,
  User,
} from '../../shared/api';
import { normalizeDays } from './days';
import type {
  adminRoles,
  categories,
  courses,
  grades,
  groupHomeworkAccess,
  groups,
  homework,
  homeworkSubmissions,
  inboxNotifications,
  lessonAttachments,
  lessons,
  manualGradeColumns,
  modules,
  notifications,
  plans,
  questionBankItems,
  quizAttempts,
  quizAttemptSessions,
  quizQuestions,
  quizzes,
  teacherReviews,
  users,
} from '../db/schema';

type UserRow = typeof users.$inferSelect;
type CourseRow = typeof courses.$inferSelect;
type GroupRow = typeof groups.$inferSelect;
type ModuleRow = typeof modules.$inferSelect;
type LessonRow = typeof lessons.$inferSelect;
type AttachmentRow = typeof lessonAttachments.$inferSelect;
type HomeworkRow = typeof homework.$inferSelect;
type GroupHomeworkAccessRow = typeof groupHomeworkAccess.$inferSelect;
type HomeworkSubmissionRow = typeof homeworkSubmissions.$inferSelect;
type QuizRow = typeof quizzes.$inferSelect;
type QuizQuestionRow = typeof quizQuestions.$inferSelect;
type QuizAttemptRow = typeof quizAttempts.$inferSelect;
type QuizAttemptSessionRow = typeof quizAttemptSessions.$inferSelect;
type QuestionBankItemRow = typeof questionBankItems.$inferSelect;
type ManualGradeColumnRow = typeof manualGradeColumns.$inferSelect;
type InboxRow = typeof inboxNotifications.$inferSelect;
type NotificationRow = typeof notifications.$inferSelect;
type AdminRoleRow = typeof adminRoles.$inferSelect;
type GradeRow = typeof grades.$inferSelect;
type CategoryRow = typeof categories.$inferSelect;
type PlanRow = typeof plans.$inferSelect;

const iso = (value: Date) => value.toISOString();
const isoOrNull = (value: Date | null) => (value ? value.toISOString() : null);

/** The shared User contract. Storage keys and role internals stay out. */
export function serializeUser(row: UserRow, taughtGrades?: TaughtGrade[]): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    emailVerified: row.emailVerified,
    googleCalendarEmail: row.googleCalendarEmail ?? null,
    phoneNumber: row.phoneNumber,
    phoneNumberVerified: row.phoneNumberVerified,
    role: row.role,
    country: row.country,
    courseFocus: row.courseFocus ?? 'ACADEMIC',
    onboardingCompletedAt: isoOrNull(row.onboardingCompletedAt ?? null),
    ...(taughtGrades !== undefined ? { taughtGrades } : {}),
    landingSlug: row.landingSlug,
    landingBio: row.landingBio,
    landingVideoUrl: row.landingVideoUrl ?? null,
    landingTheme: row.landingTheme,
    landingPublished: row.landingPublished,
    lastSeenChangelogId: row.lastSeenChangelogId ?? null,
    telegramLinked: Boolean(row.telegramChatId),
    telegramUsername: row.telegramUsername ?? null,
    isTopTeacher: row.isTopTeacher,
    isActive: row.isActive,
    mustChangePassword: row.mustChangePassword,
    dateOfBirth: row.dateOfBirth,
    monitoringCode: row.monitoringCode ?? null,
    subjectCategoryId: row.subjectCategoryId,
    gradeId: row.gradeId,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function serializePlan(row: PlanRow): Plan {
  return {
    id: row.id,
    slug: row.slug,
    tierRank: row.tierRank,
    nameAr: row.nameAr,
    nameEn: row.nameEn,
    descriptionAr: row.descriptionAr,
    descriptionEn: row.descriptionEn,
    monthlyPriceOmr: row.monthlyPriceOmr,
    yearlyMonthlyPriceOmr: row.yearlyMonthlyPriceOmr,
    monthlyPriceEgp: row.monthlyPriceEgp,
    yearlyMonthlyPriceEgp: row.yearlyMonthlyPriceEgp,
    monthlyPriceUsd: row.monthlyPriceUsd,
    yearlyMonthlyPriceUsd: row.yearlyMonthlyPriceUsd,
    maxStudents: row.maxStudents,
    maxStorageBytes: row.maxStorageBytes != null ? Number(row.maxStorageBytes) : null,
    maxGroups: row.maxGroups,
    googleMeetEnabled: row.googleMeetEnabled,
    maxMonthlyLiveSessions: row.maxMonthlyLiveSessions ?? null,
    trialDays: row.trialDays,
    isPublic: row.isPublic,
    isDefault: row.isDefault,
    displayOrder: row.displayOrder,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function serializePublicPlan(row: PlanRow): PublicPlan {
  return {
    id: row.id,
    slug: row.slug,
    tierRank: row.tierRank,
    nameAr: row.nameAr,
    nameEn: row.nameEn,
    descriptionAr: row.descriptionAr,
    descriptionEn: row.descriptionEn,
    monthlyPriceOmr: row.monthlyPriceOmr,
    yearlyMonthlyPriceOmr: row.yearlyMonthlyPriceOmr,
    monthlyPriceEgp: row.monthlyPriceEgp,
    yearlyMonthlyPriceEgp: row.yearlyMonthlyPriceEgp,
    monthlyPriceUsd: row.monthlyPriceUsd,
    yearlyMonthlyPriceUsd: row.yearlyMonthlyPriceUsd,
    maxStudents: row.maxStudents,
    maxStorageBytes: row.maxStorageBytes,
    maxGroups: row.maxGroups,
    googleMeetEnabled: row.googleMeetEnabled,
    maxMonthlyLiveSessions: row.maxMonthlyLiveSessions ?? null,
    trialDays: row.trialDays,
    displayOrder: row.displayOrder,
  };
}

export function serializeMe(
  row: UserRow,
  avatarUrl: string | null,
  bannerUrl: string | null,
  taughtGrades: TaughtGrade[] = [],
  impersonation: ImpersonationInfo | null = null,
): MeResponse {
  return {
    user: serializeUser(row, taughtGrades),
    avatarUrl,
    bannerUrl,
    courseFocus: row.courseFocus ?? 'ACADEMIC',
    onboardingCompletedAt: isoOrNull(row.onboardingCompletedAt ?? null),
    taughtGrades,
    impersonation,
  };
}

export function serializeCourse(row: CourseRow): Course {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    courseType: row.courseType,
    teacherId: row.teacherId,
    gradeId: row.gradeId,
    semester: row.semester,
    categoryId: row.categoryId,
    image: row.image,
    previewUrl: row.previewUrl,
    isPublished: row.isPublished,
    createdAt: iso(row.createdAt),
  };
}

export function serializeGroup(row: GroupRow): Group {
  return {
    id: row.id,
    courseId: row.courseId,
    name: row.name,
    joinCode: row.joinCode,
    days: normalizeDays(row.days),
    time: row.time,
    whatsappMessage: row.whatsappMessage,
    requiresEntryCode: row.requiresEntryCode,
    unlockAllByDefault: row.unlockAllByDefault,
    isActive: row.isActive,
    createdAt: iso(row.createdAt),
  };
}

export function serializeModule(row: ModuleRow): Module {
  return {
    id: row.id,
    courseId: row.courseId,
    title: row.title,
    displayOrder: row.displayOrder,
  };
}

export function serializeLesson(row: LessonRow): Lesson {
  return {
    id: row.id,
    moduleId: row.moduleId,
    groupId: row.groupId ?? null,
    title: row.title,
    content: row.content,
    displayOrder: row.displayOrder,
    createdAt: iso(row.createdAt),
  };
}

/** Teacher-facing attachments keep the object key; it is part of their contract. */
export function serializeAttachment(row: AttachmentRow): Attachment {
  return {
    id: row.id,
    lessonId: row.lessonId,
    groupId: row.groupId,
    title: row.title,
    r2ObjectKey: row.r2ObjectKey,
    url: row.url,
    fileType: row.fileType,
    provider: row.provider,
    externalId: row.externalId ?? null,
    liveSessionId: row.liveSessionId ?? null,
    fileSizeBytes: row.fileSizeBytes,
    mimeType: row.mimeType,
    createdAt: iso(row.createdAt),
  };
}

export function serializeStudentAttachment(row: AttachmentRow): StudentAttachment {
  return {
    id: row.id,
    lessonId: row.lessonId,
    groupId: row.groupId,
    title: row.title,
    url: row.url,
    fileType: row.fileType,
    provider: row.provider,
    externalId: row.externalId ?? null,
    liveSessionId: row.liveSessionId ?? null,
    fileSizeBytes: row.fileSizeBytes,
    mimeType: row.mimeType,
    createdAt: iso(row.createdAt),
  };
}

export function serializeHomework(
  row: HomeworkRow,
  extra?: { dueDate?: Date | null; isHidden?: boolean },
): HomeworkDto {
  return {
    id: row.id,
    lessonId: row.lessonId,
    groupId: row.groupId,
    title: row.title,
    instructions: row.instructions,
    attachmentType: row.attachmentType as HomeworkAttachmentType,
    r2ObjectKey: row.r2ObjectKey,
    url: row.url,
    fileSizeBytes: row.fileSizeBytes,
    mimeType: row.mimeType,
    maxScore: row.maxScore,
    displayOrder: row.displayOrder,
    createdAt: iso(row.createdAt),
    ...(extra?.dueDate !== undefined ? { dueDate: extra.dueDate ? iso(extra.dueDate) : null } : {}),
    ...(extra?.isHidden !== undefined ? { isHidden: extra.isHidden } : {}),
  };
}

export function serializeGroupHomeworkAccess(
  row: GroupHomeworkAccessRow,
): GroupHomeworkAccessDto {
  return {
    id: row.id,
    groupId: row.groupId,
    homeworkId: row.homeworkId,
    dueDate: row.dueDate ? iso(row.dueDate) : null,
    isHidden: row.isHidden,
    createdAt: iso(row.createdAt),
  };
}

export function serializeHomeworkSubmission(
  row: HomeworkSubmissionRow,
  extra?: { studentName?: string; maxScore?: number },
): HomeworkSubmissionDto {
  return {
    id: row.id,
    homeworkId: row.homeworkId,
    groupId: row.groupId,
    studentId: row.studentId,
    ...(extra?.studentName !== undefined ? { studentName: extra.studentName } : {}),
    content: row.content,
    attachmentType: row.attachmentType as HomeworkAttachmentType,
    r2ObjectKey: row.r2ObjectKey,
    url: row.url,
    fileSizeBytes: row.fileSizeBytes,
    mimeType: row.mimeType,
    status: row.status as HomeworkSubmissionStatus,
    isLate: row.isLate,
    revisionCount: row.revisionCount,
    score: row.score,
    ...(extra?.maxScore !== undefined ? { maxScore: extra.maxScore } : {}),
    teacherFeedback: row.teacherFeedback,
    submittedAt: iso(row.submittedAt),
    gradedAt: isoOrNull(row.gradedAt),
  };
}

export function serializeQuiz(row: QuizRow): Quiz {
  return {
    id: row.id,
    lessonId: row.lessonId,
    moduleId: row.moduleId,
    courseId: row.courseId,
    title: row.title,
    displayOrder: row.displayOrder,
    timeLimitMinutes: row.timeLimitMinutes ?? null,
    shuffleQuestions: row.shuffleQuestions ?? false,
    shuffleOptions: row.shuffleOptions ?? false,
    maxAttempts: row.maxAttempts ?? null,
  };
}

export function serializeQuizAttemptSession(
  row: QuizAttemptSessionRow,
): QuizAttemptSessionDto {
  return {
    id: row.id,
    quizId: row.quizId,
    groupId: row.groupId,
    startedAt: iso(row.startedAt),
    expiresAt: isoOrNull(row.expiresAt ?? null),
    questionOrder: row.questionOrder,
    optionOrders: row.optionOrders ?? null,
  };
}

export function serializeQuestionBankItem(
  row: QuestionBankItemRow,
  gradeName?: string | null,
  imageUrl?: string | null,
): QuestionBankItemDto {
  return {
    id: row.id,
    teacherId: row.teacherId,
    subject: row.subject ?? null,
    gradeId: row.gradeId ?? null,
    ...(gradeName !== undefined ? { gradeName } : {}),
    difficulty: row.difficulty,
    tags: row.tags ?? [],
    questionType: row.questionType,
    prompt: row.prompt,
    imageKey: row.imageKey ?? null,
    imageUrl: imageUrl ?? null,
    options: row.options ?? null,
    correctAnswer: row.correctAnswer,
    explanation: row.explanation ?? null,
    points: row.points,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function serializeQuizQuestion(row: QuizQuestionRow, imageUrl: string | null): QuizQuestion {
  return {
    id: row.id,
    questionType: row.questionType,
    prompt: row.prompt,
    imageUrl,
    options: row.options,
    points: row.points,
  };
}

export function serializeTeacherQuizQuestion(
  row: QuizQuestionRow,
  imageUrl: string | null,
): TeacherQuizQuestion {
  return {
    ...serializeQuizQuestion(row, imageUrl),
    imageKey: row.imageKey,
    correctAnswer: row.correctAnswer,
    explanation: row.explanation ?? null,
    bankItemId: row.bankItemId ?? null,
  };
}

export function serializeQuizAttempt(row: QuizAttemptRow): QuizAttempt {
  return {
    id: row.id,
    quizId: row.quizId,
    studentId: row.studentId,
    groupId: row.groupId,
    score: row.score,
    maxScore: row.maxScore,
    answersJson: row.answersJson as Record<string, string>,
    pending: row.pending,
    writtenGrades: row.writtenGrades ?? null,
    submittedAt: iso(row.submittedAt),
    startedAt: isoOrNull(row.startedAt ?? null),
  };
}

export function serializeManualGradeColumn(row: ManualGradeColumnRow): ManualGradeColumn {
  return {
    id: row.id,
    groupId: row.groupId,
    title: row.title,
    maxScore: row.maxScore,
    displayOrder: row.displayOrder,
    createdAt: iso(row.createdAt),
  };
}

export function serializeInboxItem(row: InboxRow): InboxItem {
  return {
    id: row.id,
    type: row.type,
    message: row.message,
    readAt: isoOrNull(row.readAt),
    createdAt: iso(row.createdAt),
  };
}

/** Admin notification feed: no recipient phone/email. */
export function serializeAdminNotification(row: NotificationRow): AdminNotification {
  return {
    id: row.id,
    channel: row.channel,
    type: row.type,
    message: row.message,
    status: row.status,
    createdAt: iso(row.createdAt),
  };
}

export function serializeAdminDeliveredReport(row: NotificationRow): AdminDeliveredReport {
  return {
    id: row.id,
    channel: row.channel,
    type: row.type,
    message: row.message,
    status: row.status,
    createdAt: iso(row.createdAt),
  };
}

export function serializeAdminRole(row: AdminRoleRow): AdminRole {
  return {
    id: row.id,
    name: row.name,
    permissions: row.permissions as AdminRole['permissions'],
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function serializeAdminUser(row: {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  adminRoleId: string | null;
  adminRoleName: string | null;
  createdAt: Date;
}): AdminUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    isActive: row.isActive,
    adminRoleId: row.adminRoleId,
    adminRoleName: row.adminRoleName,
    createdAt: iso(row.createdAt),
  };
}

export function serializeAdminTeacherRow(row: {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  role: User['role'];
  isActive: boolean;
  createdAt: Date;
  deletedAt: Date | null;
  landingSlug: string | null;
  landingPublished: boolean;
  isTopTeacher: boolean;
  subjectCategoryId: string | null;
  subject: { id: string | null; name: string | null } | null;
  courseCount: number;
  groupCount: number;
  uniqueStudentCount: number;
}): AdminTeacherRow {
  return {
    ...row,
    createdAt: iso(row.createdAt),
    deletedAt: isoOrNull(row.deletedAt),
  };
}

export function serializeAdminStudentRow(row: {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  gradeId: string | null;
  isActive: boolean;
  createdAt: Date;
  deletedAt: Date | null;
  enrollments: AdminStudentRow['enrollments'];
}): AdminStudentRow {
  return {
    ...row,
    createdAt: iso(row.createdAt),
    deletedAt: isoOrNull(row.deletedAt),
  };
}

export function serializeAdminStudentProfile(row: {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  gradeId: string | null;
  gradeName: string | null;
  isActive: boolean;
  createdAt: Date;
  deletedAt: Date | null;
  parents: AdminStudentProfile['parents'];
  groups: Array<Omit<AdminStudentGroup, 'joinedAt'> & { joinedAt: Date }>;
  quiz: AdminStudentProfile['quiz'];
}): AdminStudentProfile {
  return {
    ...row,
    createdAt: iso(row.createdAt),
    deletedAt: isoOrNull(row.deletedAt),
    groups: row.groups.map((group) => ({ ...group, joinedAt: iso(group.joinedAt) })),
  };
}

export function serializeAdminParentRow(row: {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  isActive: boolean;
  createdAt: Date;
  deletedAt: Date | null;
  children: AdminParentRow['children'];
}): AdminParentRow {
  return {
    ...row,
    createdAt: iso(row.createdAt),
    deletedAt: isoOrNull(row.deletedAt),
  };
}

export function serializeAdminParentChild(row: {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  gradeName: string | null;
}): AdminParentChild {
  return row;
}

export function serializeAdminParentReport(row: {
  id: string;
  studentId: string;
  studentName: string;
  message: string;
  createdAt: Date;
}): AdminParentReport {
  return { ...row, createdAt: iso(row.createdAt) };
}

export function serializeAdminParentProfile(row: {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  isActive: boolean;
  createdAt: Date;
  deletedAt: Date | null;
  children: AdminParentChild[];
  feedback: AdminParentReport[];
  deliveredReports: AdminDeliveredReport[];
}): AdminParentProfile {
  return {
    ...row,
    createdAt: iso(row.createdAt),
    deletedAt: isoOrNull(row.deletedAt),
  };
}

export function serializeAdminCourseRow(row: {
  course: CourseRow;
  teacherName: string;
  categoryName: string | null;
  gradeName: string | null;
  groups: AdminCourseRow['groups'];
}): AdminCourseRow {
  return {
    ...serializeCourse(row.course),
    deletedAt: isoOrNull(row.course.deletedAt),
    teacherName: row.teacherName,
    categoryName: row.categoryName,
    gradeName: row.gradeName,
    groups: row.groups,
  };
}

export function serializeAdminGroupRow(row: {
  id: string;
  name: string;
  joinCode: string;
  isActive: boolean;
  courseId: string;
  courseTitle: string;
  deletedAt: Date | null;
}): AdminGroupRow {
  return { ...row, deletedAt: isoOrNull(row.deletedAt) };
}

export function serializeAdminParentLink(row: {
  parentId: string;
  parentName: string;
  studentId: string;
  studentName: string;
  deletedAt: Date | null;
}): AdminParentLink {
  return { ...row, deletedAt: isoOrNull(row.deletedAt) };
}

export function serializeAdminAuditEntry(row: {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  endpoint: string | null;
  responseType: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  actorName: string;
  actorPhone: string | null;
  actorRole: User['role'];
}): AdminAuditEntry {
  return { ...row, createdAt: iso(row.createdAt) };
}

export function serializePublicTeacher(row: {
  id?: string;
  name: string;
  email: string | null;
  phoneNumber: string | null;
  bio: string | null;
  introVideoUrl?: string | null;
  subject: string | null;
  avatarUrl: string | null;
  theme: PublicTeacher['theme'];
  bannerUrl: string | null;
  isTopTeacher: boolean;
  ratingAverage?: number | null;
  ratingCount?: number;
}): PublicTeacher {
  return {
    ...row,
    introVideoUrl: row.introVideoUrl ?? null,
    ratingAverage: row.ratingAverage ?? null,
    ratingCount: row.ratingCount ?? 0,
  };
}

export function serializePublicTeacherReview(
  row: typeof teacherReviews.$inferSelect,
): PublicTeacherReview {
  return {
    id: row.id,
    authorName: row.authorName,
    authorRole: row.authorRole,
    rating: row.rating,
    comment: row.comment,
    verified: row.studentId !== null && row.authorRole !== 'TEACHER_ADDED',
    createdAt: iso(row.createdAt),
  };
}

export function serializeTeacherReview(
  row: typeof teacherReviews.$inferSelect,
): TeacherReviewItem {
  return {
    ...serializePublicTeacherReview(row),
    teacherId: row.teacherId,
    studentId: row.studentId,
    status: row.status,
    updatedAt: iso(row.updatedAt),
  };
}

export function serializeTeacherSummary(row: {
  id: string;
  name: string;
  landingSlug: string | null;
  image: string | null;
  subject: string | null;
  landingBio: string | null;
  isTopTeacher: boolean;
}): TeacherSummary {
  return {
    id: row.id,
    name: row.name,
    landingSlug: row.landingSlug,
    image: row.image,
    subject: row.subject,
    landingBio: row.landingBio,
    isTopTeacher: row.isTopTeacher,
  };
}

export function serializePublicCourseCard(
  row: { id: string; title: string; description: string | null; courseType: Course['courseType'] },
  imageUrl: string | null,
): PublicCourseCard {
  return { ...row, imageUrl };
}

/** Public course detail: no storage key, and taxonomy names resolved for the hero. */
export function serializePublicCourseDetail(
  row: CourseRow,
  extras: {
    imageUrl: string | null;
    gradeName: string | null;
    categoryName: string | null;
  },
): PublicCoursePage['course'] {
  const { image: _image, ...course } = serializeCourse(row);
  return { ...course, ...extras };
}

export function serializePublicSupport(row: {
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
}): PublicSupport {
  return row;
}

export function serializeGrade(row: GradeRow): GradeItem {
  return {
    id: row.id,
    name: row.name,
    nameAr: row.nameAr || row.name,
    nameEn: row.nameEn || row.name,
    country: row.country,
    displayOrder: row.displayOrder,
  };
}

export function serializeCategory(row: CategoryRow): CategoryItem {
  return {
    id: row.id,
    name: row.name,
    nameAr: row.nameAr || row.name,
    nameEn: row.nameEn || row.name,
  };
}
