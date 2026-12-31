import type {
  Session,
  ImpersonationInfo,
  ImpersonateTeacherResponse,
  StopImpersonationResponse,
  MeImpersonationResponse,
  Country,
  Currency,
  Plan,
  AdminAnalyticsOverviewDto,
  AdminAnalyticsFunnelDto,
  AdminAnalyticsActivityPointDto,
  AdminAnalyticsQueryParams,
  AdminTeacherUsageRowDto,
  UpdateTeacherFollowupDto,
  CompleteProfileDto,
  PublicPlan,
  PublicPlansResponse,
  TeacherEntitlementsResponse,
  TeacherActivePlan,
  TeacherUsage,
  TeacherEntitlementStatus,
  SavedGift,
  TeacherUpgradeOption,
  PlanLimitType,
  PlanLimitReachedResponse,
  FeatureLockedResponse,
  UpgradeGateLockedResponse,
  RedeemCodeDto,
  RedeemCodeResponse,
  ActivateGiftResponse,
  DeleteGiftResponse,
  ReferralItem,
  ReferralSummary,
  CreatePlanDto,
  UpdatePlanDto,
  AdminPromoCode,
  CreatePromoCodeDto,
  UpdatePromoCodeDto,
  TeacherDiscountRecord,
  AdminTeacherEntitlementsResponse,
  AdminAssignSubscriptionDto,
  AdminGrantGiftDto,
  User,
  GetMeResponse,
  StudentProfile,
  ParentLinkDto,
  TaughtGrade,
  GradeItem,
  CategoryItem,
  TaxonomyItem,
  RegisterTeacherDto,
  CheckAvailabilityDto,
  CheckAvailabilityResponse,
  PublicSupport,
  TeacherSummary,
  CourseType,
  HomeworkAttachmentType,
  HomeworkSubmissionStatus,
  HomeworkDto,
  HomeworkSubmissionDto,
  HomeworkRosterSummaryDto,
  CreateHomeworkDto,
  UpdateHomeworkDto,
  SetGroupHomeworkAccessDto,
  GroupHomeworkAccessDto,
  StudentHomeworkDto,
  SubmitHomeworkDto,
  GradeHomeworkSubmissionDto,
  ParentChildHomeworkSubmissionDto,
  ParentChildHomeworkDto,
  ResetUserPasswordDto,
  ResetUserPasswordResultDto,
  StudentGradebook,
  HomeworkColumn,
  HomeworkCell,
  LiveSessionSource,
  LiveSessionDto,
  CreateLiveSessionDto,
  UpdateLiveSessionDto,
  LiveSessionJoinDto,
  LiveSessionJoinsResponse,
  NextLiveSessionSlotResponse,
  StudentLiveSessionDto,
  JoinLiveSessionResponse,
  ClaimAccountDto,
  ClaimAccountResponse,
  QuestionType,
  QuestionDifficulty,
  QuestionBankItemDto,
  CreateQuestionBankItemDto,
  UpdateQuestionBankItemDto,
  ImportFromQuestionBankDto,
  ImportFromQuestionBankResponse,
  Quiz,
  QuizPayload,
  QuizQuestion,
  QuizSubmission,
  QuizAttemptSessionDto,
  StartQuizDto,
  StartQuizResponse,
  TeacherQuiz,
  TeacherQuizQuestion,
  TeacherQuizSubmissions,
  PacingLesson,
  CreateGroupLessonDto,
  UpdateGroupLessonDto,
  CertificateStatus,
  CertificateDto,
  IssueCertificatesDto,
  RevokeCertificateDto,
  PublicCertificateDto,
  PublicTeacherReview,
  TeacherReviewItem,
  TeacherReviewStatus,
  SubmitStudentReviewDto,
  CreateTeacherReviewDto,
  ModerateTeacherReviewDto,
  PaginatedTeacherReviews,
  PaginatedEntryCodeUsages,
  ParentReportPeriod,
  ParentChildPeriodReport,
  PresignedUpload,
  AdminLandingAnalyticsDto,
  LandingVisitDto,
  SignupAttributionDto,
  NotificationEventType,
  NotificationChannel,
  TeacherNotificationRuleDto,
  TeacherNotificationRulesResponse,
  UpdateTeacherNotificationRulesDto,
  TelegramConnectionStatus,
  TelegramConnectLinkResponse,
  TelegramTargetDto,
  CreateTelegramChannelLinkDto,
  TelegramChannelLinkResponse,
  AdminGoogleIntegrationStatus,
} from '../../../shared/api';
import { normalizePhone } from './phone';
import { localizeError } from './errors';
import { ApiError } from './apiError';
import { getDemoSession, isDemoMode } from '../demo/store';
import { demoApi, demoPublicRead } from '../demo/mockApi';

export { ApiError };

type LimitReachedListener = (data: PlanLimitReachedResponse) => void;
const limitListeners = new Set<LimitReachedListener>();

export function onPlanLimitReached(listener: LimitReachedListener): () => void {
  limitListeners.add(listener);
  return () => {
    limitListeners.delete(listener);
  };
}

export function triggerPlanLimitReached(data: PlanLimitReachedResponse) {
  for (const listener of limitListeners) {
    listener(data);
  }
}

export type {
  User,
  GetMeResponse,
  StudentProfile,
  ParentLinkDto,
  TaughtGrade,
  GradeItem,
  CategoryItem,
  TaxonomyItem,
  RegisterTeacherDto,
  CheckAvailabilityDto,
  CheckAvailabilityResponse,
  PublicSupport,
  TeacherSummary,
  CourseType,
  Session,
  SessionUser,
  ImpersonationInfo,
  ImpersonateTeacherResponse,
  StopImpersonationResponse,
  MeImpersonationResponse,
  Country,
  Currency,
  Plan,
  AdminAnalyticsOverviewDto,
  AdminAnalyticsFunnelDto,
  AdminAnalyticsActivityPointDto,
  AdminAnalyticsQueryParams,
  AdminTeacherUsageRowDto,
  UpdateTeacherFollowupDto,
  CompleteProfileDto,
  PublicPlan,
  PublicPlansResponse,
  TeacherEntitlementsResponse,
  TeacherActivePlan,
  TeacherUsage,
  TeacherEntitlementStatus,
  SavedGift,
  TeacherUpgradeOption,
  PlanLimitType,
  PlanLimitReachedResponse,
  FeatureLockedResponse,
  UpgradeGateLockedResponse,
  RedeemCodeDto,
  RedeemCodeResponse,
  ActivateGiftResponse,
  DeleteGiftResponse,
  ReferralItem,
  ReferralSummary,
  CreatePlanDto,
  UpdatePlanDto,
  AdminPromoCode,
  CreatePromoCodeDto,
  UpdatePromoCodeDto,
  TeacherDiscountRecord,
  AdminTeacherEntitlementsResponse,
  AdminAssignSubscriptionDto,
  AdminGrantGiftDto,
  HomeworkAttachmentType,
  HomeworkSubmissionStatus,
  HomeworkDto,
  HomeworkSubmissionDto,
  HomeworkRosterSummaryDto,
  CreateHomeworkDto,
  UpdateHomeworkDto,
  SetGroupHomeworkAccessDto,
  GroupHomeworkAccessDto,
  StudentHomeworkDto,
  SubmitHomeworkDto,
  GradeHomeworkSubmissionDto,
  ParentChildHomeworkSubmissionDto,
  ParentChildHomeworkDto,
  ResetUserPasswordDto,
  ResetUserPasswordResultDto,
  StudentGradebook,
  HomeworkColumn,
  HomeworkCell,
  LiveSessionSource,
  LiveSessionDto,
  CreateLiveSessionDto,
  UpdateLiveSessionDto,
  LiveSessionJoinDto,
  LiveSessionJoinsResponse,
  NextLiveSessionSlotResponse,
  StudentLiveSessionDto,
  JoinLiveSessionResponse,
  ClaimAccountDto,
  ClaimAccountResponse,
  QuestionType,
  QuestionDifficulty,
  QuestionBankItemDto,
  CreateQuestionBankItemDto,
  UpdateQuestionBankItemDto,
  ImportFromQuestionBankDto,
  ImportFromQuestionBankResponse,
  Quiz,
  QuizPayload,
  QuizQuestion,
  QuizSubmission,
  QuizAttemptSessionDto,
  StartQuizDto,
  StartQuizResponse,
  TeacherQuiz,
  TeacherQuizQuestion,
  TeacherQuizSubmissions,
  PacingLesson,
  CreateGroupLessonDto,
  UpdateGroupLessonDto,
  CertificateStatus,
  CertificateDto,
  IssueCertificatesDto,
  RevokeCertificateDto,
  PublicCertificateDto,
  PublicTeacherReview,
  TeacherReviewItem,
  TeacherReviewStatus,
  SubmitStudentReviewDto,
  CreateTeacherReviewDto,
  ModerateTeacherReviewDto,
  PaginatedTeacherReviews,
  PaginatedEntryCodeUsages,
  ParentReportPeriod,
  ParentChildPeriodReport,
  PresignedUpload,
  AdminLandingAnalyticsDto,
  LandingVisitDto,
  SignupAttributionDto,
  NotificationEventType,
  NotificationChannel,
  TeacherNotificationRuleDto,
  TeacherNotificationRulesResponse,
  UpdateTeacherNotificationRulesDto,
  TelegramConnectionStatus,
  TelegramConnectLinkResponse,
  TelegramTargetDto,
  CreateTelegramChannelLinkDto,
  TelegramChannelLinkResponse,
  AdminGoogleIntegrationStatus,
} from '../../../shared/api';

const BASE = import.meta.env.VITE_API_URL ?? '';

export async function api<T = any>(
  path: string,
  opts: { method?: string; body?: any } = {},
): Promise<T> {
  if (isDemoMode()) {
    return demoApi<T>(path, opts);
  }
  const isDemoPublic =
    path.startsWith('/api/public/teachers/demo-teacher') ||
    path.toUpperCase().startsWith('/API/PUBLIC/CERTIFICATES/EMT-DEMO-');
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'include',
    });
  } catch (err) {
    if (isDemoPublic) {
      const fallback = demoPublicRead(path);
      if (fallback !== null) return fallback as T;
    }
    throw err;
  }
  if (res.status === 204) return undefined as T;
  let parsedJson = true;
  const data = await res.json().catch(() => {
    parsedJson = false;
    return {};
  });
  if (!res.ok || !parsedJson) {
    if (isDemoPublic) {
      const fallback = demoPublicRead(path);
      if (fallback !== null) return fallback as T;
    }
    const rawMessage =
      (data as any)?.message ||
      (data as any)?.error ||
      (!parsedJson ? 'API unavailable' : res.statusText);
    const messageStr = typeof rawMessage === 'string' ? rawMessage : JSON.stringify(rawMessage);
    const error = new ApiError(
      localizeError(messageStr),
      res.ok ? 502 : res.status,
      data,
    );
    if (
      (res.status === 402 || res.status === 403) &&
      (data as any)?.error === 'PLAN_LIMIT_REACHED'
    ) {
      triggerPlanLimitReached(data as PlanLimitReachedResponse);
    }
    throw error;
  }
  return data as T;
}

const LAST_AUTH_METHOD_KEY = 'emtyaz:last-auth-method';
const LAST_GOOGLE_EMAIL_KEY = 'emtyaz:last-google-email';
export type LastAuthMethod = 'google' | 'password';

export function getLastAuthMethod(): LastAuthMethod | null {
  try {
    const v = localStorage.getItem(LAST_AUTH_METHOD_KEY);
    return v === 'google' || v === 'password' ? v : null;
  } catch {
    return null;
  }
}

export function setLastAuthMethod(method: LastAuthMethod): void {
  try {
    localStorage.setItem(LAST_AUTH_METHOD_KEY, method);
  } catch {
    // Ignore storage errors (private mode / SSR).
  }
}

export function getLastGoogleEmail(): string | null {
  try {
    const v = localStorage.getItem(LAST_GOOGLE_EMAIL_KEY)?.trim();
    return v && v.includes('@') ? v : null;
  } catch {
    return null;
  }
}

export function setLastGoogleEmail(email: string | null): void {
  try {
    if (email) {
      localStorage.setItem(LAST_GOOGLE_EMAIL_KEY, email.trim());
    } else {
      localStorage.removeItem(LAST_GOOGLE_EMAIL_KEY);
    }
  } catch {
    // Ignore storage errors (private mode / SSR).
  }
}

export const authApi = {
  session: async (): Promise<Session> => {
    if (isDemoMode()) {
      return getDemoSession();
    }
    const session: Session = await fetch(
      `${BASE}/api/auth/get-session?disableCookieCache=true`,
      {
        credentials: 'include',
        cache: 'no-store',
      },
    ).then((r) => (r.ok ? r.json().catch(() => null) : null));
    if (!session) return null;
    const impersonatedBy = (session.session as Record<string, unknown> | undefined)?.impersonatedBy;
    if (impersonatedBy) {
      const impRes = await fetch(`${BASE}/api/me/impersonation`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (impRes.status === 403) {
        return null;
      }
      if (impRes.ok) {
        const impData = (await impRes.json().catch(() => null)) as MeImpersonationResponse | null;
        session.impersonation = impData?.impersonation ?? null;
      } else {
        session.impersonation = null;
      }
    } else {
      session.impersonation = null;
    }
    if (
      session.user?.email &&
      !session.user.email.endsWith('@phone.emtyazapp.com') &&
      getLastAuthMethod() === 'google'
    ) {
      setLastGoogleEmail(session.user.email);
    }
    if (session.user?.role === 'ADMIN') {
      const res = await fetch(`${BASE}/api/admin/permissions`, { credentials: 'include', cache: 'no-store' });
      session.user.permissions = res.ok ? await res.json().catch(() => []) : [];
    }
    return session;
  },
  stopImpersonation: () =>
    api<StopImpersonationResponse>('/api/admin/impersonation/stop', { method: 'POST' }),
  login: async (identifier: string, password: string) => {
    const res = identifier.includes('@')
      ? await api('/api/auth/sign-in/email', { body: { email: identifier.trim(), password } })
      : await api('/api/auth/sign-in/phone-number', {
          body: { phoneNumber: normalizePhone(identifier), password },
        });
    setLastAuthMethod('password');
    return res;
  },
  logout: () => api('/api/auth/sign-out', { body: {} }),
  changePassword: (currentPassword: string, newPassword: string) =>
    api('/api/me/change-password', { body: { currentPassword, newPassword } }),
  sendVerificationEmail: (email: string, callbackURL?: string) =>
    api('/api/auth/send-verification-email', {
      body: { email, callbackURL: callbackURL ?? `${window.location.origin}/verify-email` },
    }),
  requestPasswordReset: (email: string, redirectTo?: string) =>
    api('/api/auth/request-password-reset', {
      body: { email, redirectTo: redirectTo ?? `${window.location.origin}/reset-password` },
    }),
  resetPassword: (newPassword: string, token: string) =>
    api('/api/auth/reset-password', { body: { newPassword, token } }),
  signInWithGoogle: async (callbackURL?: string, loginHint?: string) => {
    const res = await api<{ url?: string; redirect?: boolean }>('/api/auth/sign-in/social', {
      body: {
        provider: 'google',
        callbackURL: callbackURL ?? `${window.location.origin}/complete-profile`,
        ...(loginHint ? { loginHint } : {}),
      },
    });
    if (res?.url) {
      setLastAuthMethod('google');
      window.location.href = res.url;
    }
  },
  completeProfile: (body: CompleteProfileDto) =>
    api('/api/me/complete-profile', { body }),
};

export const publicApi = {
  plans: () => api<PublicPlansResponse>('/api/public/plans'),
  support: () => api<PublicSupport>('/api/public/support'),
  topTeachers: () => api<TeacherSummary[]>('/api/public/top-teachers'),
};

export const teacherApi = {
  getEntitlements: () => api<TeacherEntitlementsResponse>('/api/teacher/entitlements'),
  redeemCode: (code: string) =>
    api<RedeemCodeResponse>('/api/teacher/entitlements/redeem-code', { body: { code } }),
  activateSavedGift: (giftId: string) =>
    api<ActivateGiftResponse>(`/api/teacher/entitlements/gifts/${giftId}/activate`, { method: 'POST' }),
  deleteSavedGift: (giftId: string) =>
    api<DeleteGiftResponse>(`/api/teacher/entitlements/gifts/${giftId}`, { method: 'DELETE' }),
  createHomework: (lessonId: string, dto: CreateHomeworkDto) =>
    api<HomeworkDto>(`/api/teacher/lessons/${lessonId}/homework`, { body: dto }),
  createGroupLesson: (groupId: string, dto: CreateGroupLessonDto) =>
    api<PacingLesson>(`/api/teacher/groups/${groupId}/lessons`, { method: 'POST', body: dto }),
  updateGroupLesson: (groupId: string, lessonId: string, dto: UpdateGroupLessonDto) =>
    api<PacingLesson>(`/api/teacher/groups/${groupId}/lessons/${lessonId}`, { method: 'PATCH', body: dto }),
  deleteGroupLesson: (groupId: string, lessonId: string) =>
    api<{ ok: true }>(`/api/teacher/groups/${groupId}/lessons/${lessonId}`, { method: 'DELETE' }),
  getLessonHomework: (lessonId: string, groupId?: string) =>
    api<HomeworkDto[]>(`/api/teacher/lessons/${lessonId}/homework${groupId ? `?groupId=${groupId}` : ''}`),
  updateHomework: (id: string, dto: UpdateHomeworkDto) =>
    api<HomeworkDto>(`/api/teacher/homework/${id}`, { method: 'PATCH', body: dto }),
  deleteHomework: (id: string) =>
    api<{ success: boolean }>(`/api/teacher/homework/${id}`, { method: 'DELETE' }),
  setGroupHomeworkAccess: (groupId: string, homeworkId: string, dto: SetGroupHomeworkAccessDto) =>
    api<GroupHomeworkAccessDto>(`/api/teacher/groups/${groupId}/homework/${homeworkId}/access`, { method: 'PUT', body: dto }),
  getHomeworkSubmissions: (groupId: string, homeworkId: string) =>
    api<HomeworkRosterSummaryDto>(`/api/teacher/groups/${groupId}/homework/${homeworkId}/submissions`),
  getQuizSubmissions: (groupId: string, quizId: string, studentId?: string) => {
    const qs = new URLSearchParams();
    if (studentId) qs.set('studentId', studentId);
    const q = qs.toString();
    return api<TeacherQuizSubmissions>(
      `/api/teacher/groups/${groupId}/quizzes/${quizId}/submissions${q ? `?${q}` : ''}`,
    );
  },
  gradeHomeworkSubmission: (groupId: string, homeworkId: string, studentId: string, dto: GradeHomeworkSubmissionDto) =>
    api<HomeworkSubmissionDto>(`/api/teacher/groups/${groupId}/homework/${homeworkId}/submissions/${studentId}/grade`, { method: 'POST', body: dto }),
  getEntryCodeUsages: (
    groupId: string,
    codeId: string,
    params?: { page?: number; limit?: number; q?: string },
  ) => {
    const qs = new URLSearchParams();
    if (params?.page !== undefined) qs.set('page', String(params.page));
    if (params?.limit !== undefined) qs.set('limit', String(params.limit));
    if (params?.q?.trim()) qs.set('q', params.q.trim());
    const q = qs.toString();
    return api<PaginatedEntryCodeUsages>(
      `/api/teacher/groups/${groupId}/entry-codes/${codeId}/usages${q ? `?${q}` : ''}`,
    );
  },
};

export const studentApi = {
  getLessonHomework: (groupId: string, lessonId: string) =>
    api<StudentHomeworkDto[]>(`/api/student/groups/${groupId}/lessons/${lessonId}/homework`),
  submitHomework: (groupId: string, homeworkId: string, dto: SubmitHomeworkDto) =>
    api<HomeworkSubmissionDto>(`/api/student/groups/${groupId}/homework/${homeworkId}/submit`, { method: 'POST', body: dto }),
  getGradebook: (groupId: string) =>
    api<StudentGradebook>(`/api/student/groups/${groupId}/gradebook`),
  startQuiz: (quizId: string, body: StartQuizDto) =>
    api<StartQuizResponse>(`/api/student/quizzes/${quizId}/start`, { method: 'POST', body }),
};

export interface QuestionBankFilters {
  search?: string;
  subject?: string;
  gradeId?: string;
  difficulty?: QuestionDifficulty | '';
  tag?: string;
}

export const questionBankApi = {
  list: (filters?: QuestionBankFilters) => {
    const qs = new URLSearchParams();
    if (filters?.search?.trim()) qs.set('search', filters.search.trim());
    if (filters?.subject?.trim()) qs.set('subject', filters.subject.trim());
    if (filters?.gradeId?.trim()) qs.set('gradeId', filters.gradeId.trim());
    if (filters?.difficulty?.trim()) qs.set('difficulty', filters.difficulty.trim());
    if (filters?.tag?.trim()) qs.set('tag', filters.tag.trim());
    const q = qs.toString();
    return api<QuestionBankItemDto[]>(`/api/teacher/question-bank${q ? `?${q}` : ''}`);
  },
  create: (dto: CreateQuestionBankItemDto) =>
    api<QuestionBankItemDto>('/api/teacher/question-bank', { method: 'POST', body: dto }),
  update: (id: string, dto: UpdateQuestionBankItemDto) =>
    api<QuestionBankItemDto>(`/api/teacher/question-bank/${id}`, { method: 'PATCH', body: dto }),
  remove: (id: string) =>
    api<{ ok: true }>(`/api/teacher/question-bank/${id}`, { method: 'DELETE' }),
  importIntoQuiz: (quizId: string, dto: ImportFromQuestionBankDto) =>
    api<ImportFromQuestionBankResponse>(`/api/teacher/quizzes/${quizId}/import-from-bank`, {
      method: 'POST',
      body: dto,
    }),
  presignImage: (body: { fileName: string; mimeType: string; fileSizeBytes: number }) =>
    api<PresignedUpload>('/api/storage/question-bank-image', { method: 'POST', body }),
};

export const parentApi = {
  getChildHomework: (studentId: string) =>
    api<ParentChildHomeworkDto[]>(`/api/parent/children/${studentId}/homework`),
  getChildReport: (studentId: string, params?: { period?: ParentReportPeriod; date?: string }) => {
    const qs = new URLSearchParams();
    if (params?.period) qs.set('period', params.period);
    if (params?.date) qs.set('date', params.date);
    const q = qs.toString();
    return api<ParentChildPeriodReport>(
      `/api/parent/students/${studentId}/report${q ? `?${q}` : ''}`,
    );
  },
};

export const liveSessionsApi = {
  getNextSlot: (groupId: string, teacherTimezone?: string) => {
    const qs = new URLSearchParams();
    if (teacherTimezone?.trim()) qs.set('teacherTimezone', teacherTimezone.trim());
    const q = qs.toString();
    return api<NextLiveSessionSlotResponse>(
      `/api/teacher/groups/${groupId}/live-sessions/next-slot${q ? `?${q}` : ''}`,
    );
  },
  listGroupSessions: (groupId: string) =>
    api<LiveSessionDto[]>(`/api/teacher/groups/${groupId}/live-sessions`),
  createSession: (groupId: string, dto: CreateLiveSessionDto) =>
    api<LiveSessionDto>(`/api/teacher/groups/${groupId}/live-sessions`, {
      method: 'POST',
      body: dto,
    }),
  updateSession: (sessionId: string, dto: UpdateLiveSessionDto) =>
    api<LiveSessionDto>(`/api/teacher/live-sessions/${sessionId}`, {
      method: 'PATCH',
      body: dto,
    }),
  deleteSession: (sessionId: string) =>
    api<{ ok: boolean }>(`/api/teacher/live-sessions/${sessionId}`, {
      method: 'DELETE',
    }),
  getSessionJoins: (sessionId: string) =>
    api<LiveSessionJoinsResponse>(`/api/teacher/live-sessions/${sessionId}/joins`),
  listStudentSessions: (groupId?: string) =>
    api<StudentLiveSessionDto[]>(
      `/api/student/live-sessions${groupId ? `?groupId=${encodeURIComponent(groupId)}` : ''}`,
    ),
  joinSession: (sessionId: string) =>
    api<JoinLiveSessionResponse>(`/api/student/live-sessions/${sessionId}/join`, {
      method: 'POST',
    }),
};

export const certificatesApi = {
  listGroupCertificates: (groupId: string) =>
    api<CertificateDto[]>(`/api/teacher/groups/${groupId}/certificates`),
  issueCertificates: (groupId: string, dto: IssueCertificatesDto) =>
    api<CertificateDto[]>(`/api/teacher/groups/${groupId}/certificates`, {
      method: 'POST',
      body: dto,
    }),
  revokeCertificate: (id: string, dto: RevokeCertificateDto = {}) =>
    api<CertificateDto>(`/api/teacher/certificates/${id}/revoke`, {
      method: 'PATCH',
      body: dto,
    }),
  listMyCertificates: () => api<CertificateDto[]>('/api/student/certificates'),
  verifyPublic: (code: string) =>
    api<PublicCertificateDto>(
      `/api/public/certificates/${encodeURIComponent(code.trim().toUpperCase())}`,
    ),
};

export const onboardingApi = {
  checkAvailability: (dto: CheckAvailabilityDto) =>
    api<CheckAvailabilityResponse>('/api/onboarding/check-availability', { body: dto }),
  listCategories: () => api<CategoryItem[]>('/api/onboarding/categories'),
  listGrades: (country?: Country) =>
    api<GradeItem[]>(`/api/onboarding/grades${country ? `?country=${country}` : ''}`),
  registerTeacher: (dto: RegisterTeacherDto & SignupAttributionDto) =>
    api('/api/onboarding/teacher', { body: dto }),
  registerStudent: (
    dto: {
      name: string;
      password: string;
      phoneNumber: string;
      email?: string;
      gradeId?: string;
      country?: Country;
    } & SignupAttributionDto,
  ) => api('/api/onboarding/student', { body: dto }),
  registerParent: (
    dto: {
      name: string;
      email?: string;
      password: string;
      phoneNumber: string;
      monitoringCode?: string;
      studentPhone?: string;
      country?: Country;
    } & SignupAttributionDto,
  ) => api('/api/onboarding/parent', { body: dto }),
  joinByCode: (joinCode: string, entryCode?: string) =>
    api(`/api/onboarding/join/${encodeURIComponent(joinCode.trim().toUpperCase())}`, {
      body: { entryCode: entryCode?.trim().toUpperCase() || undefined },
    }),
  claimAccount: (token: string) =>
    api<ClaimAccountResponse>('/api/onboarding/claim-account', {
      method: 'POST',
      body: { token } satisfies ClaimAccountDto,
    }),
};

export const adminApi = {
  getPlans: () => api<Plan[]>('/api/admin/plans'),
  createPlan: (body: CreatePlanDto) => api<Plan>('/api/admin/plans', { body }),
  updatePlan: (id: string, body: UpdatePlanDto) =>
    api<Plan>(`/api/admin/plans/${id}`, { method: 'PATCH', body }),
  getPromoCodes: () => api<AdminPromoCode[]>('/api/admin/promo-codes'),
  createPromoCode: (body: CreatePromoCodeDto) =>
    api<AdminPromoCode>('/api/admin/promo-codes', { body }),
  updatePromoCode: (id: string, body: UpdatePromoCodeDto) =>
    api<AdminPromoCode>(`/api/admin/promo-codes/${id}`, { method: 'PATCH', body }),
  getTeacherEntitlements: (teacherId: string) =>
    api<AdminTeacherEntitlementsResponse>(`/api/admin/teachers/${teacherId}/entitlements`),
  assignTeacherSubscription: (teacherId: string, body: AdminAssignSubscriptionDto) =>
    api<any>(`/api/admin/teachers/${teacherId}/subscription`, { method: 'POST', body }),
  grantTeacherGift: (teacherId: string, body: AdminGrantGiftDto) =>
    api<any>(`/api/admin/teachers/${teacherId}/gift`, { method: 'POST', body }),
  resetUserPassword: (userId: string, body?: ResetUserPasswordDto) =>
    api<ResetUserPasswordResultDto>(`/api/admin/users/${userId}/reset-password`, { method: 'POST', body }),
  impersonateTeacher: (teacherId: string) =>
    api<ImpersonateTeacherResponse>(`/api/admin/teachers/${teacherId}/impersonate`, { method: 'POST' }),
  getAnalyticsOverview: (params: number | AdminAnalyticsQueryParams = 30) => {
    const p = typeof params === 'number' ? { days: params } : params;
    const qs = new URLSearchParams();
    if (p.days !== undefined) qs.set('days', String(p.days));
    if (p.from) qs.set('from', p.from);
    if (p.to) qs.set('to', p.to);
    const q = qs.toString();
    return api<AdminAnalyticsOverviewDto>(`/api/admin/analytics/overview${q ? `?${q}` : ''}`);
  },
  getAnalyticsFunnels: (params: number | AdminAnalyticsQueryParams = 30) => {
    const p = typeof params === 'number' ? { days: params } : params;
    const qs = new URLSearchParams();
    if (p.days !== undefined) qs.set('days', String(p.days));
    if (p.from) qs.set('from', p.from);
    if (p.to) qs.set('to', p.to);
    const q = qs.toString();
    return api<AdminAnalyticsFunnelDto>(`/api/admin/analytics/funnels${q ? `?${q}` : ''}`);
  },
  getAnalyticsActivity: (params: number | AdminAnalyticsQueryParams = 30) => {
    const p = typeof params === 'number' ? { days: params } : params;
    const qs = new URLSearchParams();
    if (p.days !== undefined) qs.set('days', String(p.days));
    if (p.from) qs.set('from', p.from);
    if (p.to) qs.set('to', p.to);
    const q = qs.toString();
    return api<AdminAnalyticsActivityPointDto[]>(`/api/admin/analytics/activity${q ? `?${q}` : ''}`);
  },
  getAnalyticsTeachers: (params?: {
    filter?: string;
    search?: string;
    days?: number;
    from?: string;
    to?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.filter) qs.set('filter', params.filter);
    if (params?.search) qs.set('search', params.search);
    if (params?.days !== undefined) qs.set('days', String(params.days));
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    const q = qs.toString();
    return api<AdminTeacherUsageRowDto[]>(`/api/admin/analytics/teachers${q ? `?${q}` : ''}`);
  },
  updateTeacherFollowup: (teacherId: string, body: UpdateTeacherFollowupDto) =>
    api<{ teacherId: string; status: string; note: string | null; updatedAt: string }>(
      `/api/admin/analytics/teachers/${teacherId}/followup`,
      { method: 'PATCH', body },
    ),
  getAnalyticsLanding: (params: number | AdminAnalyticsQueryParams = 30) => {
    const p = typeof params === 'number' ? { days: params } : params;
    const qs = new URLSearchParams();
    if (p.days !== undefined) qs.set('days', String(p.days));
    if (p.from) qs.set('from', p.from);
    if (p.to) qs.set('to', p.to);
    const q = qs.toString();
    return api<AdminLandingAnalyticsDto>(`/api/admin/analytics/landing${q ? `?${q}` : ''}`);
  },
};

export const reviewsApi = {
  listTeacherReviews: (params?: { page?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.page !== undefined) qs.set('page', String(params.page));
    if (params?.limit !== undefined) qs.set('limit', String(params.limit));
    const q = qs.toString();
    return api<PaginatedTeacherReviews>(`/api/teacher/reviews${q ? `?${q}` : ''}`);
  },
  createTeacherReview: (body: CreateTeacherReviewDto) =>
    api<TeacherReviewItem>('/api/teacher/reviews', { method: 'POST', body }),
  moderateReview: (id: string, body: ModerateTeacherReviewDto) =>
    api<TeacherReviewItem>(`/api/teacher/reviews/${id}`, { method: 'PATCH', body }),
  deleteReview: (id: string) =>
    api<{ ok: true }>(`/api/teacher/reviews/${id}`, { method: 'DELETE' }),
  listReviewableTeachers: () =>
    api<Array<{ teacherId: string; teacherName: string; landingSlug: string | null; myReview: TeacherReviewItem | null }>>(
      '/api/student/reviewable-teachers',
    ),
  submitStudentReview: (teacherId: string, body: SubmitStudentReviewDto) =>
    api<TeacherReviewItem>(`/api/student/teachers/${teacherId}/reviews`, { method: 'POST', body }),
  submitParentReview: (teacherId: string, body: SubmitStudentReviewDto) =>
    api<TeacherReviewItem>(`/api/parent/teachers/${teacherId}/reviews`, { method: 'POST', body }),
};

export const notificationsDispatcherApi = {
  getTelegramStatus: () => api<TelegramConnectionStatus>('/api/notifications/telegram/status'),
  createTelegramConnectLink: () =>
    api<TelegramConnectLinkResponse>('/api/notifications/telegram/connect-link', { method: 'POST' }),
  testTelegramUser: () =>
    api<{ ok: boolean; status: string }>('/api/notifications/telegram/test', { method: 'POST' }),
  disconnectTelegramUser: () =>
    api<{ ok: true }>('/api/notifications/telegram/disconnect', { method: 'DELETE' }),
  getTeacherRules: () => api<TeacherNotificationRulesResponse>('/api/teacher/notifications/rules'),
  updateTeacherRules: (body: UpdateTeacherNotificationRulesDto) =>
    api<TeacherNotificationRulesResponse>('/api/teacher/notifications/rules', {
      method: 'PUT',
      body,
    }),
  listTeacherTelegramTargets: () =>
    api<TelegramTargetDto[]>('/api/teacher/notifications/telegram/targets'),
  createTelegramChannelLink: (body?: CreateTelegramChannelLinkDto) =>
    api<TelegramChannelLinkResponse>('/api/teacher/notifications/telegram/channel-link', {
      method: 'POST',
      body: body ?? {},
    }),
  testTelegramTarget: (id: string) =>
    api<{ ok: boolean; status: string }>(`/api/teacher/notifications/telegram/targets/${id}/test`, {
      method: 'POST',
    }),
  disconnectTelegramTarget: (id: string) =>
    api<{ ok: true }>(`/api/teacher/notifications/telegram/targets/${id}`, { method: 'DELETE' }),
};

export const changelogApi = {
  markSeen: (lastSeenChangelogId: string) =>
    api<{ ok: true; lastSeenChangelogId: string }>('/api/me/changelog-seen', {
      method: 'PATCH',
      body: { lastSeenChangelogId },
    }),
};

export const publicAnalyticsApi = {
  recordLandingVisit: (body: LandingVisitDto) =>
    api<{ ok: true }>('/api/public/analytics/visit', { method: 'POST', body }),
};

export const googleIntegrationApi = {
  getStatus: () => api<AdminGoogleIntegrationStatus>('/api/admin/integrations/google'),
  connect: () =>
    api<{ authUrl: string }>('/api/admin/integrations/google/connect', { method: 'POST' }),
  probe: () => api<AdminGoogleIntegrationStatus>('/api/admin/integrations/google/probe', { method: 'POST' }),
  disconnect: () =>
    api<AdminGoogleIntegrationStatus>('/api/admin/integrations/google', { method: 'DELETE' }),
};

export * from '../../../shared/audit-events';

