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

  it('returns 404 with no-store when /assets/* falls back to text/html', async () => {
    const assetsFetch = vi.fn(async () =>
      new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=0, must-revalidate',
        },
      }),
    );

    const res = await worker.fetch(
      new Request('https://emtyazapp.com/assets/missing-123.css'),
      createEnv(assetsFetch),
    );

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Content-Type')).toContain('text/plain');
  });

  it('upgrades default max-age=0 cache headers on real /assets/* files to immutable', async () => {
    const assetsFetch = vi.fn(async () =>
      new Response('body { color: black; }', {
        status: 200,
        headers: {
          'Content-Type': 'text/css; charset=utf-8',
          'Cache-Control': 'public, max-age=0, must-revalidate',
        },
      }),
    );

    const res = await worker.fetch(
      new Request('https://emtyazapp.com/assets/index-abc123.css'),
      createEnv(assetsFetch),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/css; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
  });

  it('upgrades default cache headers on 304 Not Modified /assets/* responses to immutable', async () => {
    const assetsFetch = vi.fn(async () =>
      new Response(null, {
        status: 304,
        headers: {
          ETag: '"abc123"',
          'Cache-Control': 'public, max-age=0, must-revalidate',
        },
      }),
    );

    const res = await worker.fetch(
      new Request('https://emtyazapp.com/assets/index-abc123.css', {
        headers: { 'If-None-Match': '"abc123"' },
      }),
      createEnv(assetsFetch),
    );

    expect(res.status).toBe(304);
    expect(res.headers.get('ETag')).toBe('"abc123"');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(await res.text()).toBe('');
  });

  it('returns empty 404 body on HEAD /assets/* HTML fallback', async () => {
    const assetsFetch = vi.fn(async () =>
      new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
    );

    const res = await worker.fetch(
      new Request('https://emtyazapp.com/assets/missing-123.css', { method: 'HEAD' }),
      createEnv(assetsFetch),
    );

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.text()).toBe('');
  });

  it('sets Cache-Control: no-store on non-HTML 404 /assets/* responses', async () => {
    const assetsFetch = vi.fn(async () =>
      new Response('Not Found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      }),
    );

    const res = await worker.fetch(
      new Request('https://emtyazapp.com/assets/missing-456.css'),
      createEnv(assetsFetch),
    );

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.text()).toBe('Not Found');
  });

  it('preserves static SEO page rewrites for /teachers and /guides/*', async () => {
    const assetsFetch = vi.fn<(request: Request | string) => Promise<Response>>(async (req) => {
      const reqUrl = new URL(typeof req === 'string' ? req : req.url);
      if (reqUrl.pathname === '/landing/teachers') {
        return new Response('<!doctype html><html><head><link rel="stylesheet" href="/landing/styles.css"></head><body>Teachers SEO</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      if (reqUrl.pathname === '/landing/guides/oman-teachers-platform') {
        return new Response('<!doctype html><html><body>Guide SEO</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      return new Response('Not Found', { status: 404 });
    });

    const teachersRes = await worker.fetch(
      new Request('https://emtyazapp.com/teachers'),
      createEnv(assetsFetch),
    );
    expect(teachersRes.status).toBe(200);
    expect(teachersRes.headers.get('Cache-Control')).toBe('no-cache');
    expect(await teachersRes.text()).toContain('Teachers SEO');

    const guideRes = await worker.fetch(
      new Request('https://emtyazapp.com/guides/oman-teachers-platform'),
      createEnv(assetsFetch),
    );
    expect(guideRes.status).toBe(200);
    expect(guideRes.headers.get('Cache-Control')).toBe('no-cache');
    expect(await guideRes.text()).toContain('Guide SEO');
  });
});
