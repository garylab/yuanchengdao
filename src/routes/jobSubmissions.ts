import { Hono } from 'hono';
import { Env, AppVariables } from '../types';
import { checkRateLimit, isValidEmail, normalizeEmail } from '../services/auth';
import { parseEnglishLevel } from '../constants/englishLevel';
import {
  sendAdminNewSubmissionEmail,
  sendSubmissionDecisionEmail,
  sendSubmissionReceivedEmail,
} from '../services/email';
import { loadSubmission, publishSubmission } from '../services/jobSubmissions';
import { sendTelegramDirectMessage } from '../services/telegramDm';
import { escapeTelegram } from '../services/subscriptions';

const jobSubmissions = new Hono<{ Bindings: Env; Variables: AppVariables }>();

function clientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  return c.req.header('CF-Connecting-IP') || c.req.header('X-Forwarded-For')?.split(',')[0]?.trim() || 'unknown';
}

function normalizeUrl(raw: string | null | undefined): string | null | 'invalid' {
  const value = (raw || '').trim();
  if (!value) return null;
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (!['http:', 'https:'].includes(url.protocol)) return 'invalid';
    return url.toString();
  } catch {
    return 'invalid';
  }
}

const LOCATION_REQUIREMENTS = new Set([0, 1, 2, 3, 4]);
const SCHEDULE_TYPES = new Set(['全职', '兼职', '合同制', '实习']);
const PAY_CYCLES = new Set(['hour', 'day', 'week', 'month', 'year']);

const LOGO_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};
const LOGO_MAX_BYTES = 2 * 1024 * 1024;

jobSubmissions.post('/api/job-submissions/logo', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: '请先登录' }, 401);
  const ip = clientIp(c);
  const allowed = await checkRateLimit(c.env.DB, `logo-upload:${ip}`, 20, 60);
  if (!allowed) return c.json({ error: '上传过于频繁，请稍后再试' }, 429);

  const form = await c.req.formData().catch(() => null);
  const raw = form?.get('file');
  if (!raw || typeof raw === 'string') return c.json({ error: '请选择文件' }, 400);
  const file = raw as unknown as { type: string; size: number; arrayBuffer(): Promise<ArrayBuffer> };
  const ext = LOGO_TYPES[file.type];
  if (!ext) return c.json({ error: '仅支持 PNG / JPG / WebP / SVG' }, 400);
  if (file.size <= 0 || file.size > LOGO_MAX_BYTES) return c.json({ error: '文件需 ≤ 2MB' }, 400);

  const uuid = crypto.randomUUID();
  const key = `submissions/${uuid}.${ext}`;
  await c.env.R2.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  return c.json({ key });
});

jobSubmissions.post('/api/job-submissions', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: '请先登录' }, 401);
  const body = await c.req.json<{
    companyName?: string;
    companyWebsite?: string;
    companyLogo?: string;
    title?: string;
    description?: string;
    applyUrl?: string;
    applyEmail?: string;
    locationText?: string;
    locationId?: number | null;
    locationRequirement?: number;
  locationRequirementLabel?: string;
    englishLevel?: string;
    scheduleType?: string;
    salaryText?: string;
    salaryLower?: number;
    salaryUpper?: number;
    salaryPayCycle?: string;
    contactEmail?: string;
  }>().catch(() => null);
  if (!body) return c.json({ error: '无效请求' }, 400);

  const companyLogo = (body.companyLogo || '').trim() || null;
  if (companyLogo && !/^submissions\/[a-f0-9-]{36}\.(png|jpg|webp|svg)$/.test(companyLogo)) {
    return c.json({ error: 'logo 文件无效' }, 400);
  }

  const companyName = (body.companyName || '').trim();
  const title = (body.title || '').trim();
  const description = (body.description || '').trim();
  if (companyName.length < 2 || companyName.length > 120) return c.json({ error: '请填写公司名称' }, 400);
  if (title.length < 2 || title.length > 120) return c.json({ error: '请填写职位名称' }, 400);
  if (description.length < 50) return c.json({ error: '职位描述至少 50 个字符，请补充职责与要求' }, 400);
  if (description.length > 8000) return c.json({ error: '职位描述过长' }, 400);

  const companyWebsite = normalizeUrl(body.companyWebsite);
  if (companyWebsite === 'invalid') return c.json({ error: '公司官网链接格式不正确' }, 400);
  const applyUrl = normalizeUrl(body.applyUrl);
  if (applyUrl === 'invalid') return c.json({ error: '申请链接格式不正确' }, 400);

  const applyEmailRaw = (body.applyEmail || '').trim();
  const applyEmail = applyEmailRaw ? normalizeEmail(applyEmailRaw) : null;
  if (applyEmail && !isValidEmail(applyEmail)) return c.json({ error: '申请邮箱格式不正确' }, 400);
  if (!applyUrl && !applyEmail) return c.json({ error: '请提供申请链接或申请邮箱' }, 400);

  const contactEmailRaw = (body.contactEmail || user?.email || '').trim();
  const contactEmail = contactEmailRaw ? normalizeEmail(contactEmailRaw) : '';
  if (!contactEmail || !isValidEmail(contactEmail)) return c.json({ error: '请填写有效的联系邮箱' }, 400);

  const locationText = (body.locationText || '').trim().slice(0, 120) || null;
  if (!locationText) return c.json({ error: '请填写公司所在地' }, 400);
  // Picked from the taxonomy dropdown: lets the job land on /location/:slug at
  // approval without the admin retyping the place. Free text alone is still
  // accepted for cities we have not collected yet.
  const locationIdRaw = Number(body.locationId ?? 0);
  let locationId: number | null = null;
  if (Number.isFinite(locationIdRaw) && locationIdRaw > 0) {
    const row = await c.env.DB.prepare('SELECT id FROM locations WHERE id = ? AND is_active = 1')
      .bind(Math.round(locationIdRaw)).first<{ id: number }>();
    if (!row) return c.json({ error: '所选地点不存在，请重新选择' }, 400);
    locationId = row.id;
  }
  const locationRequirement = Number(body.locationRequirement ?? 0);
  if (!LOCATION_REQUIREMENTS.has(locationRequirement)) return c.json({ error: '地点要求无效' }, 400);
  // Which country/region, so the badge can read "仅限美国" instead of "限本国".
  const locationRequirementLabel = locationRequirement === 0
    ? null
    : (body.locationRequirementLabel || '').trim().slice(0, 40) || null;
  const englishLevel = parseEnglishLevel(body.englishLevel);
  const scheduleType = (body.scheduleType || '').trim();
  if (scheduleType && !SCHEDULE_TYPES.has(scheduleType)) return c.json({ error: '工作类型无效' }, 400);
  const salaryText = (body.salaryText || '').trim().slice(0, 80) || null;
  const salaryLower = Math.max(0, Math.round(Number(body.salaryLower) || 0));
  const salaryUpper = Math.max(0, Math.round(Number(body.salaryUpper) || 0));
  if (salaryLower > 0 && salaryUpper > 0 && salaryLower > salaryUpper) return c.json({ error: '薪资下限不能高于上限' }, 400);
  const salaryPayCycle = PAY_CYCLES.has(body.salaryPayCycle || '') ? (body.salaryPayCycle as string) : 'month';

  const ip = clientIp(c);
  const allowed = await checkRateLimit(c.env.DB, `job-submit:${ip}`, 5, 60);
  if (!allowed) return c.json({ error: '提交过于频繁，请稍后再试' }, 429);

  const inserted = await c.env.DB.prepare(`
    INSERT INTO job_submissions
      (user_id, company_name, company_website, company_logo, title, description, apply_url, apply_email, location_text,
       location_id, location_requirement, location_requirement_label, english_level, schedule_type, salary_text, salary_lower, salary_upper, salary_pay_cycle,
       contact_email, ip, user_agent)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING id
  `).bind(
    user?.id ?? null, companyName, companyWebsite, companyLogo, title, description, applyUrl, applyEmail, locationText,
    locationId, locationRequirement, locationRequirementLabel, englishLevel, scheduleType || null, salaryText, salaryLower, salaryUpper, salaryPayCycle,
    contactEmail, ip, c.req.header('User-Agent') || null,
  ).first<{ id: number }>();

  const submissionId = inserted?.id ?? 0;
  const info = { id: submissionId, title, company_name: companyName };

  const notify = async () => {
    await sendSubmissionReceivedEmail(c.env, contactEmail, info).catch(() => null);
    const admins = await c.env.DB.prepare(
      "SELECT email, telegram_chat_id FROM users WHERE role = 'admin'"
    ).all<{ email: string; telegram_chat_id: string | null }>();
    const base = c.env.SITE_URL.replace(/\/$/, '');
    const tgText = [
      `<b>[待审核] 新职位投递 #${submissionId}</b>`,
      `${escapeTelegram(companyName)} · ${escapeTelegram(title)}`,
      `联系邮箱：${escapeTelegram(contactEmail)}`,
      `<a href="${escapeTelegram(`${base}/admin/submissions`)}">前往审核 →</a>`,
    ].join('\n');
    for (const admin of admins.results || []) {
      await sendAdminNewSubmissionEmail(c.env, admin.email, { ...info, contact_email: contactEmail }).catch(() => null);
      if (admin.telegram_chat_id) {
        await sendTelegramDirectMessage(c.env, admin.telegram_chat_id, tgText).catch(() => null);
      }
    }
  };
  c.executionCtx.waitUntil(notify());

  return c.json({ ok: true, id: submissionId });
});

jobSubmissions.post('/api/job-submissions/:id/approve', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: '请先登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '无权限' }, 403);

  const id = parseInt(c.req.param('id'), 10);
  if (!Number.isFinite(id) || id <= 0) return c.json({ error: '无效记录' }, 400);

  const body = await c.req.json<{
    searchTermId?: number;
    countryCode?: string | null;
    locationName?: string | null;
    locationNameCn?: string | null;
    adminNotes?: string | null;
  }>().catch(() => null);
  if (!body) return c.json({ error: '无效请求' }, 400);

  const searchTermId = Number(body.searchTermId);
  if (!Number.isFinite(searchTermId) || searchTermId <= 0) return c.json({ error: '请选择职位' }, 400);
  const term = await c.env.DB.prepare('SELECT id FROM search_terms WHERE id = ? AND is_active = 1').bind(searchTermId).first<{ id: number }>();
  if (!term) return c.json({ error: '职位不存在' }, 400);

  const submission = await loadSubmission(c.env, id);
  if (!submission) return c.json({ error: '记录不存在' }, 404);
  if (submission.status !== 'pending') return c.json({ error: '该投递已处理' }, 409);

  const countryCode = (body.countryCode || '').trim().toLowerCase() || null;
  const locationName = (body.locationName || '').trim() || null;
  const locationNameCn = (body.locationNameCn || '').trim() || null;

  const published = await publishSubmission(c.env, submission, { searchTermId, countryCode, locationName, locationNameCn });

  if (body.adminNotes !== undefined) {
    await c.env.DB.prepare('UPDATE job_submissions SET admin_notes = ? WHERE id = ?')
      .bind((body.adminNotes || '').trim() || null, id).run();
  }

  c.executionCtx.waitUntil(
    sendSubmissionDecisionEmail(c.env, submission.contact_email, {
      id: submission.id, title: submission.title, company_name: submission.company_name,
    }, true, { jobSlug: published.slug }).catch(() => null),
  );

  return c.json({ ok: true, jobId: published.jobId, slug: published.slug });
});

jobSubmissions.post('/api/job-submissions/:id/reject', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: '请先登录' }, 401);
  if (user.role !== 'admin') return c.json({ error: '无权限' }, 403);

  const id = parseInt(c.req.param('id'), 10);
  if (!Number.isFinite(id) || id <= 0) return c.json({ error: '无效记录' }, 400);

  const body = await c.req.json<{ adminNotes?: string | null }>().catch(() => ({} as { adminNotes?: string | null }));
  const adminNotes = (body?.adminNotes || '').trim() || null;

  const submission = await loadSubmission(c.env, id);
  if (!submission) return c.json({ error: '记录不存在' }, 404);
  if (submission.status !== 'pending') return c.json({ error: '该投递已处理' }, 409);

  await c.env.DB.prepare(
    `UPDATE job_submissions SET status = 'rejected', admin_notes = ?, reviewed_at = datetime('now') WHERE id = ?`
  ).bind(adminNotes, id).run();

  c.executionCtx.waitUntil(
    sendSubmissionDecisionEmail(c.env, submission.contact_email, {
      id: submission.id, title: submission.title, company_name: submission.company_name,
    }, false, { adminNotes }).catch(() => null),
  );

  return c.json({ ok: true });
});

export default jobSubmissions;
