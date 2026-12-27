import {
  Injectable,
  SetMetadata,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { tap, type Observable } from 'rxjs';
import type { Request } from 'express';
import { logger } from '../../lib/logger';
import { AdminService } from './admin.service';

const MUTATING = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
const SENSITIVE = /password|token|secret|authorization|cookie|api[-_]?key/i;

export const AUDIT_ACTION_KEY = 'audit_action';
export const SKIP_AUTO_AUDIT_KEY = 'skip_auto_audit';

export const SkipAutoAudit = () => SetMetadata(SKIP_AUTO_AUDIT_KEY, true);

export type AuditActionOptions = {
  action: string;
  targetType: string;
  targetIdParam?: string;
  targetIdBodyField?: string;
  staticTargetId?: string;
  extraParams?: Record<string, string>;
};

export const AuditAction = (opts: AuditActionOptions) =>
  SetMetadata(AUDIT_ACTION_KEY, opts);

function sanitize(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[depth limit]';
  if (Array.isArray(value)) return value.map((item) => sanitize(item, depth + 1));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      SENSITIVE.test(key) ? '[redacted]' : sanitize(item, depth + 1),
    ]),
  );
}

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly reflector = new Reflector();

  constructor(private readonly admin: AdminService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    if (!req.user?.id || !MUTATING.has(req.method)) return next.handle();

    const res = context.switchToHttp().getResponse();
    const endpoint = req.route?.path ?? req.path;
    const defaultAction = `${req.method} ${endpoint}`;
    const auditMeta = this.reflector.getAllAndOverride<AuditActionOptions | undefined>(
      AUDIT_ACTION_KEY,
      [context.getHandler(), context.getClass()],
    );
    const skipAutoAudit = this.reflector.getAllAndOverride<boolean>(SKIP_AUTO_AUDIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const write = (responseType: 'success' | 'error', httpStatus: number) => {
      const sanitizedQuery = sanitize(req.query);
      const sanitizedBody = sanitize(req.body);
      const actorId = req.impersonator?.id ?? req.user!.id;
      const impersonationMeta = req.impersonator
        ? {
            impersonatedUserId: req.user!.id,
            impersonatedUserRole: req.user!.role,
          }
        : {};

      if (responseType === 'success' && auditMeta) {
        const rawTargetId =
          auditMeta.staticTargetId ??
          (auditMeta.targetIdParam
            ? (req.params?.[auditMeta.targetIdParam] as string | undefined)
            : undefined) ??
          (auditMeta.targetIdBodyField
            ? ((req.body as Record<string, unknown> | undefined)?.[
                auditMeta.targetIdBodyField
              ] as string | undefined)
            : undefined) ??
          null;

        const extra: Record<string, unknown> = {};
        if (auditMeta.extraParams) {
          for (const [metaKey, paramName] of Object.entries(auditMeta.extraParams)) {
            if (req.params?.[paramName] !== undefined) {
              extra[metaKey] = req.params[paramName];
            }
          }
        }

        const bodyFields =
          sanitizedBody && typeof sanitizedBody === 'object' && !Array.isArray(sanitizedBody)
            ? (sanitizedBody as Record<string, unknown>)
            : {};

        return this.admin.audit(
          actorId,
          auditMeta.action,
          auditMeta.targetType,
          rawTargetId,
          {
            ...bodyFields,
            ...extra,
            httpStatus,
            query: sanitizedQuery,
            ...impersonationMeta,
          },
          { endpoint, responseType },
        );
      }

      return this.admin.audit(
        actorId,
        defaultAction,
        'endpoint',
        null,
        {
          httpStatus,
          query: sanitizedQuery,
          body: sanitizedBody,
          ...impersonationMeta,
        },
        { endpoint, responseType },
      );
    };

    return next.handle().pipe(
      tap({
        next: () => {
          if (skipAutoAudit) return;
          void write('success', res.statusCode).catch((err) => {
            logger.error({ err, action: defaultAction, endpoint }, 'audit interceptor write failed');
          });
        },
        error: (error) => {
          void write('error', error?.status ?? 500).catch((err) => {
            logger.error({ err, action: defaultAction, endpoint }, 'audit interceptor write failed');
          });
        },
      }),
    );
  }
}
