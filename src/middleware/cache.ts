import { createMiddleware } from 'hono/factory';
import { getCookie } from 'hono/cookie';
import { SESSION_COOKIE } from '../services/auth';
import { Env, AppVariables } from '../types';

// Only the unfiltered public landing page is identical across visitors.
// Keep the edge copy separate from the browser's session-sensitive response.
export const anonymousHomeCache = createMiddleware<{ Bindings: Env; Variables: AppVariables }>(
  async (c, next) => {
    if (c.req.method !== 'GET' || c.req.path !== '/') return next();
    if (c.get('user') || getCookie(c, SESSION_COOKIE) !== undefined || c.req.header('Authorization') !== undefined) {
      return next();
    }
    const url = new URL(c.req.url);
    for (const key of url.searchParams.keys()) {
      if (!key.startsWith('utm_') && key !== 'gclid' && key !== 'fbclid') return next();
    }
    const version = c.env.CF_VERSION_METADATA?.id;
    const cache = typeof caches === 'undefined' ? undefined : caches.default;
    if (!version || !cache) return next();

    const key = new Request(new URL('/.worker-cache/home/' + encodeURIComponent(version), url));
    try {
      const hit = await cache.match(key);
      if (hit) {
        const headers = new Headers(hit.headers);
        headers.delete('Cache-Control');
        headers.delete('Age');
        headers.set('X-Home-Cache', 'HIT');
        // The outer htmlCacheMiddleware sets private browser caching on return.
        return new Response(hit.body, { headers });
      }
    } catch (error) {
      console.warn('Homepage cache lookup failed', error);
    }

    await next();
    const responseHeaders = c.res.headers;
    if (c.res.status !== 200 || !responseHeaders.get('Content-Type')?.startsWith('text/html')) return;
    if (responseHeaders.has('Set-Cookie') || responseHeaders.has('Vary') || responseHeaders.has('Cache-Control')) return;
    const copy = c.res.clone();
    const headers = new Headers(copy.headers);
    headers.set('Cache-Control', 'public, max-age=120');
    c.executionCtx.waitUntil(cache.put(key, new Response(copy.body, { headers })).catch(error => {
      console.warn('Homepage cache write failed', error);
    }));
    c.header('X-Home-Cache', 'MISS');
  },
);

function isSkippedPath(path: string): boolean {
  return (
    path.startsWith('/static/') ||
    path.startsWith('/r2/') ||
    path.startsWith('/js/') ||
    path.startsWith('/css/') ||
    path === '/robots.txt' ||
    path.startsWith('/sitemap') ||
    path.startsWith('/og/') ||
    path.endsWith('/feed.xml')
  );
}

export const htmlCacheMiddleware = createMiddleware<{ Bindings: Env; Variables: AppVariables }>(
  async (c, next) => {
    await next();

    if (isSkippedPath(c.req.path)) return;
    // Handlers that opt into caching (user-independent JSON) keep their own header.
    if (c.res.headers.get('Cache-Control')) return;

    const contentType = c.res.headers.get('Content-Type') || '';
    if (contentType.includes('text/html') || contentType.includes('application/json')) {
      // `no-cache` (revalidate before reuse), NOT `no-store`. A `no-store` page is
      // evicted from the back/forward cache as soon as anything writes a cookie
      // while it sits there — and gtag writes `_ga` on the next page view — so
      // every "back" from a job detail page paid a full round trip. Requires the
      // Cloudflare cache rule for HTML to respect origin headers; the zone's
      // Browser Cache TTL override would otherwise rewrite this into a real max-age.
      c.res.headers.set('Cache-Control', 'private, no-cache, must-revalidate');
      c.res.headers.set('Vary', 'Cookie');
    }
  },
);
