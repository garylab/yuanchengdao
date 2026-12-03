import { applyIcon, homeViewCount, newJobLabel } from './jobRow';
import { AuthUser, Job } from '../types';
import { layout } from './layout';
import { timeAgo, jobDisplayTimestamp, formatSalary, escapeHtml, rewriteUtm, companyLogo, locationRequirementBadge, englishLevelBadge, scheduleTypeBadge, chineseFriendlyBadge, jobDescriptionPreview, EAGER_LOGO_ROWS } from '../utils/helpers';
import { siteJsonLd } from '../utils/jsonLd';
import { SALARY_OPTIONS } from '../constants/salary';

export type HomeJob = Pick<Job,
  'id' | 'slug' | 'title' | 'description' | 'created_at' | 'posted_at' |
  'salary_lower' | 'salary_upper' | 'salary_currency' | 'salary_pay_cycle' |
  'detected_extensions' | 'job_highlights' | 'location_requirement' |
  'location_requirement_label' | 'english_level_required' | 'chinese_friendly' |
  'company_name' | 'company_slug' | 'company_thumbnail' | 'location_name_cn' |
  'location_slug' | 'country_name_cn' | 'country_flag_emoji'
> & { primary_apply_link: string | null };

function renderJobRow(job: HomeJob, isNew: boolean = false, favorited = false, showFavorite = false, eagerLogo = false): string {
  const salary = formatSalary(job.salary_lower, job.salary_upper, job.salary_currency, job.salary_pay_cycle);
  const posted = timeAgo(jobDisplayTimestamp(job));
  const logo = companyLogo(job.company_name, job.company_thumbnail, 'md', eagerLogo);
  const scheduleBadge = scheduleTypeBadge(job.detected_extensions);

  const locationLabel = [job.location_name_cn, job.country_name_cn]
    .filter(Boolean)
    .filter((v, i, a) => a.indexOf(v) === i)
    .join(', ') || '远程';
  const flag = job.country_flag_emoji || '🌍';
  const locationLink = job.location_slug
    ? `<a href="/location/${escapeHtml(job.location_slug)}" class="text-xs text-surface-400 hover:text-brand-500 transition no-underline max-w-full break-words">${flag} ${escapeHtml(locationLabel)}</a>`
    : `<span class="text-xs text-surface-400 max-w-full break-words">${flag} ${escapeHtml(locationLabel)}</span>`;

  const descPreview = jobDescriptionPreview(job.description);
  // When the preview is cut short the highlights come down with the full text.
  const highlights = !descPreview.truncated && job.job_highlights ? JSON.parse(job.job_highlights) as Array<{ title: string; items: string[] }> : [];
  const primaryApply = typeof job.primary_apply_link === 'string' && job.primary_apply_link
    ? rewriteUtm(job.primary_apply_link) : null;
  const favoriteButton = showFavorite
    ? `<button type="button" class="favorite-btn inline-flex items-center gap-1 text-sm ${favorited ? 'text-brand-500' : 'text-surface-500 hover:text-brand-500'} transition" data-job-id="${job.id}" data-favorited="${favorited ? '1' : '0'}" aria-label="收藏">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="${favorited ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 17.3l-6.18 3.25 1.18-6.88L2 8.97l6.91-1L12 1.5l3.09 6.47 6.91 1-5 4.7 1.18 6.88z"/></svg>
        <span>${favorited ? '已收藏' : '收藏'}</span>
      </button>`
    : '';

  return `
    <div class="job-row border-b border-surface-100" data-job-id="${job.id}" data-desc-full="${descPreview.truncated ? '0' : '1'}">
      <div class="job-row-header flex items-center gap-3 sm:gap-4 px-1.5 sm:px-3 py-4 cursor-pointer select-none">
        ${logo}

        <div class="flex-1 min-w-0">
          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <a href="/job/${escapeHtml(job.slug)}" class="job-title min-w-0 break-words font-semibold text-surface-900 text-sm sm:text-base hover:text-brand-500 transition no-underline">${escapeHtml(job.title)}</a>
            ${job.company_slug
              ? `<a href="/company/${escapeHtml(job.company_slug)}" class="text-sm text-surface-500 hover:text-brand-500 transition no-underline min-w-0 max-w-full break-words">${escapeHtml(job.company_name || '')}</a>`
              : `<span class="text-sm text-surface-500 min-w-0 max-w-full break-words">${escapeHtml(job.company_name || '')}</span>`
            }
            ${isNew ? newJobLabel : ''}
          </div>
          <div class="flex flex-wrap items-center gap-2 mt-1.5">
            ${locationLink}
            ${scheduleBadge}
            ${salary ? `<span class="tag-pill bg-green-50 text-green-700 text-xs">💰 ${salary}</span>` : ''}
            ${locationRequirementBadge(job.location_requirement, job.location_requirement_label)}
            ${englishLevelBadge(job.english_level_required)}
            ${chineseFriendlyBadge(job.chinese_friendly)}
            ${homeViewCount}
            <span class="text-xs text-surface-400 flex-shrink-0 sm:hidden">${posted}</span>
          </div>
        </div>

        <div class="hidden sm:flex items-center gap-3 flex-shrink-0">
          <div class="text-xs text-surface-400 text-right">
            ${posted}
          </div>
        </div>
      </div>

      <div class="job-expand hidden px-1.5 sm:px-3 pb-4">
        <div class="sm:ml-16 border-t border-surface-100 pt-4">
          <div class="text-sm text-surface-600 leading-relaxed mb-4 whitespace-pre-line break-words" data-job-desc>${escapeHtml(descPreview.text)}</div>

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
                  class="apply-btn inline-flex items-center gap-1.5 bg-brand-500 text-white px-6 py-2 rounded text-sm font-medium hover:bg-brand-600 transition no-underline"
                  data-from="home-list" data-job="${escapeHtml(job.title)}" data-company="${escapeHtml(job.company_name || '')}">
                  ${applyIcon} 申请
                </a>
              ` : ''}
              ${favoriteButton}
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

interface LocationFilter {
  name_cn: string;
  slug: string;
}

interface SearchTermPill {
  term_cn: string;
  slug: string;
}

interface LocationPill extends LocationFilter {
  country_flag_emoji?: string | null;
}

interface HomePageOptions {
  query?: string;
  countrySlug?: string;
  locationSlug?: string;
  salaryRange?: string;
  gaId?: string;
  siteUrl?: string;
  staticUrl?: string;
  topSearchTerms?: SearchTermPill[];
  topLocations?: LocationPill[];
  feishuGroupLink?: string;
  telegramChannelUrl?: string;
  user?: AuthUser | null;
  favoritedJobIds?: Set<number>;
  newCompanies?: Array<{ name: string; slug: string; job_count: number; thumbnail?: string }>;
  topSalaryJobs?: Array<{ slug: string; title: string; company_name: string | null; salary_label: string }>;
  recommended?: Array<{ slug: string; title: string; company_name: string | null; location_label: string }>;
  chineseFriendlyCount?: number;
  noEnglishCount?: number;
}

export function homePage(jobs: HomeJob[], locations: LocationFilter[], page: number, hasMore: boolean, opts: HomePageOptions = {}): string {
  const { query, countrySlug, locationSlug, salaryRange = '', gaId, siteUrl, staticUrl, topSearchTerms = [], topLocations = [], feishuGroupLink, telegramChannelUrl, user, favoritedJobIds, newCompanies = [], topSalaryJobs = [], recommended = [], chineseFriendlyCount = 0, noEnglishCount = 0 } = opts;
  const activeLocation = locationSlug ? locations.find(l => l.slug === locationSlug) : null;

  // ~320 locations as markup was the single largest block on the page. Ship the
  // raw pairs instead and let the client build the <li>s the first time the
  // dropdown is opened — same search behaviour, a fraction of the bytes and no
  // DOM nodes until someone actually opens it.
  const locationOptionData = escapeHtml(JSON.stringify(locations.map(l => [l.slug, l.name_cn])));

  const activeSalary = SALARY_OPTIONS.find(s => s.value === salaryRange);

  const salaryOptions = SALARY_OPTIONS.map(s =>
    `<li data-value="${s.value}" data-label="${s.label}" class="filter-option px-3 py-2 cursor-pointer hover:bg-brand-50 text-sm ${salaryRange === s.value ? 'bg-brand-50 text-brand-600 font-medium' : 'text-surface-700'}">${s.label}</li>`
  ).join('');

  const hasFilters = !!(locationSlug || salaryRange);
  const hasShortcuts = topLocations.length > 0 || topSearchTerms.length > 0;
  const filterBar = `
    <div class="flex flex-wrap items-center gap-2">
      <form action="/" method="GET" class="relative w-full min-w-0 sm:w-auto sm:min-w-[12rem] sm:flex-1 sm:max-w-md">
        <input type="text" name="q" value="${query ? escapeHtml(query) : ''}"
          placeholder="搜索职位" aria-label="搜索职位"
          class="w-full px-3 pr-10 h-10 rounded-xl border border-surface-200 bg-surface-50 text-sm outline-none focus:ring-1 focus:ring-brand-300 focus:border-brand-300 placeholder:text-surface-400">
        <button type="submit" aria-label="搜索" class="absolute right-1 top-1/2 p-2 -translate-y-1/2 text-surface-400 hover:text-brand-500 transition">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
        </button>
      </form>

      <div class="filter-dropdown relative" data-param="location">
        <button type="button" class="filter-btn flex items-center justify-between gap-2 w-24 sm:w-28 px-3 h-10 rounded-full border text-sm transition ${locationSlug ? 'border-brand-300 bg-brand-50 text-brand-600' : 'border-surface-200 bg-white text-surface-600 hover:border-surface-300'}">
          <span class="filter-label truncate">${activeLocation ? escapeHtml(activeLocation.name_cn) : '位置'}</span>
          <svg class="w-3.5 h-3.5 shrink-0 opacity-50" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
        </button>
        <div class="filter-panel hidden absolute top-full left-0 mt-1 bg-white border border-surface-200 rounded-xl shadow-md z-50 w-72 max-w-[calc(100vw-2rem)] max-h-72 overflow-hidden">
          <div class="p-2 border-b border-surface-100">
            <input type="text" class="filter-search w-full px-2 py-1.5 text-sm border border-surface-200 rounded outline-none focus:ring-1 focus:ring-brand-300" placeholder="搜索位置...">
          </div>
          <ul class="filter-options overflow-y-auto max-h-52" data-options="${locationOptionData}" data-selected="${locationSlug ? escapeHtml(locationSlug) : ''}">
            <li data-value="" data-label="位置" class="filter-option px-3 py-2 cursor-pointer hover:bg-brand-50 text-sm ${!locationSlug ? 'bg-brand-50 text-brand-600 font-medium' : 'text-surface-700'}">全部</li>
          </ul>
        </div>
      </div>

      <div class="filter-dropdown relative" data-param="salary">
        <button type="button" class="filter-btn flex items-center justify-between gap-2 w-24 sm:w-28 px-3 h-10 rounded-full border text-sm transition ${salaryRange ? 'border-brand-300 bg-brand-50 text-brand-600' : 'border-surface-200 bg-white text-surface-600 hover:border-surface-300'}">
          <span class="filter-label truncate">${activeSalary && salaryRange ? activeSalary.label : '薪资'}</span>
          <svg class="w-3.5 h-3.5 shrink-0 opacity-50" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
        </button>
        <div class="filter-panel hidden absolute top-full right-0 mt-1 bg-white border border-surface-200 rounded-xl shadow-md z-50 w-44 sm:w-56 max-h-72 overflow-hidden">
          <ul class="overflow-y-auto max-h-60">
            ${salaryOptions}
          </ul>
        </div>
      </div>

      ${hasFilters || query ? `<a href="/" data-stats-action="filter_clear" class="text-xs text-surface-400 hover:text-brand-500 transition">清除</a>` : ''}
      ${(() => {
        const params = new URLSearchParams();
        if (query) { params.set('kind', 'keyword'); params.set('q', query); }
        if (locationSlug) params.set('location', locationSlug);
        if (salaryRange) params.set('salary', salaryRange);
        const href = `/account${params.toString() ? `?${params.toString()}` : ''}`;
        const label = query ? '订阅此搜索' : (hasFilters ? '订阅此筛选' : '订阅新职位');
        return `<a href="${href}" data-stats-action="${query ? 'subscribe_search' : hasFilters ? 'subscribe_filter' : 'subscribe_jobs'}" class="inline-flex items-center gap-1 py-2 text-brand-700 text-xs font-medium hover:underline transition no-underline whitespace-nowrap" title="${user ? '把当前条件保存为订阅' : '登录后可订阅新职位提醒'}">
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"/></svg>${label}
        </a>`;
      })()}

      <div class="flex items-center gap-4 ml-auto text-xs">
        ${feishuGroupLink ? `
        <div class="qr-hover-wrap relative inline-flex">
          <a data-stats-action="feishu_group" href="${escapeHtml(feishuGroupLink)}" target="_blank" class="inline-flex items-center gap-1 no-underline text-surface-500 hover:text-brand-700 transition"><img src="/feishu.svg" alt="" width="14" height="14" decoding="async" class="w-3.5 h-3.5">飞书群</a>
          <div class="qr-hover-popover hidden absolute right-0 top-full mt-2 bg-white border border-surface-200 rounded-lg shadow-xl z-50 p-3" style="width:200px;height:228px" data-qr-src="/qr-code-feishu-yuanchengdao.png">
            <p class="text-xs text-surface-400 text-center mt-1">扫码加入飞书群</p>
          </div>
        </div>
        ` : ''}
        ${telegramChannelUrl ? `
        <div class="qr-hover-wrap relative inline-flex">
          <a data-stats-action="telegram_channel" href="${escapeHtml(telegramChannelUrl)}" target="_blank" class="inline-flex items-center gap-1 no-underline text-surface-400 hover:text-brand-500 transition"><svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="#26A5E4"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.12.12 0 00-.07-.2c-.08-.06-.2-.04-.28-.02-.12.03-2.07 1.32-5.84 3.87-.55.38-1.05.56-1.5.55-.49-.01-1.44-.28-2.15-.51-.87-.28-1.56-.43-1.5-.92.03-.25.38-.51 1.05-.78 4.12-1.79 6.87-2.97 8.26-3.54 3.93-1.64 4.75-1.92 5.28-1.93.12 0 .37.03.54.18.14.12.18.28.2.46 0 .06.01.24 0 .37z"/></svg>TG频道</a>
          <div class="qr-hover-popover hidden absolute right-0 top-full mt-2 bg-white border border-surface-200 rounded-lg shadow-xl z-50 p-3" style="width:200px;height:228px" data-qr-src="/qr-code-telegram-yuanchengdao.png">
            <p class="text-xs text-surface-400 text-center mt-1">扫码加入TG频道</p>
          </div>
        </div>
        ` : ''}
      </div>
    </div>
    ${hasShortcuts ? `
    <div class="mt-3 space-y-1.5 text-xs text-surface-500">
      ${topLocations.length > 0 ? `
        <div class="flex items-baseline gap-3">
          <span class="shrink-0 font-medium">热门位置</span>
          <div class="min-w-0 flex gap-x-3 gap-y-1 overflow-x-auto sm:flex-wrap">${topLocations.map(l =>
            `<a href="/location/${escapeHtml(l.slug)}" class="py-0.5 whitespace-nowrap text-surface-600 hover:text-brand-700">${l.country_flag_emoji || '🌍'} ${escapeHtml(l.name_cn)}</a>`
          ).join('')}</div>
        </div>` : ''}
      ${topSearchTerms.length > 0 ? `
        <div class="flex items-baseline gap-3">
          <span class="shrink-0 font-medium">热门岗位</span>
          <div class="min-w-0 flex gap-x-3 gap-y-1 overflow-x-auto sm:flex-wrap">${topSearchTerms.map(t =>
            `<a href="/category/${escapeHtml(t.slug)}" class="py-0.5 whitespace-nowrap text-surface-600 hover:text-brand-700">${escapeHtml(t.term_cn)}</a>`
          ).join('')}</div>
        </div>` : ''}
    </div>
    ` : ''}`;

  const showDiscovery = page === 1 && !query && !hasFilters;
  const entryClass = 'inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-surface-50 rounded-full text-surface-700 hover:text-brand-700 hover:bg-surface-100 transition';
  const quickEntries = showDiscovery ? `
    <nav aria-label="快捷入口" class="mt-4 flex flex-wrap gap-1.5 text-xs">
      <a href="/jobs/english-none" class="${entryClass}">未标明英语要求 <span class="text-surface-500">${noEnglishCount}</span></a>
      <a href="/jobs/chinese" class="${entryClass}">中文岗位 <span class="text-surface-500">${chineseFriendlyCount}</span></a>
      <a href="/salary-report" class="${entryClass}">薪资报告</a>
      <a href="/weekly-reports" class="${entryClass}">本周周报</a>
    </nav>` : '';
  const discoveryCols: string[] = [];
  if (showDiscovery && recommended.length > 0) {
    discoveryCols.push(`
      <section class="py-4 first:pt-0">
        <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold text-surface-900">为你推荐</h3><a href="/favorites" class="text-xs text-surface-400 hover:text-brand-500 no-underline">基于收藏</a></div>
        <ul class="space-y-3">${recommended.slice(0, 5).map((j) => `<li class="min-w-0"><a data-stats-action="recommended_job" href="/job/${escapeHtml(j.slug)}" class="text-sm text-surface-800 hover:text-brand-600 no-underline line-clamp-2">${escapeHtml(j.title)}</a><div class="mt-0.5 text-xs text-surface-500 break-words">${escapeHtml(j.company_name || '')} · ${escapeHtml(j.location_label)}</div></li>`).join('')}</ul>
      </section>`);
  }
  if (showDiscovery && topSalaryJobs.length > 0) {
    discoveryCols.push(`
      <section class="py-4 first:pt-0">
        <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold text-surface-900">本周高薪</h3><a href="/salary-report" class="text-xs text-surface-400 hover:text-brand-500 no-underline">薪资报告 →</a></div>
        <ul class="space-y-3">${topSalaryJobs.slice(0, 5).map((j) => `<li class="min-w-0"><a data-stats-action="salary_job" href="/job/${escapeHtml(j.slug)}" class="text-sm text-surface-800 hover:text-brand-600 no-underline line-clamp-2">${escapeHtml(j.title)}</a><div class="mt-0.5 text-xs text-surface-500 break-words">${escapeHtml(j.company_name || '')} · <span class="text-green-700">${escapeHtml(j.salary_label)}</span></div></li>`).join('')}</ul>
      </section>`);
  }
  if (showDiscovery && newCompanies.length > 0) {
    discoveryCols.push(`
      <section class="py-4 first:pt-0">
        <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold text-surface-900">本周新雇主</h3><a href="/companies" class="text-xs text-surface-400 hover:text-brand-500 no-underline">全部企业 →</a></div>
        <ul class="space-y-2.5">${newCompanies.slice(0, 6).map((c) => `<li><a href="/company/${escapeHtml(c.slug)}" class="flex items-center gap-2 no-underline group">${companyLogo(c.name, c.thumbnail, 'sm')}<span class="text-sm text-surface-800 group-hover:text-brand-600 truncate">${escapeHtml(c.name)}</span><span class="text-xs text-surface-400 flex-shrink-0">${c.job_count} 个职位</span></a></li>`).join('')}</ul>
      </section>`);
  }
  const sidebar = discoveryCols.length > 0
    ? `<aside class="min-w-0 divide-y divide-surface-200 border-t border-surface-200 pt-5 lg:border-t-0 lg:pt-0 lg:pl-6">${discoveryCols.join('')}</aside>`
    : '';
  const jobStats = query ? `<p class="py-3 text-sm text-surface-600 break-words">搜索 "${escapeHtml(query)}" 的结果</p>` : '';
  const jobList = jobs.length > 0
    ? jobs.map((job, i) => renderJobRow(job, page === 1 && i < 3, favoritedJobIds?.has(job.id) ?? false, !!user, i < EAGER_LOGO_ROWS)).join('')
    : `<div class="py-16 text-center">
         <p class="text-base font-medium text-surface-800">暂无匹配的职位</p>
         <p class="text-sm text-surface-500 mt-2">试试其他关键词或筛选条件</p>
       </div>`;

  const filterParts = [
    query ? `q=${encodeURIComponent(query)}` : '',
    countrySlug ? `country=${countrySlug}` : '',
    locationSlug ? `location=${locationSlug}` : '',
    salaryRange ? `salary=${encodeURIComponent(salaryRange)}` : '',
  ].filter(Boolean);
  const filterSuffix = filterParts.join('&');
  const paginationSuffix = filterSuffix ? '&' + filterSuffix : '';

  const pagination = (page > 1 || hasMore) ? `
    <div class="py-6 flex justify-center gap-2">
      ${page > 1 ? `<a href="/?page=${page - 1}${paginationSuffix}" class="px-4 py-2 rounded bg-white border border-surface-200 text-sm hover:bg-surface-50 transition">← 上一页</a>` : ''}
      ${hasMore ? `<a href="/?page=${page + 1}${paginationSuffix}" class="px-4 py-2 rounded bg-white border border-surface-200 text-sm hover:bg-surface-50 transition">下一页 →</a>` : ''}
    </div>` : '';

  const subParts: string[] = [];
  if (query) subParts.push(`${query} 相关远程工作`);
  if (activeLocation) subParts.push(`${activeLocation.name_cn}远程岗位`);
  if (activeSalary && salaryRange) subParts.push(`薪资${activeSalary.label}`);
  if (page > 1) subParts.push(`第${page}页`);
  const pageTitle = subParts.length > 0
    ? `${subParts.join(' - ')} - 远程岛`
    : '远程岛 - 海外远程工作机会招聘平台';

  const pageDesc = query
    ? `"${query}"相关的远程工作机会。在远程岛轻松发现适合你的全球远程岗位。`
    : activeLocation
      ? `${activeLocation.name_cn}地区的远程工作机会，每天更新，在远程岛找到不限地点的理想工作。`
      : `每天更新的全球远程工作机会。远程岛帮你找到不限地点、自由办公的理想工作。`;

  const canonicalParams: string[] = [];
  if (countrySlug) canonicalParams.push(`country=${countrySlug}`);
  if (locationSlug) canonicalParams.push(`location=${locationSlug}`);
  if (salaryRange) canonicalParams.push(`salary=${encodeURIComponent(salaryRange)}`);
  if (query) canonicalParams.push(`q=${encodeURIComponent(query)}`);
  if (page > 1) canonicalParams.push(`page=${page}`);
  const canonicalPath = canonicalParams.length > 0 ? `/?${canonicalParams.join('&')}` : '/';
  const canonical = siteUrl ? `${siteUrl}${canonicalPath}` : undefined;

  const keywords = [
    '远程工作', '远程岗位', 'remote jobs',
    activeLocation?.name_cn,
    query,
  ].filter(Boolean).join(',');

  // The sitelinks search box and publisher entity belong on the canonical
  // homepage only — every filtered or paginated view canonicalises elsewhere.
  const jsonLd = canonicalParams.length === 0 ? siteJsonLd(siteUrl) : '';

  const content = `
    <main class="max-w-5xl mx-auto px-4 pt-5 sm:pt-7 pb-6">
      ${filterBar}
      ${quickEntries}
      <div class="mt-5 pt-2 sm:pt-4 ${sidebar ? 'grid gap-6 lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-8' : ''}">
        <div class="min-w-0">${jobStats}${jobList}${pagination}</div>
        ${sidebar}
      </div>
    </main>`;
  return layout(pageTitle, content, { gaId, description: pageDesc, canonical, keywords, jsonLd, staticUrl, activePath: '/', user });
}
