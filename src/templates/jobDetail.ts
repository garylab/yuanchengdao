import { applyChannelAction } from '../constants/interactionActions';
import { applyIcon, inlineJobCounts } from './jobRow';
import { AuthUser, Job } from '../types';
import { layout } from './layout';
import { timeAgo, jobDisplayTimestamp, formatSalary, escapeHtml, rewriteUtm, breadcrumb, companyLogo, locationRequirementBadge, englishLevelBadge, scheduleTypeBadge, chineseFriendlyBadge, employmentTypes, toIsoDateTime } from '../utils/helpers';
import { applicantLocationRequirement } from '../services/locationRequirement';
import { breadcrumbJsonLd, serializeJsonLd } from '../utils/jsonLd';

function payCycleToUnitText(cycle: string): string {
  switch (cycle) {
    case 'hour': return 'HOUR';
    case 'day': return 'DAY';
    case 'week': return 'WEEK';
    case 'month': return 'MONTH';
    default: return 'YEAR';
  }
}

/**
 * Google stops showing a posting once validThrough has passed. Tie it to this
 * site's own definition of "active" so a job leaves Google for Jobs on the same
 * day the page starts showing "此职位已过期" — the previous fixed 60-day window
 * kept advertising postings this site had already written off at 30 days.
 */
const ACTIVE_DAYS = 30;

function buildJobJsonLd(job: Job, descriptionHtml: string, siteUrl?: string): string {
  const datePosted = toIsoDateTime(jobDisplayTimestamp(job));

  const ld: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    // Google wants the description as HTML and expects it to match what the page
    // renders, so this is the same markup the body shows.
    description: descriptionHtml,
    jobLocationType: 'TELECOMMUTE',
    identifier: {
      '@type': 'PropertyValue',
      name: '远程岛',
      value: String(job.id),
    },
    // Applying always leaves for the employer's own form, so the posting URL is
    // not directly applicable. This used to be set to true whenever any apply
    // link existed, which is the opposite of what the property means.
    directApply: false,
  };

  if (datePosted) {
    ld.datePosted = datePosted;
    ld.validThrough = new Date(new Date(datePosted).getTime() + ACTIVE_DAYS * 86400000).toISOString();
  }

  // Only what the feed actually told us. The old markup hardcoded FULL_TIME on
  // every posting, including the contract and internship ones.
  const employment = employmentTypes(job.detected_extensions);
  if (employment.length > 0) ld.employmentType = employment;

  // Who may apply — the whole point of the field, and what Google matches a
  // searcher's location against. It used to be filled from country_code (where
  // the listing was crawled, not who can take it) and fell back to "CN", which
  // told Google every job on the site was mainland-China-only.
  //
  // Absent means "unspecified", which is the honest reading of both an
  // unrestricted posting and one that never stated a restriction, so neither
  // emits the property.
  const applicantArea = applicantLocationRequirement(job.location_requirement, job.location_requirement_label);
  if (applicantArea) ld.applicantLocationRequirements = applicantArea;

  if (siteUrl && job.slug) {
    ld.url = `${siteUrl}/job/${job.slug}`;
  }

  if (job.company_name) {
    const org: Record<string, unknown> = {
      '@type': 'Organization',
      name: job.company_name,
    };
    if (job.company_thumbnail) org.logo = job.company_thumbnail;
    if (job.company_website) org.sameAs = job.company_website;
    ld.hiringOrganization = org;
  }

  if (job.salary_lower || job.salary_upper) {
    ld.baseSalary = {
      '@type': 'MonetaryAmount',
      currency: job.salary_currency || 'USD',
      value: {
        '@type': 'QuantitativeValue',
        ...(job.salary_lower ? { minValue: job.salary_lower } : {}),
        ...(job.salary_upper ? { maxValue: job.salary_upper } : {}),
        unitText: payCycleToUnitText(job.salary_pay_cycle),
      },
    };
  }

  return serializeJsonLd(ld);
}

export function jobDetailPage(
  job: Job,
  similarJobs: Job[] = [],
  gaId?: string,
  siteUrl?: string,
  staticUrl?: string,
  isExpired = false,
  user?: AuthUser | null,
  isFavorited = false,
): string {
  const salary = formatSalary(job.salary_lower, job.salary_upper, job.salary_currency, job.salary_pay_cycle);
  const posted = timeAgo(jobDisplayTimestamp(job));
  const scheduleBadge = scheduleTypeBadge(job.detected_extensions);

  const highlights = job.job_highlights ? JSON.parse(job.job_highlights) as Array<{ title: string; items: string[] }> : [];
  const applyOptions = job.apply_options ? JSON.parse(job.apply_options) as Array<{ title: string; link: string }> : [];
  const primaryApply = applyOptions[0]?.link ? rewriteUtm(applyOptions[0].link) : null;
  const applyButtonClass = 'apply-btn inline-flex gap-1.5 min-h-11 items-center justify-center rounded-md bg-brand-600 px-5 py-2 text-sm font-semibold text-white no-underline hover:bg-brand-700 transition';

  const descriptionHtml = escapeHtml(job.description)
    .replace(/\n\n/g, '</p><p>')
    .replace(/\n/g, '<br>');

  // Same content as the body, as plain semantic HTML: Google reads the
  // JobPosting description as HTML and requires it to match what the visitor
  // sees, which includes the highlights the page renders above it.
  const descriptionLd = [
    ...highlights.map((h) =>
      `<h3>${escapeHtml(h.title)}</h3><ul>${h.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
    ),
    `<p>${escapeHtml(job.description).replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>')}</p>`,
  ].join('');

  const crumbs = [
    { label: '首页', href: '/' },
    { label: job.company_name || '', href: job.company_slug ? `/company/${job.company_slug}` : undefined },
    { label: job.title, href: `/job/${job.slug}` },
  ];
  const bc = breadcrumb(crumbs);

  const similarSection = similarJobs.length > 0 ? `
    <aside class="w-full lg:w-64 flex-shrink-0 border-t border-surface-200 pt-6 lg:border-t-0 lg:pt-0">
      <h2 class="mb-2 text-base font-semibold text-surface-900">相似职位</h2>
      <div>
        ${similarJobs.map(sj => {
          const sjLocation = [sj.location_name_cn, sj.country_name_cn].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ') || '远程';
          const sjPosted = timeAgo(jobDisplayTimestamp(sj));
          return `
            <a data-stats-action="similar_job" data-job-id="${sj.id}" href="/job/${escapeHtml(sj.slug)}" class="group flex items-start gap-3 py-3 no-underline text-inherit">
              ${companyLogo(sj.company_name, sj.company_thumbnail, 'sm')}
              <div class="flex-1 min-w-0">
                <div class="text-sm font-medium text-surface-800 line-clamp-2 leading-snug group-hover:text-brand-600">${escapeHtml(sj.title)}</div>
                <div class="text-xs text-surface-500 mt-1 break-words">${escapeHtml(sj.company_name || '')} · ${escapeHtml(sjLocation)} · ${sjPosted}</div>
              </div>
            </a>`;
        }).join('')}
      </div>
    </aside>` : '';

  const expiredBanner = isExpired ? `
    <div class="max-w-5xl mx-auto px-4 mt-4">
      <div class="bg-amber-50 text-amber-800 rounded px-4 py-3 text-sm">
        ⚠️ 此职位已过期，信息仅供参考。
      </div>
    </div>` : '';

  const content = `
    <div class="[&_a:last-child]:truncate">${bc}</div>
    ${expiredBanner}
    <div class="max-w-5xl mx-auto px-4 py-6 sm:py-8 flex flex-col lg:flex-row gap-10 lg:gap-12">
      <article class="flex-1 min-w-0 max-w-3xl" data-job-detail data-job-id="${job.id}">
        <div class="pb-5 border-b border-surface-200">
          <div class="flex items-center gap-3 text-sm">
            ${companyLogo(job.company_name, job.company_thumbnail, 'md', true)}
            <div class="min-w-0">
              ${job.company_slug
                ? `<a href="/company/${escapeHtml(job.company_slug)}" class="font-medium text-surface-800 hover:text-brand-600 transition no-underline break-words">${escapeHtml(job.company_name || '')}</a>`
                : `<span class="font-medium text-surface-800 break-words">${escapeHtml(job.company_name || '')}</span>`
              }
              <div class="text-xs text-surface-500 mt-0.5">${posted}</div>
            </div>
          </div>
          <h1 class="mt-4 text-2xl sm:text-3xl leading-snug font-semibold text-surface-900 break-words">${escapeHtml(job.title)}</h1>
          <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-surface-600">
            ${(() => {
              const f = job.country_flag_emoji || '🌍';
              const loc = escapeHtml([job.location_name_cn, job.country_name_cn].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ') || '远程');
              return job.location_slug
                ? `<a href="/location/${escapeHtml(job.location_slug)}" class="hover:text-brand-500 transition no-underline">${f} ${loc}</a>`
                : `<span>${f} ${loc}</span>`;
            })()}
            ${scheduleBadge}
            ${salary ? `<span class="text-green-600 font-medium">💰 ${salary}</span>` : ''}
            ${locationRequirementBadge(job.location_requirement, job.location_requirement_label)}
            ${englishLevelBadge(job.english_level_required)}
            ${chineseFriendlyBadge(job.chinese_friendly)}
            ${inlineJobCounts}
          </div>

          <div class="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1">
            ${primaryApply ? `
              <a href="${escapeHtml(primaryApply)}" target="_blank" rel="noopener noreferrer"
                class="${applyButtonClass}"
                data-stats-action="apply_detail_top" data-from="detail-top" data-job="${escapeHtml(job.title)}" data-company="${escapeHtml(job.company_name || '')}">
                ${applyIcon} 立即申请
              </a>
            ` : ''}
            <button type="button"
              class="favorite-btn inline-flex min-h-11 items-center gap-1.5 px-2.5 py-2 rounded-md text-sm ${isFavorited ? 'text-brand-500 bg-brand-50' : 'text-surface-600'} hover:bg-surface-50 transition"
              data-job-id="${job.id}" data-favorited="${isFavorited ? '1' : '0'}" data-login-required="${user ? '0' : '1'}">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="${isFavorited ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 17.3l-6.18 3.25 1.18-6.88L2 8.97l6.91-1L12 1.5l3.09 6.47 6.91 1-5 4.7 1.18 6.88z"/></svg>
              <span>${isFavorited ? '已收藏' : '收藏'}</span>
            </button>
            <button id="share-btn" type="button"
              class="inline-flex min-h-11 items-center gap-1.5 px-2.5 py-2 rounded-md text-sm text-surface-600 hover:bg-surface-50 transition">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
              分享
            </button>
          </div>
        </div>

        <!-- Highlights -->
        ${highlights.length > 0 ? `
          <div class="mt-7 space-y-7">
            ${highlights.map(h => `
              <section>
                <h2 class="text-lg font-semibold text-surface-900 mb-2">${escapeHtml(h.title)}</h2>
                <ul class="list-disc pl-5 space-y-1.5 text-[15px] leading-7 text-surface-700 break-words marker:text-surface-400">
                  ${h.items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}
                </ul>
              </section>
            `).join('')}
          </div>
        ` : ''}

        <!-- Description -->
        <section class="mt-8">
          <h2 class="text-lg font-semibold mb-3">职位描述</h2>
          <div class="text-surface-700 leading-7 text-[15px] space-y-3 break-words">
            <p>${descriptionHtml}</p>
          </div>
        </section>

        <!-- Apply options -->
        ${applyOptions.length > 0 ? `
          <section class="mt-8 pt-6 border-t border-surface-200">
            <h2 class="text-lg font-semibold mb-2">申请渠道</h2>
            <div>
              ${applyOptions.map((opt, i) => `
                <a href="${escapeHtml(rewriteUtm(opt.link))}" target="_blank" rel="noopener noreferrer"
                  class="apply-btn group flex min-h-11 items-center justify-between gap-4 py-2 no-underline text-inherit"
                  data-stats-action="${applyChannelAction(i)}" data-from="detail-${escapeHtml(opt.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))}-link" data-job="${escapeHtml(job.title)}" data-company="${escapeHtml(job.company_name || '')}">
                  <span class="text-sm font-medium break-words min-w-0 group-hover:text-brand-600">${escapeHtml(opt.title)}</span>
                  <span class="inline-flex items-center gap-1.5 text-sm text-brand-600 flex-shrink-0 group-hover:underline">${applyIcon} 前往申请</span>
                </a>
              `).join('')}
            </div>
          </section>
        ` : ''}

        ${primaryApply ? `
          <div class="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2">
            <a href="${escapeHtml(primaryApply)}" target="_blank" rel="noopener noreferrer"
              class="${applyButtonClass}"
              data-stats-action="apply_detail_bottom" data-from="detail-bottom" data-job="${escapeHtml(job.title)}" data-company="${escapeHtml(job.company_name || '')}">
              ${applyIcon} 立即申请
            </a>
            <p class="text-xs text-surface-500">将跳转至招聘方页面</p>
          </div>
        ` : ''}
      </article>

      ${similarSection}
    </div>`;

  const locationLabel = [job.location_name_cn, job.country_name_cn].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ') || '远程';
  const salarySnippet = salary ? `，薪资 ${salary}` : '';
  const pageDesc = `${job.company_name || ''} 招聘 ${job.title}（远程）${locationLabel !== '远程' ? `，地点 ${locationLabel}` : ''}${salarySnippet}。查看完整职位描述、福利待遇，直接申请。`;
  const canonical = siteUrl ? `${siteUrl}/job/${job.slug}` : undefined;
  const jsonLd = [buildJobJsonLd(job, descriptionLd, siteUrl), breadcrumbJsonLd(crumbs, siteUrl)];

  const pageTitle = [job.title, job.company_name ? `${job.company_name} 远程工作` : '远程工作', '远程岛'].filter(Boolean).join(' - ');

  return layout(pageTitle, content, {
    description: pageDesc,
    gaId,
    canonical,
    jsonLd,
    // A posting past its active window still resolves (people have it bookmarked
    // and it stays linked from Telegram), but it should stop competing in search
    // for a vacancy that is almost certainly filled.
    noindex: isExpired,
    ogImage: siteUrl ? `${siteUrl}/og/job/${encodeURIComponent(job.slug)}.png` : undefined,
    ogImageLarge: true,
    ogType: 'article',
    keywords: [job.title, job.company_name, locationLabel, '远程工作', 'remote job'].filter(Boolean).join(','),
    staticUrl,
    activePath: '/',
    user,
  });
}
