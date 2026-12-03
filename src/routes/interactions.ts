import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Env } from '../types';
import { APPLY_ACTION_GLOB, JOB_VIEW_ACTIONS, isApplyAction, isInteractionAction, isJobViewAction } from '../constants/interactionActions';

const interactions = new Hono<{ Bindings: Env }>();
const publicPages = new Set([
  '/', '/companies', '/categories', '/locations', '/about', '/post-job',
  '/login', '/favorites', '/account', '/feedback', '/salary-report', '/weekly-reports',
  '/jobs/chinese', '/jobs/english-none', '/jobs/english-basic', '/jobs/english-fluent',
]);
const detailPath = /^\/(?:job|company|category|location|country)\/[a-z0-9_-]+$/i;
const weekPath = /^\/weekly-reports\/\d{4}-\d{2}-\d{2}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const summaryActions = [...JOB_VIEW_ACTIONS, 'unique_view', 'unique_apply'];

interface Interaction {
  page: string;
  action: string;
  jobId: number;
}

function isInteraction(value: unknown): value is Interaction {
  if (!value || typeof value !== 'object') return false;
  const { page, action, jobId } = value as Partial<Interaction>;
  if (typeof page !== 'string' || page.length > 512 ||
      !(publicPages.has(page) || detailPath.test(page) || weekPath.test(page))) return false;
  return typeof action === 'string' && isInteractionAction(action) &&
    typeof jobId === 'number' && Number.isSafeInteger(jobId) && jobId >= 0;
}

// Scope the anonymous browser token to each job before handing it to storage.
async function jobVisitor(visitor: string, jobId: number): Promise<string> {
  const bytes = new TextEncoder().encode(jobId + ':' + visitor);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

interactions.post('/api/interactions', bodyLimit({ maxSize: 32 * 1024 }), async (c) => {
  if (c.req.header('Origin') !== new URL(c.req.url).origin) return c.body(null, 403);
  if (c.req.header('Content-Type')?.split(';')[0].trim() !== 'application/json') return c.body(null, 415);
  const payload = await c.req.json<{ events?: unknown; visitor?: unknown }>().catch(() => null);
  if (!Array.isArray(payload?.events) || !payload.events.length || payload.events.length > 32 ||
      !payload.events.every(isInteraction)) return c.body(null, 400);
  const visitor = payload.visitor;
  if (visitor != null && (typeof visitor !== 'string' || !uuid.test(visitor))) return c.body(null, 400);

  const events = await Promise.all(payload.events.map(async ({ page, action, jobId }: Interaction) => {
    const event = { page, action, jobId };
    if (!visitor || !jobId) return event;
    const uniqueAction = isJobViewAction(action) ? 'unique_view' : isApplyAction(action) ? 'unique_apply' : undefined;
    return uniqueAction ? { ...event, uniqueAction, visitor: await jobVisitor(visitor, jobId) } : event;
  }));
  const namespace = c.env.INTERACTION_BUFFER;
  const buffer = namespace.get(namespace.idFromName('site'));
  // Ack only after the batch is durable. The browser submits it in the
  // background, so neither navigation nor rendering waits on this request.
  const receipt = await buffer.fetch('https://buffer.internal/events', {
    method: 'POST',
    body: JSON.stringify(events),
  });
  if (!receipt.ok) return c.body(null, 503);
  return c.body(null, 204);
});

interactions.get('/api/interactions/jobs', async (c) => {
  const raw = (c.req.query('ids') || '').split(',');
  if (raw.length > 50 || raw.some(id => !/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id)))) {
    return c.json({ error: '无效的职位编号' }, 400);
  }
  const ids = [...new Set(raw.map(Number))];
  const jobs: Record<number, { views: number; applies: number; viewers: number; applicants: number }> = {};
  for (const id of ids) jobs[id] = { views: 0, applies: 0, viewers: 0, applicants: 0 };

  const rows = await c.env.DB.prepare(`
    SELECT job_id, action, SUM(total) AS total FROM interaction_stats
    WHERE job_id IN (${ids.map(() => '?').join(',')}) AND (action IN (${summaryActions.map(() => '?').join(',')}) OR action GLOB ?)
    GROUP BY job_id, action
  `).bind(...ids, ...summaryActions, APPLY_ACTION_GLOB).all<{ job_id: number; action: string; total: number }>();
  for (const { job_id, action, total } of rows.results) {
    const counts = jobs[job_id];
    if (action === 'unique_view') counts.viewers += total;
    else if (action === 'unique_apply') counts.applicants += total;
    else if (isJobViewAction(action)) counts.views += total;
    else counts.applies += total;
  }
  c.header('Cache-Control', 'public, max-age=60');
  return c.json({ jobs });
});

export default interactions;
