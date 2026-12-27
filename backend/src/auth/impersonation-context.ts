import { AsyncLocalStorage } from 'node:async_hooks';
import type { CookieOptions, NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { adminRoles, sessions, users } from '../db/schema';
import type { ImpersonationInfo } from '../../shared/api';

export const IMPERSONATION_TTL_MS = 2 * 60 * 60 * 1000;

export type ImpersonatorActor = {
  id: string;
  name: string;
  email: string;
};

export type ImpersonatedUserInfo = {
  id: string;
  role: string;
};

export type ImpersonationRequestContext = {
  impersonator: ImpersonatorActor | null;
  impersonatedUser: ImpersonatedUserInfo | null;
};

const impersonationContextStorage = new AsyncLocalStorage<ImpersonationRequestContext>();

/** Express middleware giving every request an isolated AsyncLocalStorage impersonation slot. */
export function impersonationContextMiddleware() {
  return (_req: Request, _res: Response, next: NextFunction) => {
    impersonationContextStorage.run({ impersonator: null, impersonatedUser: null }, next);
  };
}

export function getImpersonationContext(): ImpersonationRequestContext | null {
  return impersonationContextStorage.getStore() ?? null;
}

export function setImpersonationContext(
  impersonator: ImpersonatorActor | null,
  impersonatedUser: ImpersonatedUserInfo | null,
): void {
  const store = impersonationContextStorage.getStore();
  if (!store) return;
  store.impersonator = impersonator;
  store.impersonatedUser = impersonatedUser;
}

export type BetterAuthCookieAttributes = {
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: string | boolean;
  path?: string;
  domain?: string;
  maxAge?: number;
};

export type AuthCookieKey = 'sessionToken' | 'sessionData' | 'dontRememberToken';

export type AuthCookiesMap = Record<
  AuthCookieKey,
  { name: string; attributes: BetterAuthCookieAttributes }
>;

/** Full cookie attributes (without maxAge/expires) so __Secure- cookies clear cleanly under HTTPS. */
export function cookieClearOptions(attrs: BetterAuthCookieAttributes): CookieOptions {
  const sameSite: CookieOptions['sameSite'] =
    typeof attrs.sameSite === 'string'
      ? (attrs.sameSite.toLowerCase() as 'lax' | 'strict' | 'none')
      : attrs.sameSite === false
        ? false
        : 'lax';
  return {
    httpOnly: attrs.httpOnly ?? true,
    secure: Boolean(attrs.secure),
    sameSite,
    path: attrs.path ?? '/',
    ...(attrs.domain ? { domain: attrs.domain } : {}),
  };
}

export function cookieSetOptions(
  attrs: BetterAuthCookieAttributes,
  maxAgeMs: number,
): CookieOptions {
  return {
    ...cookieClearOptions(attrs),
    maxAge: maxAgeMs,
  };
}

export function clearAuthCookies(
  res: Response,
  authCtx: { authCookies: AuthCookiesMap },
  which: AuthCookieKey[],
): void {
  for (const key of which) {
    const cookie = authCtx.authCookies[key];
    if (!cookie) continue;
    res.clearCookie(cookie.name, cookieClearOptions(cookie.attributes));
  }
}

export async function findEligibleImpersonator(adminId: string): Promise<ImpersonatorActor | null> {
  const [admin] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      isActive: users.isActive,
      deletedAt: users.deletedAt,
      mustChangePassword: users.mustChangePassword,
      adminRoleId: users.adminRoleId,
      rolePermissions: adminRoles.permissions,
    })
    .from(users)
    .leftJoin(adminRoles, eq(users.adminRoleId, adminRoles.id))
    .where(eq(users.id, adminId))
    .limit(1);

  const hasTeachersPermission =
    admin != null &&
    (admin.adminRoleId === null ||
      (Array.isArray(admin.rolePermissions) && admin.rolePermissions.includes('teachers')));

  if (
    !admin ||
    admin.deletedAt !== null ||
    !admin.isActive ||
    admin.role !== 'ADMIN' ||
    admin.mustChangePassword ||
    !hasTeachersPermission
  ) {
    return null;
  }

  return {
    id: admin.id,
    name: admin.name,
    email: admin.email,
  };
}

export async function verifyImpersonatorSession(sessionRecord: {
  id?: string;
  createdAt?: Date | string;
  expiresAt?: Date | string;
  impersonatedBy?: string | null;
}): Promise<ImpersonatorActor | null> {
  const impersonatedBy =
    typeof sessionRecord.impersonatedBy === 'string' ? sessionRecord.impersonatedBy : null;
  if (!impersonatedBy) return null;

  const now = Date.now();
  const expiresAtMs = sessionRecord.expiresAt
    ? new Date(sessionRecord.expiresAt).getTime()
    : Number.NaN;
  const createdAtMs = sessionRecord.createdAt
    ? new Date(sessionRecord.createdAt).getTime()
    : Number.NaN;

  const timeValid =
    Number.isFinite(expiresAtMs) &&
    expiresAtMs > now &&
    Number.isFinite(createdAtMs) &&
    createdAtMs + IMPERSONATION_TTL_MS >= now;

  if (!timeValid) {
    if (sessionRecord.id) {
      await db.delete(sessions).where(eq(sessions.id, sessionRecord.id)).catch(() => {});
    }
    return null;
  }

  const admin = await findEligibleImpersonator(impersonatedBy);

  if (!admin) {
    if (sessionRecord.id) {
      await db.delete(sessions).where(eq(sessions.id, sessionRecord.id)).catch(() => {});
    }
    return null;
  }

  return admin;
}

export function buildImpersonationInfo(
  impersonator: ImpersonatorActor | undefined,
  session: Record<string, any> | undefined,
): ImpersonationInfo | null {
  if (!impersonator || !session?.impersonatedBy) return null;
  const startedAt = session.createdAt
    ? new Date(session.createdAt).toISOString()
    : new Date().toISOString();
  const expiresAt = session.expiresAt
    ? new Date(session.expiresAt).toISOString()
    : new Date(Date.now() + IMPERSONATION_TTL_MS).toISOString();
  return {
    adminId: impersonator.id,
    adminName: impersonator.name,
    adminEmail: impersonator.email,
    startedAt,
    expiresAt,
  };
}
