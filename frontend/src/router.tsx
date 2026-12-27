import { createRoute, createRouter, lazyRouteComponent, redirect } from '@tanstack/react-router';
import { rootRoute } from './routes/__root';
import { RouteErrorFallback } from './components/RouteErrorFallback';
import { queryClient } from './lib/queryClient';
import {
  adminOverviewQuery,
  pacingQuery,
  studentCurriculumQuery,
  studentHomeQuery,
  teacherCoursesQuery,
  teacherCurriculumQuery,
  teacherStatsQuery,
} from './lib/queries';
import { homeForRole, requireAuth, requireRole, sessionQuery } from './lib/session';
import { enterDemo, getDemoSession, isDemoMode } from './demo/store';
import type { DemoRole } from './demo/seed';
import type { GroupTab } from './pages/teacher/Group';

function activateDemoAndRedirect(
  role: DemoRole,
  to: '/teacher/dashboard' | '/student/dashboard' | '/parent/children',
) {
  const state = enterDemo(role);
  queryClient.clear();
  queryClient.setQueryData(sessionQuery.queryKey, getDemoSession(state));
  throw redirect({ to });
}

const GROUP_TABS: GroupTab[] = ['pacing', 'live-sessions', 'attendance', 'gradebook', 'roster', 'certificates', 'stats', 'entry-codes', 'settings'];

const validateAuthSearch = (s: Record<string, unknown>): { join?: string; entry?: string } => ({
  join: typeof s.join === 'string' ? s.join : undefined,
  entry: typeof s.entry === 'string' ? s.entry : undefined,
});

const validateTokenSearch = (s: Record<string, unknown>): { error?: string; token?: string } => ({
  error: typeof s.error === 'string' ? s.error : undefined,
  token: typeof s.token === 'string' ? s.token : undefined,
});

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: lazyRouteComponent(() => import('./pages/Home')),
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: validateAuthSearch,
  component: lazyRouteComponent(() => import('./pages/Login')),
});

const loginRoleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login/$role',
  validateSearch: validateAuthSearch,
  component: lazyRouteComponent(() => import('./pages/Login')),
});

const verifyEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/verify-email',
  validateSearch: validateTokenSearch,
  component: lazyRouteComponent(() => import('./pages/VerifyEmail')),
});

const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/forgot-password',
  component: lazyRouteComponent(() => import('./pages/ForgotPassword')),
});

const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset-password',
  validateSearch: validateTokenSearch,
  component: lazyRouteComponent(() => import('./pages/ResetPassword')),
});

const claimAccountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/claim-account',
  validateSearch: (s: Record<string, unknown>): { token?: string } => ({
    token: typeof s.token === 'string' ? s.token : undefined,
  }),
  component: lazyRouteComponent(() => import('./pages/ClaimAccountPage')),
});

const completeProfileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/complete-profile',
  beforeLoad: async () => {
    const session = await queryClient.ensureQueryData(sessionQuery);
    if (!session?.user) throw redirect({ to: '/login' });
    if (session.user.role === 'ADMIN' || session.user.phoneNumber) {
      throw redirect({ to: homeForRole(session.user.role) as any });
    }
    return session;
  },
  component: lazyRouteComponent(() => import('./pages/CompleteProfile')),
});

const registerIndexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/register',
  validateSearch: validateAuthSearch,
  component: lazyRouteComponent(() => import('./pages/Register')),
});

const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/register/$role',
  validateSearch: validateAuthSearch,
  component: lazyRouteComponent(() => import('./pages/Register')),
});

const joinRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/join/$joinCode',
  validateSearch: (s: Record<string, unknown>): { entry?: string } => ({
    entry: typeof s.entry === 'string' ? s.entry : undefined,
  }),
  component: lazyRouteComponent(() => import('./pages/Join')),
});

const changePasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/change-password',
  beforeLoad: () => requireAuth(),
  component: lazyRouteComponent(() => import('./pages/ChangePassword')),
});

const profileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/profile',
  beforeLoad: () => requireRole(),
  loader: () => queryClient.ensureQueryData(sessionQuery),
  component: lazyRouteComponent(() => import('./pages/Profile')),
});

const studentDashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/student/dashboard',
  beforeLoad: () => requireRole('STUDENT'),
  loader: () => queryClient.ensureQueryData(studentHomeQuery),
  component: lazyRouteComponent(() => import('./pages/student/Dashboard')),
});

const studentGroupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/student/groups/$groupId',
  beforeLoad: () => requireRole('STUDENT'),
  loader: ({ params }) => queryClient.ensureQueryData(studentCurriculumQuery(params.groupId)),
  component: lazyRouteComponent(() => import('./pages/student/Group')),
});

const studentCoursesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/student/courses',
  beforeLoad: () => requireRole('STUDENT'),
  component: lazyRouteComponent(() => import('./pages/student/Courses')),
});

const studentMyCoursesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/student/my-courses',
  beforeLoad: () => requireRole('STUDENT'),
  component: lazyRouteComponent(() => import('./pages/student/MyCourses')),
});

const studentCertificatesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/student/certificates',
  beforeLoad: () => requireRole('STUDENT'),
  component: lazyRouteComponent(() => import('./features/certificates/StudentCertificatesPage')),
});

const studentLessonRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/student/groups/$groupId/lessons/$lessonId',
  beforeLoad: () => requireRole('STUDENT'),
  component: lazyRouteComponent(() => import('./pages/student/Lesson')),
});

const studentQuizRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/student/groups/$groupId/quizzes/$quizId',
  beforeLoad: () => requireRole('STUDENT'),
  component: lazyRouteComponent(() => import('./pages/student/Quiz')),
});

const teacherDashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/teacher/dashboard',
  beforeLoad: () => requireRole('TEACHER'),
  loader: () => Promise.all([
    queryClient.ensureQueryData(teacherCoursesQuery),
    queryClient.ensureQueryData(teacherStatsQuery),
  ]),
  component: lazyRouteComponent(() => import('./pages/teacher/Dashboard')),
});

const teacherNewCourseRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/teacher/courses/new',
  beforeLoad: () => requireRole('TEACHER'),
  component: lazyRouteComponent(() => import('./pages/teacher/NewCourse')),
});

const teacherCourseGroupsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/teacher/courses/$courseId/groups',
  beforeLoad: () => requireRole('TEACHER'),
  loader: () => queryClient.ensureQueryData(teacherCoursesQuery),
  component: lazyRouteComponent(() => import('./pages/teacher/CourseGroups')),
});

const teacherNewGroupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/teacher/courses/$courseId/groups/new',
  beforeLoad: () => requireRole('TEACHER'),
  component: lazyRouteComponent(() => import('./pages/teacher/NewGroup')),
});

const teacherCurriculumRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/teacher/courses/$courseId/curriculum',
  beforeLoad: () => requireRole('TEACHER'),
  loader: ({ params }) => queryClient.ensureQueryData(teacherCurriculumQuery(params.courseId)),
  component: lazyRouteComponent(() => import('./pages/teacher/Curriculum')),
});

const teacherGroupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/teacher/groups/$groupId',
  beforeLoad: () => requireRole('TEACHER'),
  validateSearch: (search: Record<string, unknown>): { tab?: GroupTab } => ({
    tab: GROUP_TABS.includes(search.tab as GroupTab) ? (search.tab as GroupTab) : undefined,
  }),
  loader: ({ params }) => queryClient.ensureQueryData(pacingQuery(params.groupId)),
  component: lazyRouteComponent(() => import('./pages/teacher/Group')),
});

const teacherEntryCodeUsagesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/teacher/groups/$groupId/entry-codes/$codeId',
  beforeLoad: () => requireRole('TEACHER'),
  component: lazyRouteComponent(() => import('./pages/teacher/EntryCodeUsagesPage')),
});

const teacherUpgradeGateRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/teacher/upgrade-gate',
  component: lazyRouteComponent(() => import('./pages/teacher/UpgradeGate')),
});

const teacherQuestionBankRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/teacher/question-bank',
  beforeLoad: () => requireRole('TEACHER'),
  component: lazyRouteComponent(() => import('./features/question-bank/QuestionBankPage')),
});

const teacherNotificationsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/teacher/notifications',
  beforeLoad: async () => {
    await requireRole('TEACHER');
    if (isDemoMode()) {
      throw redirect({ to: '/teacher/dashboard' });
    }
  },
  component: lazyRouteComponent(() => import('./pages/teacher/NotificationsSettingsPage')),
});

const updatesLogRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/updates',
  beforeLoad: () => requireAuth(),
  component: lazyRouteComponent(() => import('./pages/UpdatesLogPage')),
});

const adminLoginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/login',
  component: lazyRouteComponent(() => import('./pages/admin/AdminLogin')),
});

const adminDashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/dashboard',
  beforeLoad: () => requireRole('ADMIN'),
  loader: () => queryClient.ensureQueryData(adminOverviewQuery),
  component: lazyRouteComponent(() => import('./pages/admin/Dashboard')),
});

const adminAnalyticsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/analytics',
  beforeLoad: () => requireRole('ADMIN'),
  component: lazyRouteComponent(() => import('./pages/admin/Analytics')),
});

const adminTeachersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/teachers',
  validateSearch: (search: Record<string, unknown>): { name?: string } => ({
    name: typeof search.name === 'string' ? search.name : undefined,
  }),
  beforeLoad: () => requireRole('ADMIN'),
  component: lazyRouteComponent(() => import('./pages/admin/Teachers')),
});

const adminStudentsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/students',
  validateSearch: (search: Record<string, unknown>): { studentId?: string; groupId?: string } => ({
    studentId: typeof search.studentId === 'string' ? search.studentId : undefined,
    groupId: typeof search.groupId === 'string' ? search.groupId : undefined,
  }),
  beforeLoad: () => requireRole('ADMIN'),
  component: lazyRouteComponent(() => import('./pages/admin/Students')),
});

const adminParentsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/parents',
  beforeLoad: () => requireRole('ADMIN'),
  component: lazyRouteComponent(() => import('./pages/admin/Parents')),
});

const adminCoursesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/courses',
  beforeLoad: () => requireRole('ADMIN'),
  component: lazyRouteComponent(() => import('./pages/admin/Courses')),
});

const adminSettingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/settings',
  beforeLoad: () => requireRole('ADMIN'),
  component: lazyRouteComponent(() => import('./pages/admin/Settings')),
});

const adminAuditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/audit',
  beforeLoad: () => requireRole('ADMIN'),
  component: lazyRouteComponent(() => import('./pages/admin/Audit')),
});

const parentChildrenRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/parent/children',
  beforeLoad: () => requireRole('PARENT'),
  component: lazyRouteComponent(() => import('./pages/parent/Children')),
});

const parentChildDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/parent/children/$studentId',
  beforeLoad: () => requireRole('PARENT'),
  validateSearch: (search: Record<string, unknown>): { tab?: 'courses' | 'reports' } => ({
    tab: search.tab === 'courses' || search.tab === 'reports' ? search.tab : undefined,
  }),
  component: lazyRouteComponent(() => import('./pages/parent/ChildDetail')),
});

const parentChildCourseDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/parent/children/$studentId/groups/$groupId',
  beforeLoad: () => requireRole('PARENT'),
  validateSearch: (search: Record<string, unknown>): { tab?: 'homework' | 'exams' } => ({
    tab: search.tab === 'homework' || search.tab === 'exams' ? search.tab : undefined,
  }),
  component: lazyRouteComponent(() => import('./pages/parent/ChildCourseDetail')),
});

const teacherLandingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/t/$slug',
  component: lazyRouteComponent(() => import('./pages/public/Teacher')),
});

const publicCourseRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/t/$slug/courses/$courseId',
  component: lazyRouteComponent(() => import('./pages/public/Course')),
});

const publicCoursesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/courses',
  component: lazyRouteComponent(() => import('./pages/public/Courses')),
});

const publicCertificateRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/c/$code',
  component: lazyRouteComponent(() => import('./features/certificates/PublicCertificatePage')),
});

const demoIndexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/demo',
  beforeLoad: () => {
    throw redirect({ to: '/demo/teacher' });
  },
});

const demoTeacherRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/demo/teacher',
  beforeLoad: () => activateDemoAndRedirect('TEACHER', '/teacher/dashboard'),
});

const demoStudentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/demo/student',
  beforeLoad: () => activateDemoAndRedirect('STUDENT', '/student/dashboard'),
});

const demoParentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/demo/parent',
  beforeLoad: () => activateDemoAndRedirect('PARENT', '/parent/children'),
});

const privacyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy',
  component: lazyRouteComponent(() => import('./pages/public/Privacy')),
});

const termsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/terms',
  component: lazyRouteComponent(() => import('./pages/public/Terms')),
});

const fallbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/$',
  beforeLoad: () => {
    throw redirect({ to: '/' });
  },
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  loginRoute,
  loginRoleRoute,
  verifyEmailRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  claimAccountRoute,
  completeProfileRoute,
  registerIndexRoute,
  registerRoute,
  joinRoute,
  changePasswordRoute,
  profileRoute,
  studentDashboardRoute,
  studentGroupRoute,
  studentCoursesRoute,
  studentMyCoursesRoute,
  studentCertificatesRoute,
  studentLessonRoute,
  studentQuizRoute,
  teacherDashboardRoute,
  teacherNewCourseRoute,
  teacherCourseGroupsRoute,
  teacherNewGroupRoute,
  teacherCurriculumRoute,
  teacherGroupRoute,
  teacherEntryCodeUsagesRoute,
  teacherUpgradeGateRoute,
  teacherQuestionBankRoute,
  teacherNotificationsRoute,
  updatesLogRoute,
  adminLoginRoute,
  adminDashboardRoute,
  adminAnalyticsRoute,
  adminTeachersRoute,
  adminStudentsRoute,
  adminParentsRoute,
  adminCoursesRoute,
  adminSettingsRoute,
  adminAuditRoute,
  parentChildrenRoute,
  parentChildDetailRoute,
  parentChildCourseDetailRoute,
  teacherLandingRoute,
  publicCourseRoute,
  publicCoursesRoute,
  publicCertificateRoute,
  demoIndexRoute,
  demoTeacherRoute,
  demoStudentRoute,
  demoParentRoute,
  privacyRoute,
  termsRoute,
  fallbackRoute,
]);

export const router = createRouter({
  routeTree,
  scrollRestoration: true,
  defaultPreload: 'intent',
  defaultErrorComponent: RouteErrorFallback,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
