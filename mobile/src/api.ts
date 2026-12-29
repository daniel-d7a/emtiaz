import Constants from 'expo-constants';
import { fetch as expoFetch } from 'expo/fetch';
import { File } from 'expo-file-system';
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
  TeacherQuizSubmissions,
  HomeworkColumn,
  HomeworkCell,
  AttachmentVideoProvider,
  PacingLesson,
  CreateGroupLessonDto,
  UpdateGroupLessonDto,
  LiveSessionSource,
  LiveSessionCohostStatus,
  RecordingSyncStatus,
  GoogleAccountTier,
  PlatformGoogleConnectionStatus,
  AdminGoogleIntegrationStatus,
  NextLiveSessionSlotResponse,
  LiveSessionDto,
  CreateLiveSessionDto,
  UpdateLiveSessionDto,
  LiveSessionJoinDto,
  LiveSessionJoinsResponse,
  StudentLiveSessionDto,
  JoinLiveSessionResponse,
  PublicTeacherReview,
  TeacherReviewItem,
  SubmitStudentReviewDto,
  CreateTeacherReviewDto,
  ModerateTeacherReviewDto,
  PaginatedTeacherReviews,
  PaginatedEntryCodeUsages,
  ParentReportPeriod,
  ParentChildPeriodReport,
  AdminLandingAnalyticsDto,
  TeacherNotificationRulesResponse,
  UpdateTeacherNotificationRulesDto,
  TelegramConnectionStatus,
  TelegramConnectLinkResponse,
  TelegramTargetDto,
  CreateTelegramChannelLinkDto,
  TelegramChannelLinkResponse,
} from '../../shared/api';
import { ARAB_COUNTRIES, getCountryMeta } from '../../shared/countries';

export type {
  User,
  ImpersonationInfo,
  ImpersonateTeacherResponse,
  StopImpersonationResponse,
  MeImpersonationResponse,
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
  TeacherQuizSubmissions,
  HomeworkColumn,
  HomeworkCell,
  AttachmentVideoProvider,
  PacingLesson,
  CreateGroupLessonDto,
  UpdateGroupLessonDto,
  LiveSessionSource,
  LiveSessionCohostStatus,
  RecordingSyncStatus,
  GoogleAccountTier,
  PlatformGoogleConnectionStatus,
  AdminGoogleIntegrationStatus,
  NextLiveSessionSlotResponse,
  LiveSessionDto,
  CreateLiveSessionDto,
  UpdateLiveSessionDto,
  LiveSessionJoinDto,
  LiveSessionJoinsResponse,
  StudentLiveSessionDto,
  JoinLiveSessionResponse,
  PublicTeacherReview,
  TeacherReviewItem,
  SubmitStudentReviewDto,
  CreateTeacherReviewDto,
  ModerateTeacherReviewDto,
  PaginatedTeacherReviews,
  PaginatedEntryCodeUsages,
  ParentReportPeriod,
  ParentChildPeriodReport,
  AdminLandingAnalyticsDto,
  TeacherNotificationRulesResponse,
  UpdateTeacherNotificationRulesDto,
  TelegramConnectionStatus,
  TelegramConnectLinkResponse,
  TelegramTargetDto,
  CreateTelegramChannelLinkDto,
  TelegramChannelLinkResponse,
} from '../../shared/api';

/** API base: set EXPO_PUBLIC_API_URL to override (required with `expo start --tunnel`,
 *  where hostUri is the ngrok host and cannot reach the API). Otherwise derive the
 *  API host from Metro's hostUri on the same LAN. */
function apiBase(): string {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  const uri = Constants.expoConfig?.hostUri;
  if (uri) return `http://${uri.split(':')[0]}:3000`;
  return 'http://localhost:3000';
}
export const API = apiBase();

export class ApiError extends Error {
  status: number;
  data: any;

  constructor(message: string, status: number, data?: any) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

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

export async function api<T = any>(
  path: string,
  opts: { method?: string; body?: any } = {},
): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = (data as any)?.message || (data as any)?.error || res.statusText;
    const error = new ApiError(
      typeof message === 'string' ? message : JSON.stringify(message),
      res.status,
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

export async function resolveAttachmentUrl(a: { id: string; url: string | null }): Promise<string> {
  if (a.url) return a.url;
  const d = await api<{ url: string }>(`/api/storage/attachments/${a.id}/download`);
  return d.url;
}

export async function resolveAttachmentDownloadUrl(a: { id: string; url: string | null }): Promise<string> {
  if (a.url) return a.url;
  const d = await api<{ url: string }>(`/api/storage/attachments/${a.id}/download?download=1`);
  return d.url;
}

export async function deleteUploadedObject(objectKey?: string | null) {
  if (!objectKey) return;
  try {
    await api('/api/storage/uploaded', { method: 'DELETE', body: { objectKey } });
  } catch {
    // Best-effort cleanup; keep the original save error.
  }
}

export async function uploadFile(uploadUrl: string, uri: string, mimeType: string) {
  const file = new File(uri);
  const res = await expoFetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    body: file,
  });
  if (!res.ok) throw new ApiError('Upload failed', res.status);
}

export const authApi = {
  session: (): Promise<Session> =>
    fetch(`${API}/api/auth/get-session`, {
      credentials: 'include',
      signal: AbortSignal.timeout(8000),
    }).then((r) => (r.ok ? r.json() : null)),
  getImpersonation: () => api<MeImpersonationResponse>('/api/me/impersonation'),
  stopImpersonation: () =>
    api<StopImpersonationResponse>('/api/admin/impersonation/stop', { method: 'POST' }),
  login: (identifier: string, password: string, country?: Country) =>
    identifier.includes('@')
      ? api('/api/auth/sign-in/email', { body: { email: identifier.trim(), password } })
      : api('/api/auth/sign-in/phone-number', {
          body: { phoneNumber: normalizePhone(identifier, country), password },
        }),
  logout: () => api('/api/auth/sign-out', { body: {} }),
  changePassword: (currentPassword: string, newPassword: string) =>
    api('/api/me/change-password', { body: { currentPassword, newPassword } }),
  completeProfile: (body: CompleteProfileDto) =>
    api('/api/me/complete-profile', { body }),
};

export const publicApi = {
  plans: () => api<PublicPlansResponse>('/api/public/plans'),
  support: () => api<PublicSupport>('/api/public/support'),
  topTeachers: () => api<TeacherSummary[]>('/api/public/top-teachers'),
  grades: (country?: Country) =>
    api<GradeItem[]>(`/api/onboarding/grades${country ? `?country=${country}` : ''}`),
  categories: () => api<CategoryItem[]>('/api/onboarding/categories'),
};

export const onboardingApi = {
  checkAvailability: (dto: CheckAvailabilityDto) =>
    api<CheckAvailabilityResponse>('/api/onboarding/check-availability', { body: dto }),
  listCategories: () => api<CategoryItem[]>('/api/onboarding/categories'),
  listGrades: (country?: Country) =>
    api<GradeItem[]>(`/api/onboarding/grades${country ? `?country=${country}` : ''}`),
  registerTeacher: (dto: RegisterTeacherDto) => api('/api/onboarding/teacher', { body: dto }),
  registerStudent: (dto: {
    name: string; password: string; phoneNumber: string; email?: string; gradeId?: string; country?: Country;
  }) => api('/api/onboarding/student', { body: dto }),
  registerParent: (dto: {
    name: string; email?: string; password: string; phoneNumber: string; monitoringCode?: string; studentPhone?: string; country?: Country;
  }) => api('/api/onboarding/parent', { body: dto }),
  joinByCode: (joinCode: string, entryCode?: string) =>
    api(`/api/onboarding/join/${encodeURIComponent(joinCode.trim().toUpperCase())}`, {
      body: { entryCode: entryCode?.trim().toUpperCase() || undefined },
    }),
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

export const adminApi = {
  resetUserPassword: (userId: string, dto?: ResetUserPasswordDto) =>
    api<ResetUserPasswordResultDto>(`/api/admin/users/${userId}/reset-password`, { method: 'POST', body: dto }),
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
  disconnectTelegramTarget: (id: string) =>
    api<{ ok: true }>(`/api/teacher/notifications/telegram/targets/${id}`, { method: 'DELETE' }),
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

export const googleIntegrationApi = {
  getStatus: () => api<AdminGoogleIntegrationStatus>('/api/admin/integrations/google'),
  connect: () =>
    api<{ authUrl: string }>('/api/admin/integrations/google/connect', { method: 'POST' }),
  probe: () =>
    api<AdminGoogleIntegrationStatus>('/api/admin/integrations/google/probe', { method: 'POST' }),
  disconnect: () =>
    api<AdminGoogleIntegrationStatus>('/api/admin/integrations/google', { method: 'DELETE' }),
};

export const changelogApi = {
  markSeen: (lastSeenChangelogId: string) =>
    api<{ ok: true; lastSeenChangelogId: string }>('/api/me/changelog-seen', {
      method: 'PATCH',
      body: { lastSeenChangelogId },
    }),
};

const DIAL_CODE_DIGITS = ARAB_COUNTRIES.filter((c) => c.dialCode.length > 1)
  .map((c) => ({
    digits: c.dialCode.slice(1),
    minTotal: c.dialCode.length - 1 + c.minNationalDigits,
    maxTotal: c.dialCode.length - 1 + c.maxNationalDigits,
  }))
  .sort((a, b) => b.digits.length - a.digits.length);

export function normalizePhone(input: string, country?: Country): string {
  const digits = input.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return `+${digits.slice(2)}`;

  for (const entry of DIAL_CODE_DIGITS) {
    if (
      digits.startsWith(entry.digits) &&
      digits.length >= entry.minTotal &&
      digits.length <= entry.maxTotal + 1
    ) {
      const rest = digits.slice(entry.digits.length);
      if (rest.startsWith('0') && rest.length - 1 >= entry.minTotal - entry.digits.length) {
        return `+${entry.digits}${rest.slice(1)}`;
      }
      return `+${digits}`;
    }
  }

  if (country && country !== 'OTHER') {
    const meta = getCountryMeta(country);
    const dial = meta.dialCode.slice(1);
    const national = digits.startsWith('0') ? digits.slice(1) : digits;
    if (national.length >= meta.minNationalDigits && national.length <= meta.maxNationalDigits) {
      return `+${dial}${national}`;
    }
  }

  if (!country && digits.startsWith('01') && digits.length === 11) {
    return `+20${digits.slice(1)}`;
  }
  if (!country && digits.length === 8) {
    return `+968${digits.startsWith('0') ? digits.slice(1) : digits}`;
  }
  return `+${digits}`;
}

export * from '../../shared/audit-events';

