import { Hono } from 'hono';
import { cache } from 'hono/cache';
import { Env, AppVariables } from './types';
import pages from './routes/pages';
import api from './routes/api';
import auth from './routes/auth';
import favorites from './routes/favorites';
import subscriptions from './routes/subscriptions';
import telegram from './routes/telegram';
import feedback from './routes/feedback';
import account from './routes/account';
import jobSubmissions from './routes/jobSubmissions';
import taxonomy from './routes/taxonomy';
import feeds from './routes/feeds';
import og from './routes/og';
import interactions from './routes/interactions';
import interactionReport from './routes/interactionReport';
import { syncJobs, recountEntityJobs } from './services/jobSync';
import { deliverSubscriptionAlerts } from './services/subscriptions';
import { runWeeklyDigest } from './services/weekly';
import { ENGLISH_LEVEL_GROUPS } from './constants/englishLevel';
import { activeCutoff } from './utils/helpers';
import { appScript, appScriptAssetFilename } from './public/app';
import { appStyles, appStylesAssetFilename } from './public/styles';
import { sessionMiddleware } from './middleware/session';
import { anonymousHomeCache, htmlCacheMiddleware } from './middleware/cache';

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// Anonymous metrics need neither session resolution in D1 nor API-wide CORS.
app.route('/', interactions);
app.use('*', htmlCacheMiddleware);

app.use('/api/*', async (c, next) => {
  const path = c.req.path;
  const isUserScoped =
    path.startsWith('/api/auth') ||
    path.startsWith('/api/favorites') ||
    path.startsWith('/api/subscriptions') ||
    path.startsWith('/api/telegram') ||
    path.startsWith('/api/feedback') ||
    path.startsWith('/api/account') ||
    path.startsWith('/api/admin') ||
    path.startsWith('/api/job-submissions') ||
    path.startsWith('/api/companies');

  if (!isUserScoped) {
    c.header('Access-Control-Allow-Origin', '*');
    c.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (c.req.method === 'OPTIONS') return new Response(null, { status: 204 });
  }
  await next();
});

app.get(
  '/static/*',
  cache({ cacheName: 'yuanchengdao-static', cacheControl: 'public, max-age=86400' })
);

app.get('/r2/*', async (c) => {
  const key = c.req.path.replace('/r2/', '');
  const object = await c.env.R2.get(key);
  if (!object) return c.notFound();
  c.header('Content-Type', object.httpMetadata?.contentType || 'application/octet-stream');
  c.header('Cache-Control', 'public, max-age=86400');
  return c.body(object.body as ReadableStream);
});

app.get(`/js/${appScriptAssetFilename}`, (c) => {
  c.header('Content-Type', 'application/javascript');
  c.header('Cache-Control', 'public, max-age=31536000, immutable');
  return c.body(appScript);
});

app.get(`/css/${appStylesAssetFilename}`, (c) => {
  c.header('Content-Type', 'text/css');
  c.header('Cache-Control', 'public, max-age=31536000, immutable');
  return c.body(appStyles);
});

// Public assets above do not need a D1 session lookup.
app.use('*', sessionMiddleware);
app.use('/', anonymousHomeCache);

app.route('/', feeds);
app.route('/', og);
app.route('/', pages);
app.route('/', api);
app.route('/', auth);
app.route('/', favorites);
app.route('/', subscriptions);
app.route('/', telegram);
app.route('/', feedback);
app.route('/', account);
app.route('/', jobSubmissions);
app.route('/', taxonomy);
app.route('/', interactionReport);

app.get('/robots.txt', (c) => {
  // Signed-in and admin surfaces render nothing a crawler can use, and every
  // request they make costs crawl budget that should go to job pages instead.
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /account',
    'Disallow: /favorites',
    'Disallow: /login',
    'Disallow: /admin/',
    'Disallow: /users',
    '',
    `Sitemap: ${c.env.SITE_URL}/sitemap.xml`,
  ];
  return c.text(lines.join('\n'));
});

/**
 * Sitemaps are regenerated per request and were uncached, so every crawler hit
 * re-ran the queries below. An hour is well inside the crawl cadence.
 */
function sitemapResponse(body: string): Response {
  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}

app.get('/sitemap.xml', (c) => {
  const site = c.env.SITE_URL;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>${site}/sitemap-pages.xml</loc></sitemap>
  <sitemap><loc>${site}/sitemap-categories.xml</loc></sitemap>
  <sitemap><loc>${site}/sitemap-locations.xml</loc></sitemap>
  <sitemap><loc>${site}/sitemap-companies.xml</loc></sitemap>
  <sitemap><loc>${site}/sitemap-jobs.xml</loc></sitemap>
  <sitemap><loc>${site}/sitemap-countries.xml</loc></sitemap>
</sitemapindex>`;
  return sitemapResponse(xml);
});

app.get('/sitemap-pages.xml', (c) => {
  const site = c.env.SITE_URL;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${site}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>
  <url><loc>${site}/companies</loc><changefreq>daily</changefreq><priority>0.7</priority></url>
  <url><loc>${site}/locations</loc><changefreq>daily</changefreq><priority>0.7</priority></url>
  <url><loc>${site}/categories</loc><changefreq>daily</changefreq><priority>0.7</priority></url>
  <url><loc>${site}/about</loc><changefreq>monthly</changefreq><priority>0.3</priority></url>
  <url><loc>${site}/post-job</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>
  <url><loc>${site}/salary-report</loc><changefreq>daily</changefreq><priority>0.8</priority></url>
  <url><loc>${site}/jobs/chinese</loc><changefreq>daily</changefreq><priority>0.9</priority></url>
  <url><loc>${site}/weekly-reports</loc><changefreq>weekly</changefreq><priority>0.7</priority></url>
  <url><loc>${site}/feedback</loc><changefreq>monthly</changefreq><priority>0.2</priority></url>
${ENGLISH_LEVEL_GROUPS.map((g) => `  <url><loc>${site}/jobs/english-${g.slug}</loc><changefreq>daily</changefreq><priority>0.8</priority></url>`).join('\n')}
</urlset>`;
  return sitemapResponse(xml);
});

app.get('/sitemap-categories.xml', async (c) => {
  const site = c.env.SITE_URL;
  const terms = await c.env.DB.prepare(
    'SELECT slug FROM search_terms WHERE is_active = 1 AND slug IS NOT NULL AND term_cn IS NOT NULL'
  ).all();
  const urls = (terms.results || []).map((t: Record<string, unknown>) =>
    `<url><loc>${site}/category/${t.slug}</loc><changefreq>daily</changefreq><priority>0.9</priority></url>`
  ).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  ${urls}
</urlset>`;
  return sitemapResponse(xml);
});

app.get('/sitemap-locations.xml', async (c) => {
  const site = c.env.SITE_URL;
  const locations = await c.env.DB.prepare(
    `SELECT lo.slug FROM locations lo
     WHERE lo.is_active = 1
       AND EXISTS (SELECT 1 FROM jobs j WHERE j.location_id = lo.id AND j.posted_at >= ?)
     ORDER BY lo.job_count DESC`
  ).bind(activeCutoff()).all();
  const urls = (locations.results || []).map((lo: Record<string, unknown>) =>
    `<url><loc>${site}/location/${lo.slug}</loc><changefreq>daily</changefreq><priority>0.7</priority></url>`
  ).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  ${urls}
</urlset>`;
  return sitemapResponse(xml);
});

app.get('/sitemap-countries.xml', async (c) => {
  const site = c.env.SITE_URL;
  const countries = await c.env.DB.prepare(
    `SELECT ct.slug FROM countries ct
     WHERE ct.is_active = 1
       AND EXISTS (SELECT 1 FROM jobs j WHERE j.country_id = ct.id AND j.posted_at >= ?)
     ORDER BY ct.job_count DESC`
  ).bind(activeCutoff()).all();
  const urls = (countries.results || []).map((ct: Record<string, unknown>) =>
    `<url><loc>${site}/country/${ct.slug}</loc><changefreq>daily</changefreq><priority>0.8</priority></url>`
  ).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  ${urls}
</urlset>`;
  return sitemapResponse(xml);
});

app.get('/sitemap-companies.xml', async (c) => {
  const site = c.env.SITE_URL;
  // job_count is only decremented when a job is deleted at 90 days, while the
  // company page lists the last 30 — so filtering on it advertised thousands of
  // URLs that render an empty list. Ask the jobs table what is actually live.
  const companies = await c.env.DB.prepare(
    `SELECT co.slug FROM companies co
     WHERE EXISTS (SELECT 1 FROM jobs j WHERE j.company_id = co.id AND j.posted_at >= ?)
     ORDER BY co.job_count DESC`
  ).bind(activeCutoff()).all();
  const urls = (companies.results || []).map((co: Record<string, unknown>) =>
    `<url><loc>${site}/company/${co.slug}</loc><changefreq>weekly</changefreq><priority>0.6</priority></url>`
  ).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  ${urls}
</urlset>`;
  return sitemapResponse(xml);
});

app.get('/sitemap-jobs.xml', async (c) => {
  const site = c.env.SITE_URL;
  // Only postings still inside the active window. Between 30 and 90 days a job
  // page still resolves, but it renders an "已过期" banner and is served
  // noindex — advertising those in the sitemap asks Google to crawl pages we
  // have already told it not to keep.
  const cutoff = activeCutoff();
  const jobs = await c.env.DB.prepare(
    // Was LIMIT 5000, and production sat at exactly 5000 — i.e. silently
    // truncated. The sitemap format itself caps at 50,000 URLs per file; if this
    // bound is ever reached, split this into /sitemap-jobs-N.xml instead.
    'SELECT slug, updated_at FROM jobs WHERE posted_at >= ? ORDER BY created_at DESC LIMIT 45000'
  ).bind(cutoff).all();
  const urls = (jobs.results || []).map((j: Record<string, unknown>) => {
    const raw = (j.updated_at as string) || new Date().toISOString();
    const date = raw.substring(0, 10);
    return `<url><loc>${site}/job/${j.slug}</loc><lastmod>${date}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`;
  }).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  ${urls}
</urlset>`;
  return sitemapResponse(xml);
});

app.notFound((c) => {
  return c.html(`
    <!DOCTYPE html>
    <html lang="zh-CN">
    <head><meta charset="UTF-8"><title>404 | 远程岛</title>
    <link rel="icon" href="/favicon.ico" type="image/x-icon">
    <link rel="stylesheet" href="/css/${appStylesAssetFilename}"></head>
    <body class="bg-stone-50 flex items-center justify-center min-h-screen">
      <div class="text-center">
        <img src="/yuanchengdao-logo.png" alt="远程岛" class="h-12 mx-auto mb-4" width="96" height="48" decoding="async">
        <h1 class="text-3xl font-bold mb-2">页面未找到</h1>
        <p class="text-stone-500 mb-6">你访问的页面不存在</p>
        <a href="/" class="px-6 py-3 bg-orange-500 text-white rounded font-semibold hover:bg-orange-600 transition">返回首页</a>
      </div>
    </body>
    </html>
  `, 404);
});

export { InteractionBuffer } from './services/interactionBuffer';

export default {
  fetch: app.fetch,

  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    try {
      const waitUntil = typeof ctx?.waitUntil === 'function' ? ctx.waitUntil.bind(ctx) : null;
      const cron = typeof (event as unknown as { cron?: unknown })?.cron === 'string'
        ? (event as unknown as { cron: string }).cron
        : '';

      if (cron === '0 22,23,0-15 * * *') {
        const telegramSubscriptionJob = deliverSubscriptionAlerts(env, 'telegram').catch((err) => {
          const message = err instanceof Error ? (err.stack || err.message) : String(err);
          console.error(`Telegram subscription alerts failed: ${message}`);
        });
        // Daily email digest at 22:00 UTC (06:00 CST)
        const now = new Date();
        const emailSubscriptionJob = now.getUTCHours() === 22
          ? deliverSubscriptionAlerts(env, 'email').catch((err) => {
              const message = err instanceof Error ? (err.stack || err.message) : String(err);
              console.error(`Email subscription alerts failed: ${message}`);
            })
          : Promise.resolve();
        // Weekly digest: Sunday 22:00 UTC == Monday 06:00 CST
        const weeklyJob = now.getUTCDay() === 0 && now.getUTCHours() === 22
          ? runWeeklyDigest(env).then((r) => console.log(`Weekly digest sent to ${r.sent} users`)).catch((err) => {
              const message = err instanceof Error ? (err.stack || err.message) : String(err);
              console.error(`Weekly digest failed: ${message}`);
            })
          : Promise.resolve();
        // Hourly is enough: the counters only drift as jobs cross the 30-day
        // boundary, and every page that shows them tolerates an hour of lag.
        const recountJob = recountEntityJobs(env).catch((err) => {
          const message = err instanceof Error ? (err.stack || err.message) : String(err);
          console.error(`Entity job_count recount failed: ${message}`);
        });
        const combined = Promise.all([telegramSubscriptionJob, emailSubscriptionJob, weeklyJob, recountJob]);
        if (waitUntil) waitUntil(combined);
        else await combined;
        return;
      }

      const job = syncJobs(env).catch((err) => {
        const message = err instanceof Error ? (err.stack || err.message) : String(err);
        console.error(`Scheduled sync failed: ${message}`);
      });
      if (waitUntil) waitUntil(job);
      else await job;
    } catch (err) {
      const message = err instanceof Error ? (err.stack || err.message) : String(err);
      console.error(`Scheduled handler crashed: ${message}`);
    }
  },
};
