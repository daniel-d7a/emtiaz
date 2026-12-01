import { createRoute, createRouter, redirect } from '@tanstack/react-router';
import { rootRoute } from './routes/__root';
import { homeRoute } from './pages/Home';
import { loginRoute, loginRoleRoute } from './pages/Login';
import { registerIndexRoute, registerRoute } from './pages/Register';
import { verifyEmailRoute } from './pages/VerifyEmail';
import { forgotPasswordRoute } from './pages/ForgotPassword';
import { resetPasswordRoute } from './pages/ResetPassword';
import { completeProfileRoute } from './pages/CompleteProfile';
import { joinRoute } from './pages/Join';
import { changePasswordRoute } from './pages/ChangePassword';
import { profileRoute } from './pages/Profile';
import { studentDashboardRoute } from './pages/student/Dashboard';
import { studentGroupRoute } from './pages/student/Group';
import { studentCoursesRoute } from './pages/student/Courses';
import { studentMyCoursesRoute } from './pages/student/MyCourses';
import { studentLessonRoute } from './pages/student/Lesson';
import { studentQuizRoute } from './pages/student/Quiz';
import { teacherDashboardRoute } from './pages/teacher/Dashboard';
import { teacherNewCourseRoute } from './pages/teacher/NewCourse';
import { teacherCourseGroupsRoute } from './pages/teacher/CourseGroups';
import { teacherNewGroupRoute } from './pages/teacher/NewGroup';
import { teacherCurriculumRoute } from './pages/teacher/Curriculum';
import { teacherGroupRoute } from './pages/teacher/Group';
import { teacherUpgradeGateRoute } from './pages/teacher/UpgradeGate';
import { adminLoginRoute } from './pages/admin/AdminLogin';
import { adminDashboardRoute } from './pages/admin/Dashboard';
import { adminAnalyticsRoute } from './pages/admin/Analytics';
import { adminTeachersRoute } from './pages/admin/Teachers';
import { adminStudentsRoute } from './pages/admin/Students';
import { adminParentsRoute } from './pages/admin/Parents';
import { adminCoursesRoute } from './pages/admin/Courses';
import { adminSettingsRoute } from './pages/admin/Settings';
import { adminAuditRoute } from './pages/admin/Audit';
import { parentChildrenRoute } from './pages/parent/Children';
import { teacherLandingRoute } from './pages/public/Teacher';
import { publicCourseRoute } from './pages/public/Course';
import { publicCoursesRoute } from './pages/public/Courses';
import { privacyRoute } from './pages/public/Privacy';
import { termsRoute } from './pages/public/Terms';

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
  studentLessonRoute,
  studentQuizRoute,
  teacherDashboardRoute,
  teacherNewCourseRoute,
  teacherCourseGroupsRoute,
  teacherNewGroupRoute,
  teacherCurriculumRoute,
  teacherGroupRoute,
  teacherUpgradeGateRoute,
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
  teacherLandingRoute,
  publicCourseRoute,
  publicCoursesRoute,
  privacyRoute,
  termsRoute,
  fallbackRoute,
]);

export const router = createRouter({
  routeTree,
  scrollRestoration: true,
  defaultPreload: 'intent',
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
