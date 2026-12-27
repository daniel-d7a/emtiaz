import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { makeSignature } from 'better-auth/crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../../db';
import { sessions, users } from '../../db/schema';
import { auth } from '../../auth/auth';
import { sessionRevocationStore } from '../../auth/session-revocation';
import {
  IMPERSONATION_TTL_MS,
  clearAuthCookies,
  cookieSetOptions,
  findEligibleImpersonator,
} from '../../auth/impersonation-context';
import type {
  ImpersonateTeacherResponse,
  StopImpersonationResponse,
} from '../../../shared/api';
import { AdminAuditService } from './admin-audit.service';

@Injectable()
export class AdminImpersonationService {
  constructor(private readonly auditService: AdminAuditService) {}

  async startImpersonation(
    req: Request,
    res: Response,
    teacherId: string,
  ): Promise<ImpersonateTeacherResponse> {
    if (req.session?.impersonatedBy || req.impersonator) {
      throw new ForbiddenException('Nested impersonation is not allowed');
    }

    const callerId = req.user?.id;
    if (!callerId) {
      throw new ForbiddenException('Authentication required');
    }

    const admin = await findEligibleImpersonator(callerId);
    if (!admin) {
      throw new ForbiddenException('Admin account is not eligible to impersonate');
    }

    const [teacher] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, teacherId))
      .limit(1);

    if (!teacher || teacher.deletedAt !== null) {
      throw new NotFoundException('Teacher not found');
    }
    if (teacher.role !== 'TEACHER') {
      throw new BadRequestException('Only teacher accounts can be impersonated');
    }
    if (!teacher.isActive) {
      throw new BadRequestException('Cannot impersonate a suspended teacher');
    }

    const now = Date.now();
    const expiresAt = new Date(now + IMPERSONATION_TTL_MS);
    const adminSessionId =
      typeof req.session?.id === 'string' && req.session.id ? req.session.id : null;
    const ipAddress = req.ip ?? '';
    const userAgent = req.get('user-agent') ?? '';

    const authCtx = await auth.$context;
    const createdSession = await authCtx.internalAdapter.createSession(
      teacher.id,
      false,
      {
        ipAddress,
        userAgent,
        expiresAt,
        impersonatedBy: admin.id,
        impersonatorSessionId: adminSessionId,
      } as any,
      true,
    );

    const sessionSig = await makeSignature(createdSession.token, authCtx.secret);
    const signedSessionToken = `${createdSession.token}.${sessionSig}`;
    const dontRememberSig = await makeSignature('true', authCtx.secret);
    const signedDontRemember = `true.${dontRememberSig}`;

    res.cookie(
      authCtx.authCookies.sessionToken.name,
      signedSessionToken,
      cookieSetOptions(authCtx.authCookies.sessionToken.attributes, IMPERSONATION_TTL_MS),
    );
    res.cookie(
      authCtx.authCookies.dontRememberToken.name,
      signedDontRemember,
      cookieSetOptions(authCtx.authCookies.dontRememberToken.attributes, IMPERSONATION_TTL_MS),
    );
    clearAuthCookies(res, authCtx, ['sessionData']);

    await sessionRevocationStore.markBypass(teacher.id);

    const startedAtIso = createdSession.createdAt
      ? new Date(createdSession.createdAt).toISOString()
      : new Date(now).toISOString();
    const expiresAtIso = expiresAt.toISOString();

    await this.auditService.audit(
      admin.id,
      'admin.impersonate.start',
      'user',
      teacher.id,
      {
        teacherName: teacher.name,
        teacherEmail: teacher.email,
        ip: ipAddress || null,
        userAgent: userAgent || null,
        expiresAt: expiresAtIso,
        httpStatus: 200,
      },
      {
        endpoint: '/api/admin/teachers/:teacherId/impersonate',
        responseType: 'success',
      },
    );

    return {
      ok: true,
      teacher: {
        id: teacher.id,
        name: teacher.name,
        email: teacher.email,
      },
      impersonation: {
        adminId: admin.id,
        adminName: admin.name,
        adminEmail: admin.email,
        startedAt: startedAtIso,
        expiresAt: expiresAtIso,
      },
    };
  }

  async stopImpersonation(req: Request, res: Response): Promise<StopImpersonationResponse> {
    const impersonatedBy =
      typeof req.session?.impersonatedBy === 'string' ? req.session.impersonatedBy : null;
    if (!impersonatedBy) {
      throw new ForbiddenException('Not impersonating');
    }

    const currentSessionId =
      typeof req.session?.id === 'string' && req.session.id ? req.session.id : null;
    const authCtx = await auth.$context;

    const admin = await findEligibleImpersonator(impersonatedBy);

    if (!admin) {
      if (currentSessionId) {
        await db.delete(sessions).where(eq(sessions.id, currentSessionId));
      }
      clearAuthCookies(res, authCtx, ['sessionToken', 'sessionData', 'dontRememberToken']);
      throw new ForbiddenException('Impersonator session invalid');
    }

    if (currentSessionId) {
      await db.delete(sessions).where(eq(sessions.id, currentSessionId));
    }

    const teacherId = req.user?.id;
    if (teacherId) {
      await sessionRevocationStore.markBypass(teacherId);
    }
    await sessionRevocationStore.markBypass(admin.id);

    const ipAddress = req.ip ?? '';
    const userAgent = req.get('user-agent') ?? '';
    const impersonatorSessionId =
      typeof req.session?.impersonatorSessionId === 'string' &&
      req.session.impersonatorSessionId
        ? req.session.impersonatorSessionId
        : null;

    let restoredToken: string | null = null;
    let restoredMaxAgeMs: number | null = null;

    if (impersonatorSessionId) {
      const [original] = await db
        .select({
          id: sessions.id,
          token: sessions.token,
          expiresAt: sessions.expiresAt,
        })
        .from(sessions)
        .where(
          and(
            eq(sessions.id, impersonatorSessionId),
            eq(sessions.userId, admin.id),
            isNull(sessions.impersonatedBy),
            gt(sessions.expiresAt, new Date()),
          ),
        )
        .limit(1);

      if (original) {
        restoredToken = original.token;
        restoredMaxAgeMs = Math.max(1000, original.expiresAt.getTime() - Date.now());
      }
    }

    if (!restoredToken) {
      const freshSession = await authCtx.internalAdapter.createSession(admin.id, false, {
        ipAddress,
        userAgent,
      });
      restoredToken = freshSession.token;
      restoredMaxAgeMs =
        (authCtx.authCookies.sessionToken.attributes.maxAge ??
          authCtx.sessionConfig.expiresIn) * 1000;
    }

    const sig = await makeSignature(restoredToken, authCtx.secret);
    const signedToken = `${restoredToken}.${sig}`;

    res.cookie(
      authCtx.authCookies.sessionToken.name,
      signedToken,
      cookieSetOptions(authCtx.authCookies.sessionToken.attributes, restoredMaxAgeMs!),
    );
    clearAuthCookies(res, authCtx, ['sessionData', 'dontRememberToken']);

    await this.auditService.audit(
      admin.id,
      'admin.impersonate.stop',
      'user',
      teacherId ?? null,
      {
        teacherName: req.user?.name ?? null,
        teacherEmail: req.user?.email ?? null,
        ip: ipAddress || null,
        userAgent: userAgent || null,
        httpStatus: 200,
      },
      {
        endpoint: '/api/admin/impersonation/stop',
        responseType: 'success',
      },
    );

    return { ok: true };
  }
}
