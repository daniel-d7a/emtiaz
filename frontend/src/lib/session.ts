import { useQuery } from '@tanstack/react-query';
import { redirect } from '@tanstack/react-router';
import { authApi } from './api';
import { queryClient } from './queryClient';
import type { AdminPermission, Role, Session } from '../../../shared/api';

export type { Session } from '../../../shared/api';

export function homeForRole(role: Role): string {
  if (role === 'TEACHER') return '/teacher/dashboard';
  if (role === 'PARENT') return '/parent/children';
  if (role === 'ADMIN') return '/admin/dashboard';
  return '/student/dashboard';
}

export const SYNTHETIC_EMAIL_SUFFIX = '@phone.emtyazapp.com';

export function isSyntheticEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.trim().toLowerCase().endsWith(SYNTHETIC_EMAIL_SUFFIX));
}

export const sessionQuery = {
  queryKey: ['session'] as const,
  queryFn: () => authApi.session(),
  staleTime: 15_000,
};

export function useSession() {
  return useQuery(sessionQuery);
}

export function useAdminPermissions() {
  const { data } = useSession();
  const permissions = data?.user.permissions ?? [];
  return (...required: AdminPermission[]) =>
    required.some((permission) => permissions.includes(permission));
}

/** Route guard: redirects anonymous or incomplete users away from authenticated routes. */
export async function requireAuth() {
  const session = await queryClient.ensureQueryData(sessionQuery);
  if (!session?.user) throw redirect({ to: '/login' });
  if (session.user.role !== 'ADMIN' && !session.user.phoneNumber) {
    throw redirect({ to: '/complete-profile' });
  }
  return session;
}

/** Route guard: redirects anonymous (or wrong-role) users to the login page. */
export async function requireRole(role?: string) {
  const session = await queryClient.ensureQueryData(sessionQuery);
  const fallback = role === 'ADMIN' ? '/admin/login' : '/login';
  if (!session?.user) throw redirect({ to: fallback });
  if (session.user.role !== 'ADMIN' && !session.user.phoneNumber) {
    throw redirect({ to: '/complete-profile' });
  }
  if (role && session.user.role !== role) throw redirect({ to: fallback });
  if (session.user.mustChangePassword && !session.impersonation) throw redirect({ to: '/change-password' });
  return session;
}
