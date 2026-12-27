import { describe, expect, it, vi } from 'vitest';
import worker, { type WorkerEnv } from '../../worker.js';

function createEnv(assetsFetch: (request: Request | string) => Promise<Response>): WorkerEnv {
  return {
    ASSETS: {
      fetch: assetsFetch,
    },
  };
}

describe('Cloudflare Worker cache headers', () => {
  it('returns no-store cache headers for /version.json', async () => {
    const assetsFetch = vi.fn<(request: Request | string) => Promise<Response>>(async () =>
      new Response(JSON.stringify({ version: 'build-1', builtAt: '2026-12-25T00:00:00Z' }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      }),
    );

    const res = await worker.fetch(
      new Request('https://emtyazapp.com/version.json'),
      createEnv(assetsFetch),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store, no-cache, must-revalidate');
    expect(res.headers.get('Pragma')).toBe('no-cache');
    expect(assetsFetch).toHaveBeenCalledTimes(1);
    const fetchedReq = assetsFetch.mock.calls[0]?.[0];
    expect(fetchedReq).toBeInstanceOf(Request);
    const fetchedUrl = new URL((fetchedReq as Request).url);
    expect(fetchedUrl.pathname).toBe('/version.json');
    expect(fetchedUrl.search).toBe('');
  });

  it('strips cache-busting query params and sets no-store headers for /version.json?t=...', async () => {
    const assetsFetch = vi.fn<(request: Request | string) => Promise<Response>>(async () =>
      new Response(JSON.stringify({ version: 'build-2', builtAt: '2026-12-25T01:00:00Z' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }),
    );

    const res = await worker.fetch(
      new Request('https://emtyazapp.com/version.json?t=1735123456789'),
      createEnv(assetsFetch),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store, no-cache, must-revalidate');
    expect(res.headers.get('Pragma')).toBe('no-cache');
    const fetchedReq = assetsFetch.mock.calls[0]?.[0];
    expect(fetchedReq).toBeInstanceOf(Request);
    expect((fetchedReq as Request).url).toBe('https://emtyazapp.com/version.json');
  });

  it('sets Cache-Control: no-cache on HTML responses', async () => {
    const assetsFetch = vi.fn(async () =>
      new Response('<!doctype html><html><body><div id="root"></div></body></html>', {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=14400',
        },
      }),
    );

    const res = await worker.fetch(
      new Request('https://emtyazapp.com/'),
      createEnv(assetsFetch),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-cache');
  });

  it('preserves existing cache headers on non-HTML hashed assets', async () => {
    const assetsFetch = vi.fn(async () =>
      new Response('console.log("ok");', {
        status: 200,
        headers: {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      }),
    );

    const res = await worker.fetch(
      new Request('https://emtyazapp.com/assets/index-abc123.js'),
      createEnv(assetsFetch),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
  });
});
