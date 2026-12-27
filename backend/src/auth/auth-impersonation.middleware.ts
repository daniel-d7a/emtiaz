import type { NextFunction, Request, Response } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from './auth';
import { clearAuthCookies, verifyImpersonatorSession } from './impersonation-context';

/**
 * Guards Better Auth `/api/auth/*` routes while an admin is impersonating a teacher:
 * - Re-verifies the impersonating admin and 2h hard TTL on every request.
 * - Enforces a strict allowlist permitting only `OPTIONS`, `GET /api/auth/get-session`
 *   (with forced `disableCookieCache=true&disableRefresh=true` so Better Auth never
 *   refreshes a 2h impersonation session to 30 days), and `POST /api/auth/sign-out`.
 * - Rejects all other `/api/auth/*` endpoints (including `list-sessions`, `list-accounts`,
 *   `verify-email`, `callback/*`, `change-password`, `update-user`, `delete-user`,
 *   `revoke-sessions`, `link-social`, etc.) with 403.
 */
export function impersonationAuthMiddleware() {
  return async (req: Request, res: Response, next: NextFunction) => {
    const hasAuthCredential =
      Boolean(req.headers.cookie?.includes('better-auth.')) ||
      Boolean(req.headers.authorization);
    if (!hasAuthCredential) return next();

    let session: { session: Record<string, any>; user: Record<string, any> } | null = null;
    try {
      session = (await auth.api.getSession({
        headers: fromNodeHeaders(req.headers),
        query: { disableCookieCache: true, disableRefresh: true },
      })) as { session: Record<string, any>; user: Record<string, any> } | null;
    } catch {
      return next();
    }

    if (!session?.session?.impersonatedBy) {
      return next();
    }

    const admin = await verifyImpersonatorSession(session.session);
    if (!admin) {
      const authCtx = await auth.$context;
      clearAuthCookies(res, authCtx, ['sessionToken', 'sessionData', 'dontRememberToken']);
      res.status(403).json({ statusCode: 403, message: 'Impersonator session invalid' });
      return;
    }

    const method = req.method.toUpperCase();
    const pathname = (req.path || '').replace(/\/+$/, '') || '/';

    if (method === 'OPTIONS') {
      return next();
    }

    if (method === 'GET' && pathname === '/get-session') {
      const parsed = new URL(req.url, 'http://localhost');
      parsed.searchParams.set('disableCookieCache', 'true');
      parsed.searchParams.set('disableRefresh', 'true');
      const nextUrl = `${parsed.pathname}${parsed.search}`;
      req.url = nextUrl;
      req.originalUrl = req.baseUrl ? `${req.baseUrl}${nextUrl}` : nextUrl;
      return next();
    }

    if (method === 'POST' && pathname === '/sign-out') {
      return next();
    }

    res
      .status(403)
      .json({ statusCode: 403, message: 'Action not allowed while impersonating' });
    return;
  };
}
