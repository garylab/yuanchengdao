import { layout } from './layout';
import { escapeHtml, breadcrumb, companyLogo } from '../utils/helpers';
import { breadcrumbJsonLd } from '../utils/jsonLd';
import { AuthUser } from '../types';

interface CompanyItem {
  id: number;
  name: string;
  slug: string;
  thumbnail: string | null;
  location_name_cn: string | null;
  country_name_cn: string | null;
  country_flag_emoji: string | null;
  job_count: number;
}

export function companiesPage(companies: CompanyItem[], page: number, hasMore: boolean, query?: string, gaId?: string, siteUrl?: string, staticUrl?: string, user?: AuthUser | null): string {
  const companyCards = companies.map(c => {
    const logo = companyLogo(c.name, c.thumbnail);
    const locationParts = [c.location_name_cn, c.country_name_cn].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
    const location = locationParts.join(', ') || '';

    return `
      <a href="/company/${escapeHtml(c.slug)}" class="flex items-center gap-3 px-2 py-4 border-b border-surface-100 hover:bg-surface-50 transition-colors no-underline group">
        ${logo}
        <div class="flex-1 min-w-0">
          <div class="font-semibold text-surface-900 text-sm group-hover:text-brand-500 transition truncate">${escapeHtml(c.name)}</div>
          <div class="flex items-center gap-3 mt-1 text-xs text-surface-400">
            ${location ? `<span>${c.country_flag_emoji || '🌍'} ${escapeHtml(location)}</span>` : ''}
            <span>${c.job_count} 个职位</span>
          </div>
        </div>
      </a>`;
  }).join('');

  const qs = (p: number) => {
    const parts: string[] = [];
    if (query) parts.push(`q=${encodeURIComponent(query)}`);
    if (p > 1) parts.push(`page=${p}`);
    return parts.length ? '?' + parts.join('&') : '';
  };

  const pagination = (page > 1 || hasMore) ? `
    <div class="flex justify-center gap-2 mt-6">
      ${page > 1 ? `<a href="/companies${qs(page - 1)}" class="px-4 py-2 rounded bg-white border border-surface-200 text-sm hover:bg-surface-50 transition no-underline text-surface-600">← 上一页</a>` : ''}
      ${hasMore ? `<a href="/companies${qs(page + 1)}" class="px-4 py-2 rounded bg-white border border-surface-200 text-sm hover:bg-surface-50 transition no-underline text-surface-600">下一页 →</a>` : ''}
    </div>` : '';

  const crumbs = [
    { label: '首页', href: '/' },
    { label: '企业', href: '/companies' },
  ];
  const bc = breadcrumb(crumbs);

  const content = `
    ${bc}
    <div class="max-w-5xl mx-auto px-4 mt-6">
      <div class="flex items-center justify-between mb-4">
        <h1 class="text-xl sm:text-2xl font-semibold text-surface-900">企业列表</h1>
        <form action="/companies" method="GET" class="relative w-40 sm:w-48">
          <input type="text" name="q" value="${query ? escapeHtml(query) : ''}" class="w-full px-3 py-1.5 pr-8 rounded-full bg-surface-50 border border-surface-200 text-sm outline-none focus:ring-1 focus:ring-brand-300 focus:border-brand-300 placeholder:text-surface-400" placeholder="搜索企业...">
          <button type="submit" class="absolute right-2 top-1/2 -translate-y-1/2 text-surface-400 hover:text-brand-500 transition">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
          </button>
        </form>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6">
        ${companyCards}
      </div>
      ${companies.length === 0 ? `<div class="text-center py-20 text-surface-400"><p class="text-lg">${query ? '没有匹配的企业' : '暂无企业'}</p></div>` : ''}
      ${pagination}
    </div>`;

  return layout('公司列表 - 远程岛', content, {
    gaId,
    description: '哪些公司提供远程工作？浏览正在招聘远程岗位的全球企业，了解各家公司在招职位数量，找到你心仪的雇主。',
    keywords: '远程工作公司,远程招聘企业,海外远程公司,远程岛',
    canonical: siteUrl ? `${siteUrl}/companies${page > 1 ? `?page=${page}` : ''}` : undefined,
    jsonLd: breadcrumbJsonLd(crumbs, siteUrl),
    staticUrl,
    activePath: '/companies',
    user,
  });
}
