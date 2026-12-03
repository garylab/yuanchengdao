import { applyIcon, jobInteractionCounts } from './jobRow';
import { AuthUser, Job } from '../types';
import { layout } from './layout';
import { timeAgo, jobDisplayTimestamp, formatSalary, escapeHtml, rewriteUtm, breadcrumb, companyLogo, locationRequirementBadge, englishLevelBadge, jobDescriptionPreview, EAGER_LOGO_ROWS } from '../utils/helpers';
import { breadcrumbJsonLd, jobItemListJsonLd } from '../utils/jsonLd';

interface SearchTermInfo {
  id: number;
  term: string;
  term_cn: string;
  slug: string;
}

function renderJobRow(job: Job, eagerLogo = false): string {
  const salary = formatSalary(job.salary_lower, job.salary_upper, job.salary_currency, job.salary_pay_cycle);
  const posted = timeAgo(jobDisplayTimestamp(job));
  const logo = companyLogo(job.company_name, job.company_thumbnail, 'md', eagerLogo);

  const locationLabel = [job.location_name_cn, job.country_name_cn]
    .filter(Boolean)
    .filter((v, i, a) => a.indexOf(v) === i)
    .join(', ') || '远程';
  const flag = job.country_flag_emoji || '🌍';
  const locationLink = job.location_slug
    ? `<a href="/location/${escapeHtml(job.location_slug)}" class="text-xs text-surface-400 hover:text-brand-500 transition no-underline flex-shrink-0">${flag} ${escapeHtml(locationLabel)}</a>`
    : `<span class="text-xs text-surface-400 flex-shrink-0">${flag} ${escapeHtml(locationLabel)}</span>`;

  const descPreview = jobDescriptionPreview(job.description);
  // When the preview is cut short the highlights come down with the full text.
  const highlights = !descPreview.truncated && job.job_highlights ? JSON.parse(job.job_highlights) as Array<{ title: string; items: string[] }> : [];
  const applyOptions = job.apply_options ? JSON.parse(job.apply_options) as Array<{ title: string; link: string }> : [];
  const primaryApply = applyOptions[0]?.link ? rewriteUtm(applyOptions[0].link) : null;

  return `
    <div class="job-row border-b border-surface-100" data-job-id="${job.id}" data-desc-full="${descPreview.truncated ? '0' : '1'}">
      <div class="job-row-header flex items-center gap-4 px-4 py-4 cursor-pointer select-none">
        ${logo}
        <div class="flex-1 min-w-0">
          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <a href="/job/${escapeHtml(job.slug)}" class="job-title font-semibold text-surface-900 text-sm sm:text-base hover:text-brand-500 transition no-underline">${escapeHtml(job.title)}</a>
            ${job.company_slug
              ? `<a href="/company/${escapeHtml(job.company_slug)}" class="text-sm text-surface-500 hover:text-brand-500 transition no-underline flex-shrink-0">${escapeHtml(job.company_name || '')}</a>`
              : `<span class="text-sm text-surface-500 flex-shrink-0">${escapeHtml(job.company_name || '')}</span>`
            }
          </div>
          <div class="flex flex-wrap items-center gap-2 mt-1.5">
            ${locationLink}
            ${salary ? `<span class="tag-pill bg-green-50 text-green-700 text-xs">💰 ${salary}</span>` : ''}
            ${locationRequirementBadge(job.location_requirement, job.location_requirement_label)}
            ${englishLevelBadge(job.english_level_required)}
          </div>
        </div>
        <div class="flex items-center gap-3 flex-shrink-0">
          <div class="text-xs text-surface-400 hidden sm:block text-right">${posted}</div>
        </div>
      </div>

      <div class="job-expand hidden px-4 pb-4">
        <div class="sm:ml-16 border-t border-surface-100 pt-4">
          <div class="text-sm text-surface-600 leading-relaxed mb-4 whitespace-pre-line" data-job-desc>${escapeHtml(descPreview.text)}</div>
          ${jobInteractionCounts}
          <div data-job-highlights>${highlights.length > 0 ? `
            <div class="mb-4 space-y-3">
              ${highlights.map(h => `
                <div>
                  <h4 class="text-xs font-semibold text-surface-500 uppercase mb-1">${escapeHtml(h.title)}</h4>
                  <ul class="list-disc list-inside text-sm text-surface-600 space-y-0.5">
                    ${h.items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}
                  </ul>
                </div>
              `).join('')}
            </div>
          ` : ''}</div>
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-3">
              ${primaryApply ? `
                <a href="${escapeHtml(primaryApply)}" target="_blank" rel="noopener noreferrer"
                  class="apply-btn inline-flex items-center gap-1.5 bg-brand-500 text-white px-5 py-2 rounded-full text-sm font-medium hover:bg-brand-600 transition no-underline"
                  data-from="category-list" data-job="${escapeHtml(job.title)}" data-company="${escapeHtml(job.company_name || '')}">
                  ${applyIcon} 申请
                </a>
              ` : ''}
              <a href="/job/${escapeHtml(job.slug)}" class="text-sm text-brand-500 hover:text-brand-600 transition no-underline">
                详情
              </a>
            </div>
            <button class="job-collapse p-2 rounded-full hover:bg-surface-100 transition text-surface-400 hover:text-surface-600" title="收起">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"/></svg>
            </button>
          </div>
        </div>
      </div>
    </div>`;
}

export function searchTermPage(term: SearchTermInfo, jobs: Job[], page: number, hasMore: boolean, gaId?: string, siteUrl?: string, staticUrl?: string, user?: AuthUser | null): string {
  const pagination = (page > 1 || hasMore) ? `
    <div class="flex justify-center gap-2 mt-6">
      ${page > 1 ? `<a href="/category/${escapeHtml(term.slug)}?page=${page - 1}" class="px-4 py-2 rounded bg-white border border-surface-200 text-sm hover:bg-surface-50 transition no-underline text-surface-600">← 上一页</a>` : ''}
      ${hasMore ? `<a href="/category/${escapeHtml(term.slug)}?page=${page + 1}" class="px-4 py-2 rounded bg-white border border-surface-200 text-sm hover:bg-surface-50 transition no-underline text-surface-600">下一页 →</a>` : ''}
    </div>` : '';

  const crumbs = [
    { label: '首页', href: '/' },
    { label: '职位', href: '/categories' },
    { label: `远程${term.term_cn}`, href: `/category/${term.slug}` },
  ];
  const bc = breadcrumb(crumbs);

  const content = `
    ${bc}
    <div class="max-w-5xl mx-auto px-4 mt-4">
      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h1 class="text-xl sm:text-2xl font-semibold text-surface-900">远程${escapeHtml(term.term_cn)}</h1>
        <a href="/account?kind=category&term=${encodeURIComponent(term.slug)}" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-brand-200 bg-brand-50 text-brand-600 text-sm font-medium hover:bg-brand-100 transition no-underline">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"/></svg>
          订阅此职位
        </a>
      </div>
      <div class="border-t border-surface-200">
        ${jobs.length > 0
          ? jobs.map((j, i) => renderJobRow(j, i < EAGER_LOGO_ROWS)).join('')
          : `<div class="text-center py-20 text-surface-400">
              <p class="text-lg">暂无相关职位</p>
            </div>`
        }
      </div>
      ${pagination}
    </div>`;

  const pageTitle = `远程${term.term_cn} - 远程岛`;
  const pageDesc = `正在找远程${term.term_cn}的工作？每天更新远程岗位，查看职位详情并直接申请。`;

  return layout(pageTitle, content, {
    gaId,
    description: pageDesc,
    keywords: `远程${term.term_cn},${term.term},remote ${term.term},远程工作,远程岛`,
    canonical: siteUrl ? `${siteUrl}/category/${term.slug}${page > 1 ? `?page=${page}` : ''}` : undefined,
    jsonLd: [
      breadcrumbJsonLd(crumbs, siteUrl),
      jobItemListJsonLd(jobs.map((j) => j.slug), siteUrl),
    ],
    staticUrl,
    activePath: '/categories',
    user,
  });
}
