import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { anonymousHomeCache, htmlCacheMiddleware } from '../src/middleware/cache.ts';
import { SESSION_COOKIE } from '../src/services/auth.ts';

function fixture(t, render) {
  const entries = new Map();
  const cache = {
    async match(key) { return entries.get(key.url)?.clone(); },
    async put(key, response) { entries.set(key.url, response); },
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  Object.defineProperty(globalThis, 'caches', { value: { default: cache }, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'caches', original);
    else delete globalThis.caches;
  });

  const app = new Hono();
  let renders = 0;
  app.use('*', htmlCacheMiddleware);
  app.use('*', async (c, next) => {
    c.set('user', c.req.header('x-test-user') || null);
    await next();
  });
  app.use('/', anonymousHomeCache);
  app.all('*', c => {
    renders++;
    return render ? render(c) : c.html(`${c.get('user') || 'anonymous'} render ${renders}`);
  });

  return {
    cache, entries,
    async request(path = '/', init = {}, env = { CF_VERSION_METADATA: { id: 'v1' } }) {
      const pending = [];
      const response = await app.request('https://jobs.example' + path, init, env, {
        waitUntil(promise) { pending.push(promise); },
      });
      await Promise.all(pending);
      return response;
    },
  };
}

function assertPrivate(response) {
  assert.match(response.headers.get('Cache-Control'), /\bprivate\b/);
  assert.doesNotMatch(response.headers.get('Cache-Control'), /\bpublic\b/);
  assert.equal(response.headers.get('Vary'), 'Cookie');
}

test('anonymous homepage shares its edge copy across tracking parameters and analytics cookies', async t => {
  const f = fixture(t);
  const first = await f.request('/?utm_source=community&gclid=1');
  assert.equal(first.headers.get('X-Home-Cache'), 'MISS');
  assertPrivate(first);
  assert.equal(await first.text(), 'anonymous render 1');
  assert.equal(f.entries.size, 1);
  const stored = [...f.entries.values()][0];
  assert.match(stored.headers.get('Cache-Control'), /\bpublic\b/);
  assert.match(stored.headers.get('Cache-Control'), /\bmax-age=120\b/);
  stored.headers.set('Age', '12');
  for (const path of ['/', '/?utm_term=a&fbclid=2']) {
    const hit = await f.request(path, { headers: { Cookie: '_ga=analytics' } });
    assertPrivate(hit);
    assert.equal(hit.headers.get('X-Home-Cache'), 'HIT');
    assert.equal(hit.headers.get('Age'), null);
    assert.equal(await hit.text(), 'anonymous render 1');
  }
});

test('credentials and resolved users neither populate nor consume shared HTML', async t => {
  const f = fixture(t);
  const credentials = [{ Cookie: `${SESSION_COOKIE}=expired` }, { Authorization: 'Bearer test' }, { 'x-test-user': 'Alice' }];
  for (const headers of credentials) {
    const bypass = await f.request('/', { headers });
    assertPrivate(bypass);
    assert.equal(bypass.headers.get('X-Home-Cache'), null);
  }
  assert.equal(f.entries.size, 0);
  const first = await f.request();
  const publicHtml = await first.text();
  for (const headers of credentials) {
    const bypass = await f.request('/', { headers });
    assert.notEqual(await bypass.text(), publicHtml);
    assertPrivate(bypass);
  }
  assert.equal(await (await f.request()).text(), publicHtml);
});

test('only the default GET / is shared; filters, page numbers, other routes and methods bypass', async t => {
  const f = fixture(t);
  const first = await f.request();
  const original = await first.text();
  for (const path of ['/?q=engineer&utm_source=group', '/?location=london', '/?page=1', '/?page=2', '/?chinese=1', '/?unknown=1', '/about']) {
    const res = await f.request(path);
    assert.equal(res.headers.get('X-Home-Cache'), null, path);
    assert.notEqual(await res.text(), original, path);
  }
  for (const method of ['POST', 'HEAD']) {
    const res = await f.request('/', { method });
    assert.equal(res.headers.get('X-Home-Cache'), null, method);
  }
  assert.equal(f.entries.size, 1);
  assert.equal(await (await f.request()).text(), original);
});

test('release keys isolate builds and absent version metadata disables caching', async t => {
  const f = fixture(t);
  const v1 = await (await f.request()).text();
  const v2 = { CF_VERSION_METADATA: { id: 'v2' } };
  const nextRelease = await f.request('/', {}, v2);
  assert.equal(nextRelease.headers.get('X-Home-Cache'), 'MISS');
  const v2Html = await nextRelease.text();
  assert.notEqual(v1, v2Html);
  assert.equal(await (await f.request('/', {}, v2)).text(), v2Html);
  assert.equal(await (await f.request()).text(), v1);
  for (const env of [{}, { CF_VERSION_METADATA: { id: '' } }]) {
    const uncached = await f.request('/', {}, env);
    assert.equal(uncached.headers.get('X-Home-Cache'), null);
  }
  assert.equal(f.entries.size, 2);
});

test('responses carrying a cookie or route-specific cache policy, errors and non-HTML skip storage', async t => {
  const f = fixture(t, c => {
    switch (c.req.header('x-test-response')) {
      case 'cookie': c.header('Set-Cookie', 'example=private'); break;
      case 'vary': c.header('Vary', 'Accept-Language'); break;
      case 'policy': c.header('Cache-Control', 'private, no-store'); break;
      case 'error': return c.html('unavailable', 503);
      case 'json': return c.json({ ok: true });
    }
    return c.html('rendered');
  });
  for (const kind of ['cookie', 'vary', 'policy', 'error', 'json']) {
    const res = await f.request('/', { headers: { 'x-test-response': kind } });
    assert.equal(res.headers.get('X-Home-Cache'), null, kind);
    assert.equal(f.entries.size, 0, kind);
  }
});

test('cache service failures still return privately cached browser HTML', async t => {
  const f = fixture(t);
  t.mock.method(console, 'warn', () => {});
  t.mock.method(f.cache, 'match', async () => { throw Error('lookup unavailable'); });
  t.mock.method(f.cache, 'put', async () => { throw Error('cache full'); });
  for (let i = 1; i <= 2; i++) {
    const res = await f.request();
    assert.equal(res.status, 200);
    assertPrivate(res);
    assert.equal(await res.text(), `anonymous render ${i}`);
  }
});
