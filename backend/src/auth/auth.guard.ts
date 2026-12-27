import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { auth } from './auth';
import type { Request, Response } from 'express';
import { IS_PUBLIC_KEY } from './public.decorator';
import { toWebHeaders } from './web-headers';
import { sessionRevocationStore } from './session-revocation';
import {
  clearAuthCookies,
  setImpersonationContext,
  verifyImpersonatorSession,
} from './impersonation-context';

type AuthSession =
  | {
      session: Record<string, any>;
      user: {
        id: string;
        role: string;
        isActive: boolean;
        mustChangePassword?: boolean;
      } & Record<string, any>;
    }
  | null;

@Injectable()
export class AuthGuard implements CanActivate {
  private reflector = new Reflector();

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const hasAuthCredential =
      Boolean(request.headers.cookie?.includes('better-auth.')) ||
      Boolean(request.headers.authorization);

    if (isPublic && !hasAuthCredential) {
      return true;
    }

    const headers = toWebHeaders(request.headers);
    const path = (request.path || request.url?.split('?')[0] || '').replace(/\/+$/, '');
    const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase());
    const isSensitiveRoute =
      !isPublic &&
      (isMutation ||
        path.startsWith('/api/admin') ||
        path === '/api/me' ||
        path.startsWith('/api/me/'));

    // Always pass disableRefresh: true so guard checks never extend short-lived
    // impersonation sessions to 30 days. Trust cookieCache on public/non-sensitive GETs
    // unless impersonating, mustChangePassword is set, or sessionRevocationStore is flagged.
    let session: AuthSession = await auth.api.getSession({
      headers,
      query: {
        ...(isSensitiveRoute ? { disableCookieCache: true } : {}),
        disableRefresh: true,
      },
    });

    if (
      session &&
      !isSensitiveRoute &&
      (Boolean(session.session?.impersonatedBy) ||
        session.user.mustChangePassword ||
        (await sessionRevocationStore.isBypassed(session.user.id)))
    ) {
      session = await auth.api.getSession({
        headers,
        query: { disableCookieCache: true, disableRefresh: true },
      });
    }

    if (session) {
      if (session.session?.impersonatedBy) {
        const admin = await verifyImpersonatorSession(session.session);
        if (!admin) {
          const authCtx = await auth.$context;
          clearAuthCookies(response, authCtx, [
            'sessionToken',
            'sessionData',
            'dontRememberToken',
          ]);
          throw new ForbiddenException('Impersonator session invalid');
        }
        request.impersonator = admin;
        setImpersonationContext(admin, {
          id: session.user.id,
          role: session.user.role,
        });
      }

      const method = request.method.toUpperCase();
      const isImpersonationEscapeHatch =
        Boolean(request.impersonator) &&
        ((path === '/api/admin/impersonation/stop' && method === 'POST') ||
          (path === '/api/me/impersonation' && method === 'GET'));

      if (!session.user.isActive && !isImpersonationEscapeHatch) {
        throw new ForbiddenException('Account suspended');
      }

      if (session.user.mustChangePassword && !request.impersonator) {
        const allowedPaths = [
          '/api/me/change-password',
          '/api/me',
          '/api/auth/sign-out',
        ];
        const isAllowed =
          isPublic ||
          (allowedPaths.includes(path) && (path !== '/api/me' || request.method === 'GET'));
        if (!isAllowed) {
          throw new ForbiddenException('Password change required');
        }
      }
      request.user = session.user;
      request.session = session.session;
      return true;
    }

    if (isPublic) return true;
    throw new ForbiddenException();
  }
}
