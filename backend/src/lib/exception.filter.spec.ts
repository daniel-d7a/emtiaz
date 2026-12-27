import { BadRequestException, HttpStatus } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';
import { GlobalExceptionFilter } from './exception.filter';

jest.mock('@sentry/nestjs', () => ({
  captureException: jest.fn(),
}));

describe('GlobalExceptionFilter', () => {
  const filter = new GlobalExceptionFilter();

  function mockHost() {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const req = { id: 'req-1', method: 'GET', url: '/test' };
    const host = {
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => ({ status }),
      }),
    } as unknown as ArgumentsHost;
    return { host, status, json };
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('preserves HttpException status and payload without reporting 4xx to Sentry', () => {
    const { host, status, json } = mockHost();
    filter.catch(new BadRequestException({ message: 'Validation failed', issues: ['x'] }), host);
    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(json).toHaveBeenCalledWith({
      message: 'Validation failed',
      issues: ['x'],
      statusCode: 400,
      error: 'Bad Request',
    });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it.each([
    ['22P02', 400, 'Invalid input'],
    ['23502', 400, 'Missing required field'],
    ['23503', 409, 'Related record not found or in use'],
    ['23505', 409, 'Already exists'],
    ['23514', 400, 'Invalid input'],
  ])('maps Postgres %s to %i without reporting to Sentry', (code, expectedStatus, expectedMsg) => {
    const { host, status, json } = mockHost();
    filter.catch({ cause: { code } }, host);
    expect(status).toHaveBeenCalledWith(expectedStatus);
    expect(json).toHaveBeenCalledWith({
      statusCode: expectedStatus,
      message: expectedMsg,
      error: expect.any(String),
    });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it.each([
    [400, 'BAD_REQUEST', 'Invalid password', 'INVALID_PASSWORD', 'Bad Request'],
    [
      422,
      'UNPROCESSABLE_ENTITY',
      'User already exists. Use another email.',
      'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL',
      'Unprocessable Entity',
    ],
  ])(
    'maps Better Auth 4xx APIError (%i) without reporting to Sentry',
    (expectedStatus, statusName, message, code, errorText) => {
      const { host, status, json } = mockHost();
      const err = Object.assign(new Error(message), {
        name: 'APIError',
        status: statusName,
        statusCode: expectedStatus,
        body: { message, code },
      });
      filter.catch(err, host);
      expect(status).toHaveBeenCalledWith(expectedStatus);
      expect(json).toHaveBeenCalledWith({
        statusCode: expectedStatus,
        message,
        error: errorText,
        code,
      });
      expect(Sentry.captureException).not.toHaveBeenCalled();
    },
  );

  it('reports Better Auth 5xx APIError to Sentry', () => {
    const { host, status, json } = mockHost();
    const err = Object.assign(new Error('Auth store failed'), {
      name: 'APIError',
      status: 'INTERNAL_SERVER_ERROR',
      statusCode: 500,
      body: { message: 'Auth store failed' },
    });
    filter.catch(err, host);
    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Auth store failed',
      error: 'Internal Server Error',
    });
    expect(Sentry.captureException).toHaveBeenCalledWith(err);
  });

  it('maps unknown errors to 500 and reports to Sentry', () => {
    const { host, status, json } = mockHost();
    const err = new Error('boom');
    filter.catch(err, host);
    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
      error: 'Internal Server Error',
    });
    expect(Sentry.captureException).toHaveBeenCalledWith(err);
  });
});
