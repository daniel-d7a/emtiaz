import pino from 'pino';
import { Writable } from 'node:stream';
import { LOG_REDACT_PATHS, requestId } from './logger';

describe('requestId', () => {
  function fake() {
    const headers: Record<string, unknown> = {};
    const res = { setHeader: jest.fn() };
    return { headers, res };
  }

  it('keeps a caller-supplied id and echoes it back', () => {
    const { headers, res } = fake();
    headers['x-request-id'] = 'abc-123';
    expect(requestId({ headers }, res)).toBe('abc-123');
    expect(res.setHeader).toHaveBeenCalledWith('x-request-id', 'abc-123');
  });

  it('mints an id when the header is missing', () => {
    const { headers, res } = fake();
    const id = requestId({ headers }, res);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.setHeader).toHaveBeenCalledWith('x-request-id', id);
  });
});

describe('LOG_REDACT_PATHS', () => {
  it('redacts Telegram webhook secret and Admin MCP API key headers', () => {
    const chunks: string[] = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(chunk.toString());
        cb();
      },
    });
    const testLogger = pino(
      { level: 'info', redact: { paths: LOG_REDACT_PATHS, censor: '[redacted]' } },
      sink,
    );

    testLogger.info(
      {
        req: {
          headers: {
            cookie: 'session=abc',
            authorization: 'Bearer xyz',
            'x-telegram-bot-api-secret-token': 'tg-secret-value-123',
            'x-admin-mcp-key': 'mcp-secret-value-456',
            'x-request-id': 'req-1',
          },
        },
      },
      'request completed',
    );

    const output = chunks.join('');
    expect(output).not.toContain('tg-secret-value-123');
    expect(output).not.toContain('mcp-secret-value-456');
    const parsed = JSON.parse(output);
    expect(parsed.req.headers['x-telegram-bot-api-secret-token']).toBe('[redacted]');
    expect(parsed.req.headers['x-admin-mcp-key']).toBe('[redacted]');
    expect(parsed.req.headers['x-request-id']).toBe('req-1');
  });
});
