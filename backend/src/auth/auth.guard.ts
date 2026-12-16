import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { auth } from './auth';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from './public.decorator';
import { toWebHeaders } from './web-headers';
import { sessionRevocationStore } from './session-revocation';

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

    // Trust Better Auth's signed cookieCache on public and non-sensitive GET routes,
    // while always verifying fresh against DB for mutations, /api/admin/*, /api/me*,
    // or users flagged in sessionRevocationStore (suspended/deleted/password-changed).
    let session: AuthSession = await auth.api.getSession({
      headers,
      ...(isSensitiveRoute ? { query: { disableCookieCache: true } } : {}),
    });

    if (
      session &&
      !isSensitiveRoute &&
      (session.user.mustChangePassword ||
        (await sessionRevocationStore.isBypassed(session.user.id)))
    ) {
      session = await auth.api.getSession({
        headers,
        query: { disableCookieCache: true },
      });
    }

    if (session) {
      if (!session.user.isActive) {
        throw new ForbiddenException('Account suspended');
      }
      if (session.user.mustChangePassword) {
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
