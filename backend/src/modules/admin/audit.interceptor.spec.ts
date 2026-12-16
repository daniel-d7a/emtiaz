import { lastValueFrom, of, throwError } from 'rxjs';
import { AUDIT_ACTION_KEY, AuditInterceptor } from './audit.interceptor';

function makeExecutionContext(opts: {
  method?: string;
  userId?: string;
  path?: string;
  params?: Record<string, string>;
  body?: Record<string, unknown>;
  statusCode?: number;
  handlerMeta?: unknown;
}) {
  const handler = () => {};
  if (opts.handlerMeta !== undefined) {
    Reflect.defineMetadata(AUDIT_ACTION_KEY, opts.handlerMeta, handler);
  }
  class DummyController {}

  const req = {
    method: opts.method ?? 'PATCH',
    path: opts.path ?? '/api/admin/teachers/t1',
    route: { path: opts.path ?? '/api/admin/teachers/:teacherId' },
    params: opts.params ?? { teacherId: 't1' },
    query: {},
    body: opts.body ?? { name: 'Edited', password: 'secret' },
    user: opts.userId === undefined ? { id: 'admin-1' } : opts.userId ? { id: opts.userId } : undefined,
  };
  const res = { statusCode: opts.statusCode ?? 200 };

  return {
    getHandler: () => handler,
    getClass: () => DummyController,
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  } as any;
}

describe('AuditInterceptor', () => {
  it('is non-blocking and does not await audit writes before emitting response', async () => {
    let resolveAudit!: () => void;
    const auditMock = jest.fn<Promise<void>, any[]>(
      () =>
        new Promise<void>((resolve) => {
          resolveAudit = resolve;
        }),
    );
    const interceptor = new AuditInterceptor({ audit: auditMock } as any);
    const ctx = makeExecutionContext({ handlerMeta: undefined });

    const value = await lastValueFrom(interceptor.intercept(ctx, { handle: () => of({ ok: true }) }));
    expect(value).toEqual({ ok: true });
    expect(auditMock).toHaveBeenCalledTimes(1);
    expect(auditMock.mock.calls[0][1]).toBe('PATCH /api/admin/teachers/:teacherId');
    expect(auditMock.mock.calls[0][4].body.password).toBe('[redacted]');

    resolveAudit();
  });

  it('uses @AuditAction metadata on success and catches rejected audit writes on error', async () => {
    const auditMock = jest.fn().mockRejectedValue(new Error('DB write failed'));
    const interceptor = new AuditInterceptor({ audit: auditMock } as any);

    const successCtx = makeExecutionContext({
      handlerMeta: { action: 'teacher.update', targetType: 'user', targetIdParam: 'teacherId' },
    });
    const out = await lastValueFrom(interceptor.intercept(successCtx, { handle: () => of({ id: 't1' }) }));
    expect(out).toEqual({ id: 't1' });
    expect(auditMock).toHaveBeenCalledWith(
      'admin-1',
      'teacher.update',
      'user',
      't1',
      expect.objectContaining({ name: 'Edited', password: '[redacted]', httpStatus: 200 }),
      { endpoint: '/api/admin/teachers/:teacherId', responseType: 'success' },
    );

    const errCtx = makeExecutionContext({
      handlerMeta: { action: 'teacher.update', targetType: 'user', targetIdParam: 'teacherId' },
    });
    await expect(
      lastValueFrom(interceptor.intercept(errCtx, { handle: () => throwError(() => ({ status: 404 })) })),
    ).rejects.toEqual({ status: 404 });
    expect(auditMock).toHaveBeenLastCalledWith(
      'admin-1',
      'PATCH /api/admin/teachers/:teacherId',
      'endpoint',
      null,
      expect.objectContaining({ httpStatus: 404 }),
      { endpoint: '/api/admin/teachers/:teacherId', responseType: 'error' },
    );
  });
});
