import { Hono } from 'hono';
import type { AppVariables, Env } from '../types';
import { APPLY_ACTION_GLOB, JOB_VIEW_ACTIONS, interactionActionLabel } from '../constants/interactionActions';
import { layout } from '../templates/layout';
import { adminShell } from '../templates/userCenter';
import { breadcrumb, escapeHtml } from '../utils/helpers';

const report = new Hono<{ Bindings: Env; Variables: AppVariables }>();
const path = '/admin/interactions';
const pageSize = 50;
const views = { pages: '页面汇总', buttons: '按钮汇总', jobs: '职位汇总', details: '点击明细' } as const;
type View = keyof typeof views;

// A detail visit also emits a page view. Only the latter belongs in the PV
// column. Unique counts are per job and have their own synthetic page key.
const realEvents = "s.action NOT IN ('job_detail_view', 'unique_view', 'unique_apply')";
const clickEvents = `${realEvents} AND s.action <> 'page_view'`;

function reportUrl(view: View, filters: Record<string, string> = {}, page = 1): string {
  const query = new URLSearchParams({ view });
  for (const [name, value] of Object.entries(filters)) {
    if (value) query.set(name, value);
  }
  if (page > 1) query.set('page', String(page));
  return escapeHtml(`${path}?${query}`);
}

const linkClass = 'text-brand-600 hover:underline break-all';
function cells(...values: string[]): string {
  return `<tr class="border-b border-surface-100">${values.map(v => `<td class="py-2 pr-4">${v}</td>`).join('')}</tr>`;
}

interface JobLabel {
  job_id: number;
  title: string | null;
  slug: string | null;
}

function jobLink(job: JobLabel): string {
  if (!job.job_id) return '—';
  if (!job.slug || !job.title) return `#${job.job_id}`;
  return `<a class="${linkClass}" href="/job/${escapeHtml(encodeURIComponent(job.slug))}">${escapeHtml(job.title)} (#${job.job_id})</a>`;
}

report.get(path, async (c) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Vary', 'Cookie');
  const user = c.get('user');
  if (!user) return c.redirect(`/login?next=${encodeURIComponent(path)}`, 302);
  if (user.role !== 'admin') return c.notFound();

  const q = c.req.query();
  const view: View = q.view === 'details' || q.view === 'buttons' || q.view === 'jobs' ? q.view : 'pages';
  const number = Number(q.page || 1);
  const page = Number.isSafeInteger(number * pageSize) && Number.isInteger(number) && number > 0 ? number : 1;
  const offset = (page - 1) * pageSize;
  const source = view === 'jobs' ? '' : (q.source || '').trim().slice(0, 512);
  const action = view === 'details' ? (q.action || '').slice(0, 96) : '';
  const byJob = view === 'details' || view === 'jobs';
  const job = byJob ? (q.job || '').trim().slice(0, 16) : '';
  const filters = { source, action, job };

  const predicates = [view === 'jobs' ? 's.job_id > 0' : view === 'pages' ? realEvents : clickEvents];
  const parameters: Array<string | number> = [];
  if (source) {
    predicates.push('s.page = ?');
    parameters.push(source);
  }
  if (action) {
    predicates.push('s.action = ?');
    parameters.push(action);
  }
  if (job) {
    predicates.push('s.job_id = ?');
    parameters.push(/^[1-9]\d*$/.test(job) && Number.isSafeInteger(Number(job)) ? Number(job) : -1);
  }
  const where = predicates.join(' AND ');
  const bindings = [...parameters, pageSize + 1, offset];
  let headings: string[];
  let rows: string[];
  if (view === 'pages') {
    const { results } = await c.env.DB.prepare(`
      SELECT s.page, SUM(CASE WHEN s.action = 'page_view' THEN s.total ELSE 0 END) AS visits,
             SUM(CASE WHEN s.action <> 'page_view' THEN s.total ELSE 0 END) AS clicks
      FROM interaction_stats s WHERE ${where} GROUP BY s.page
      ORDER BY visits DESC, clicks DESC, s.page LIMIT ? OFFSET ?
    `).bind(...bindings).all<{ page: string; visits: number; clicks: number }>();
    headings = ['页面', '浏览次数', '按钮点击次数'];
    rows = results.map(r => cells(
      `<a class="${linkClass}" href="${reportUrl('details', { source: r.page })}">${escapeHtml(r.page)}</a>`,
      String(r.visits), String(r.clicks),
    ));
  } else if (view === 'buttons') {
    const { results } = await c.env.DB.prepare(`
      SELECT s.action, SUM(s.total) AS clicks FROM interaction_stats s
      WHERE ${where} GROUP BY s.action ORDER BY clicks DESC, s.action LIMIT ? OFFSET ?
    `).bind(...bindings).all<{ action: string; clicks: number }>();
    headings = ['按钮', '点击次数'];
    rows = results.map(r => cells(
      `<a class="${linkClass}" href="${reportUrl('details', { source, action: r.action })}">${escapeHtml(interactionActionLabel(r.action))}</a>`,
      String(r.clicks),
    ));
  } else if (view === 'jobs') {
    const { results } = await c.env.DB.prepare(`
      WITH ranked AS (
        SELECT s.job_id,
          SUM(CASE WHEN s.action IN (${JOB_VIEW_ACTIONS.map(() => '?')}) THEN s.total ELSE 0 END) AS visits,
          SUM(CASE WHEN s.action GLOB ? THEN s.total ELSE 0 END) AS applies,
          SUM(CASE WHEN s.action = 'unique_view' THEN s.total ELSE 0 END) AS viewers,
          SUM(CASE WHEN s.action = 'unique_apply' THEN s.total ELSE 0 END) AS applicants
        FROM interaction_stats s WHERE ${where} GROUP BY s.job_id
        HAVING visits + applies + viewers + applicants > 0
        ORDER BY visits DESC, applies DESC, s.job_id LIMIT ? OFFSET ?
      )
      SELECT r.*, j.title, j.slug FROM ranked r LEFT JOIN jobs j ON j.id = r.job_id
      ORDER BY r.visits DESC, r.applies DESC, r.job_id
    `).bind(...JOB_VIEW_ACTIONS, APPLY_ACTION_GLOB, ...bindings)
      .all<JobLabel & { visits: number; applies: number; viewers: number; applicants: number }>();
    headings = ['职位', '查看次数', '查看人数', '申请点击次数', '点击申请人数', ''];
    rows = results.map(r => cells(jobLink(r), String(r.visits), String(r.viewers), String(r.applies), String(r.applicants),
      `<a class="${linkClass}" href="${reportUrl('details', { job: String(r.job_id) })}">点击明细</a>`));
  } else {
    const { results } = await c.env.DB.prepare(`
      WITH ranked AS (
        SELECT s.page, s.action, s.job_id, s.total FROM interaction_stats s
        WHERE ${where} ORDER BY s.total DESC, s.page, s.action, s.job_id LIMIT ? OFFSET ?
      )
      SELECT r.*, j.title, j.slug FROM ranked r LEFT JOIN jobs j ON j.id = r.job_id
      ORDER BY r.total DESC, r.page, r.action, r.job_id
    `).bind(...bindings).all<JobLabel & { page: string; action: string; total: number }>();
    headings = ['来源页面', '按钮', '关联职位', '点击次数'];
    rows = results.map(r => cells(escapeHtml(r.page), escapeHtml(interactionActionLabel(r.action)), jobLink(r), String(r.total)));
  }

  const tabs = (Object.keys(views) as View[]).map(v =>
    `<a class="px-3 py-2 rounded text-sm ${view === v ? 'bg-brand-50 font-semibold text-brand-600' : 'text-surface-600'}"
        href="${reportUrl(v, v === 'jobs' ? { job } : { source })}"${view === v ? ' aria-current="page"' : ''}>${views[v]}</a>`
  ).join('');
  const inputClass = 'rounded border border-surface-300 px-2 py-1 text-sm';
  const filtersForm = `<form action="${path}" method="get" class="flex flex-wrap items-end gap-3 my-4 text-sm">
    <input type="hidden" name="view" value="${view}">
    ${view !== 'jobs' ? `<label>页面路径 <input class="${inputClass}" name="source" placeholder="全部页面" value="${escapeHtml(source)}" maxlength="512"></label>` : ''}
    ${byJob ? `<label>职位 ID <input class="${inputClass} w-32" name="job" inputmode="numeric" pattern="[1-9][0-9]*" placeholder="全部职位" value="${escapeHtml(job)}"></label>` : ''}
    ${action ? `<input type="hidden" name="action" value="${escapeHtml(action)}"><span>按钮 · ${escapeHtml(interactionActionLabel(action))}</span>` : ''}
    <button class="px-3 py-1 rounded bg-brand-600 text-white">筛选</button>
    ${source || action || job ? `<a class="${linkClass}" href="${reportUrl(view)}">清除筛选</a>` : ''}
  </form>`;
  const previous = page > 1 ? `<a class="${linkClass}" href="${reportUrl(view, filters, page - 1)}">上一页</a>` : '';
  const next = rows.length > pageSize ? `<a class="${linkClass}" href="${reportUrl(view, filters, page + 1)}">下一页</a>` : '';
  const body = `<section class="bg-white border border-surface-200 rounded shadow-sm p-4 sm:p-6">
    <h1 class="text-2xl font-bold mb-3">访问与点击</h1>
    <nav class="flex flex-wrap gap-2">${tabs}</nav>
    ${view === 'jobs' ? '<p class="text-sm text-surface-500 mt-3">展开职位和打开详情各计一次查看。人数按浏览器去重，申请点击记录前往招聘方的操作。</p>' : ''}
    ${filtersForm}
    <div class="overflow-x-auto"><table class="w-full text-sm text-left">
      <thead><tr class="border-b border-surface-200">${headings.map(h => `<th class="py-2 pr-4">${h}</th>`).join('')}</tr></thead>
      <tbody>${rows.slice(0, pageSize).join('') || `<tr><td colspan="${headings.length}" class="py-6 text-center text-surface-500">暂无统计记录</td></tr>`}</tbody>
    </table></div>
    ${previous || next ? `<nav class="flex items-center gap-4 mt-4 text-sm">${previous}<span>第 ${page} 页</span>${next}</nav>` : ''}
  </section>`;
  const trail = breadcrumb([{ label: '首页', href: '/' }, { label: '访问与点击' }]);
  return c.html(layout('访问与点击 - 远程岛', trail + adminShell(path, body, user), {
    activePath: path, staticUrl: c.env.STATIC_URL, user, noindex: true,
  }));
});

export default report;
