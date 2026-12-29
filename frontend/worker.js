import { maybeRewriteSeoResponse, resolveStaticAssetRewrite } from './worker-seo.js';

const DEFAULT_API_ORIGIN = 'https://api.emtyazapp.com';
const IMMUTABLE_ASSET_CACHE_CONTROL = 'public, max-age=31536000, immutable';

function isHtmlContentType(contentType) {
  const normalized = (contentType || '').toLowerCase();
  return normalized.includes('text/html') || normalized.includes('application/xhtml+xml');
}

function resolveApiOrigin(env) {
  const raw = (env?.API_ORIGIN || env?.BACKEND_URL || env?.VITE_API_URL || DEFAULT_API_ORIGIN).trim();
  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withProtocol.replace(/\/$/, '');
}

async function fetchAssetForRequest(request, env, url) {
  const staticPath = request.method === 'GET' ? resolveStaticAssetRewrite(url.pathname) : null;
  if (staticPath) {
    const assetUrl = new URL(staticPath, url.origin);
    let rewrittenAsset = await env.ASSETS.fetch(new Request(assetUrl.toString(), request));
    if ((rewrittenAsset.status === 307 || rewrittenAsset.status === 308) && rewrittenAsset.headers.get('location')) {
      const redirectedUrl = new URL(rewrittenAsset.headers.get('location'), url.origin);
      rewrittenAsset = await env.ASSETS.fetch(new Request(redirectedUrl.toString(), request));
    }
    if (rewrittenAsset.ok) return rewrittenAsset;
  }
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const apiOrigin = resolveApiOrigin(env);

    if (
      url.pathname.startsWith('/api/') ||
      url.pathname === '/api' ||
      url.pathname === '/sitemap.xml' ||
      url.pathname === '/robots.txt'
    ) {
      const targetUrl = `${apiOrigin}${url.pathname}${url.search}`;

      const headers = new Headers(request.headers);
      headers.set('X-Forwarded-Host', url.host);
      headers.set('X-Forwarded-Proto', url.protocol.replace(':', ''));
      if (request.cf?.country && !headers.has('CF-IPCountry')) {
        headers.set('CF-IPCountry', String(request.cf.country));
      }

      const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
      const upstreamResponse = await fetch(targetUrl, {
        method: request.method,
        headers,
        body: hasBody ? request.body : undefined,
        redirect: 'manual',
      });

      const responseHeaders = new Headers(upstreamResponse.headers);
      const setCookies =
        typeof upstreamResponse.headers.getSetCookie === 'function'
          ? upstreamResponse.headers.getSetCookie()
          : [];

      if (setCookies.length > 0) {
        responseHeaders.delete('set-cookie');
        for (const cookie of setCookies) {
          responseHeaders.append('set-cookie', cookie.replace(/;\s*Domain=[^;]+/gi, ''));
        }
      }

      return new Response(upstreamResponse.body, {
        status: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
      });
    }

    if (url.pathname === '/version.json') {
      const versionUrl = new URL('/version.json', url.origin);
      const versionResponse = await env.ASSETS.fetch(
        new Request(versionUrl.toString(), {
          method: request.method,
          headers: request.headers,
        }),
      );
      const headers = new Headers(versionResponse.headers);
      headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      headers.set('Pragma', 'no-cache');
      return new Response(versionResponse.body, {
        status: versionResponse.status,
        statusText: versionResponse.statusText,
        headers,
      });
    }

    const assetResponse = await fetchAssetForRequest(request, env, url);
    if (url.pathname.startsWith('/assets/')) {
      if (isHtmlContentType(assetResponse.headers.get('content-type'))) {
        await assetResponse.body?.cancel?.();
        return new Response(request.method === 'HEAD' ? null : 'Not Found', {
          status: 404,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      }
      if (assetResponse.status === 404) {
        const headers = new Headers(assetResponse.headers);
        headers.set('Cache-Control', 'no-store');
        if (request.method === 'HEAD') {
          await assetResponse.body?.cancel?.();
        }
        return new Response(request.method === 'HEAD' ? null : assetResponse.body, {
          status: assetResponse.status,
          statusText: assetResponse.statusText,
          headers,
        });
      }
      if (assetResponse.ok || assetResponse.status === 304) {
        const existingCacheControl = (assetResponse.headers.get('cache-control') || '').toLowerCase();
        if (!existingCacheControl || (!existingCacheControl.includes('immutable') && !existingCacheControl.includes('no-store'))) {
          const headers = new Headers(assetResponse.headers);
          headers.set('Cache-Control', IMMUTABLE_ASSET_CACHE_CONTROL);
          if (assetResponse.status === 304) {
            await assetResponse.body?.cancel?.();
          }
          return new Response(assetResponse.status === 304 ? null : assetResponse.body, {
            status: assetResponse.status,
            statusText: assetResponse.statusText,
            headers,
          });
        }
      }
      return assetResponse;
    }
    const response = await maybeRewriteSeoResponse(request, assetResponse, url.pathname, apiOrigin);
    if (isHtmlContentType(response.headers.get('content-type'))) {
      const headers = new Headers(response.headers);
      headers.set('Cache-Control', 'no-cache');
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }
    return response;
  },
};
