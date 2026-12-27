import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';
import * as Sentry from '@sentry/nestjs';
import { logger } from './logger';

const PG_ERRORS: Record<string, { status: number; message: string }> = {
  '22P02': { status: 400, message: 'Invalid input' },
  '23502': { status: 400, message: 'Missing required field' },
  '23503': { status: 409, message: 'Related record not found or in use' },
  '23505': { status: 409, message: 'Already exists' },
  '23514': { status: 400, message: 'Invalid input' },
};

const STATUS_TEXT: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
};

function postgresCode(error: unknown): string | undefined {
  const e = error as { code?: unknown; cause?: { code?: unknown }; driverError?: { code?: unknown } };
  const code = e?.code ?? e?.cause?.code ?? e?.driverError?.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Better Auth / better-call `APIError` extends `Error`, not Nest's `HttpException`.
 * Map valid HTTP status codes through so expected 4xx errors (e.g. invalid password,
 * duplicate email) return their real status/message instead of 500 + Sentry noise.
 */
function betterAuthApiError(
  error: unknown,
): { status: number; message: string; code?: string } | undefined {
  const e = error as {
    name?: unknown;
    statusCode?: unknown;
    message?: unknown;
    body?: { message?: unknown; code?: unknown };
  };
  if (typeof e !== 'object' || e === null || e.name !== 'APIError') return undefined;
  const statusCode = e.statusCode;
  if (typeof statusCode !== 'number' || !Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) {
    return undefined;
  }
  const message =
    (typeof e.body?.message === 'string' && e.body.message) ||
    (typeof e.message === 'string' && e.message) ||
    STATUS_TEXT[statusCode] ||
    'Error';
  const code = typeof e.body?.code === 'string' && e.body.code ? e.body.code : undefined;
  return { status: statusCode, message, code };
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request & { id?: string }>();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = {
      statusCode: status,
      message: 'Internal server error',
      error: STATUS_TEXT[status],
    };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      body =
        typeof res === 'string'
          ? { statusCode: status, message: res, error: STATUS_TEXT[status] ?? 'Error' }
          : { ...(res as Record<string, unknown>), statusCode: status };
      body.error ??= STATUS_TEXT[status] ?? 'Error';
    } else {
      const apiErr = betterAuthApiError(exception);
      if (apiErr) {
        status = apiErr.status;
        body = {
          statusCode: status,
          message: apiErr.message,
          error: STATUS_TEXT[status] ?? 'Error',
          ...(apiErr.code ? { code: apiErr.code } : {}),
        };
      } else {
        const pg = PG_ERRORS[postgresCode(exception) ?? ''];
        if (pg) {
          status = pg.status;
          body = { statusCode: status, message: pg.message, error: STATUS_TEXT[status] ?? 'Error' };
        }
      }
    }

    if (status >= 500) {
      Sentry.captureException(exception);
      logger.error(
        { err: exception, reqId: request.id, method: request.method, url: request.url },
        'Unhandled exception',
      );
    }

    response.status(status).json(body);
  }
}
