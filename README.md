# 🌏 远程OK (yuancheng.co)

Remote job board for Chinese professionals. Jobs are fetched from Google Jobs via SerpAPI, translated to Chinese using ChatGPT, and served from Cloudflare Workers + D1.

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Create the D1 database

```bash
npm run db:create
```

Copy the `database_id` from the output into `wrangler.toml`.

### 3. Run database migrations

```bash
# Local development
npm run db:migrate:local

# Production
npm run db:migrate
```

### 4. Set secrets

Create a `.dev.vars` file (see `.dev.vars.example`):

```
SERPAPI_KEY=your_key
OPENAI_API_KEY=your_key
```

For production:

```bash
wrangler secret put SERPAPI_KEY
wrangler secret put OPENAI_API_KEY
```

### 5. Run locally

```bash
npm run dev
```

### 6. Deploy

```bash
npm run deploy
```

## Architecture

- **Runtime**: Cloudflare Workers
- **Database**: Cloudflare D1 (SQLite)
- **Framework**: Hono
- **Frontend**: Tailwind CSS (CDN)
- **Job Source**: SerpAPI (Google Jobs)
- **Translation**: OpenAI GPT-4o-mini
- **Cron**: Every 6 hours, auto-fetches and translates new remote jobs

## API Endpoints

| Endpoint | Method | Description |
|---|---|---|
| `/` | GET | Homepage with job listings |
| `/job/:id` | GET | Job detail page |
| `/categories` | GET | Browse by category |
| `/about` | GET | About page |
| `/api/jobs` | GET | JSON API for jobs |
| `/api/categories` | GET | JSON API for categories |
| `/api/sync` | POST | Trigger manual job sync (requires auth) |
| `/sitemap.xml` | GET | SEO sitemap (index of 6 child sitemaps) |
| `/feed.xml` | GET | RSS 2.0 feed of the latest active jobs |
| `/jobs/chinese/feed.xml` | GET | RSS feed, Chinese-friendly jobs only |
| `/category/:slug/feed.xml` | GET | RSS feed for one job category |
| `/country/:slug/feed.xml` | GET | RSS feed for one country |
| `/og/job/:slug.png` | GET | 1200x630 social share card, rendered once and cached in R2 |

## SEO & distribution notes

- **Job lifecycle.** A posting is *active* for 30 days: inside that window it is in
  `sitemap-jobs.xml`, indexable, and its JobPosting `validThrough` is still in the
  future. Between 30 and 90 days it still resolves but is served `noindex` and
  dropped from the sitemap. After 90 days it returns 410. The three signals are
  meant to stay in step — change one and change the others.
- **`applicantLocationRequirements`** comes from `jobs.location_requirement` +
  `location_requirement_label`, mapped through `APPLICANT_AREA_BY_CN` in
  `services/locationRequirement.ts`. An unrestricted or unknown posting emits no
  property at all, which Google reads as "unspecified" — never guess a country.
- **Share cards** need `CF_ACCOUNT_ID` (var) and `CF_API_TOKEN` (secret, Browser
  Rendering permission). Without them `/og/*` redirects to the static logo, so the
  pages stay valid but the cards are plain.
- **Analytics.** Cloudflare Web Analytics is already running, injected at the
  edge by the zone's automatic setup — it reaches Workers-generated HTML fine, so
  there is deliberately no beacon in `layout()`. Adding one would count every
  view twice.
  - Do not try to confirm the beacon with a plain `curl`: injection is skipped
    for requests that look like bots, so a bare User-Agent returns HTML with no
    beacon and looks like proof it is broken. Send real browser headers
    (`Accept`, `Accept-Language`, `Sec-Fetch-*`, a full Chrome UA) to see it.
  - GA is still in `layout()` and still unreachable from mainland China, so Web
    Analytics is the only numbers the largest part of the audience shows up in.
  - Worth checking once in the dashboard: the configuration Cloudflare enables by
    default **drops EU visitors**. Given how much of this board is EMEA/EU work,
    that would quietly skew the traffic mix.

## 页面与按钮统计

管理员可以在「管理 → 访问与点击」（`/admin/interactions`）查看累计访问和按钮点击。职位统计将列表展开和打开职位详情各计一次查看。各申请入口分别统计，并在职位上显示按浏览器去重的查看人数与点击申请人数。清理浏览器数据或更换浏览器会产生新的访客标识。外部招聘网站上的投递结果由招聘方掌握。

浏览器异步提交事件。Cloudflare Durable Object 将计数暂存在自己的持久化存储中，有新数据时通过 alarm 约每五分钟批量同步到 D1 的 `interaction_stats` 表。公开数字可能晚几分钟更新。D1 仅保存累计数，查询参数、申请链接和浏览器标识不会写入统计表。

首次上线时，先向目标 D1 执行增量迁移，再部署 Worker。Wrangler 在部署时创建配置中声明的 Durable Object。

```sh
npx wrangler d1 execute yuanchengdao --remote --file=./migrations/0015_interaction_stats.sql
npm run deploy
```
