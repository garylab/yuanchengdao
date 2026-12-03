import type { EnglishLevel } from './constants/englishLevel';

export interface Env {
  CF_VERSION_METADATA?: WorkerVersionMetadata;
  DB: D1Database;
  INTERACTION_BUFFER: DurableObjectNamespace;
  R2: R2Bucket;
  AI: Ai;
  VECTORIZE: VectorizeIndex;
  SERPAPI_KEY: string;
  OPENAI_API_KEY: string;
  OPENAI_API_BASE?: string;
  OPENAI_MODEL?: string;
  CF_AIG_TOKEN?: string;
  SITE_URL: string;
  STATIC_URL: string;
  GA_ID?: string;
  /** Scoped API token with the Browser Rendering permission, used to render the
   *  social share cards. Without it /og/* falls back to the static logo. */
  CF_API_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHANNEL_CHAT_ID?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  FEISHU_BOT_WEBHOOK_URL?: string;
  FEISHU_GROUP_LINK?: string;
  MAX_LIST_PAGE?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  SESSION_SECRET?: string;
}

export type UserRole = 'admin' | 'user';

export interface AuthUser {
  id: number;
  email: string;
  name: string | null;
  avatar_url: string | null;
  telegram_chat_id: string | null;
  role: UserRole;
  weekly_digest: boolean;
}

export type AppVariables = {
  user: AuthUser | null;
};

// Raw SerpAPI response shape for a single job
export interface SerpApiJob {
  title: string;
  company_name: string;
  location: string;
  via: string;
  description: string;
  job_id: string;
  share_link?: string;
  thumbnail?: string;
  extensions?: string[];
  detected_extensions?: {
    posted_at?: string;
    schedule_type?: string;
    salary?: string;
    work_from_home?: boolean;
    health_insurance?: boolean;
    dental_coverage?: boolean;
    paid_time_off?: boolean;
    [key: string]: unknown;
  };
  job_highlights?: Array<{
    title: string;
    items: string[];
  }>;
  apply_options?: Array<{
    title: string;
    link: string;
  }>;
}

// Decoded fields from the base64 job_id
export interface DecodedJobId {
  htidocid: string;
  address_city?: string;
  gl?: string;
}

// DB row for jobs_crawled table
export interface CrawledJob {
  id: number;
  job_id: string;
  htidocid: string;
  title: string;
  company_name: string;
  location: string | null;
  via: string | null;
  description: string | null;
  thumbnail: string | null;
  extensions: string | null;
  detected_extensions: string | null;
  job_highlights: string | null;
  apply_options: string | null;
  search_country: string | null;
  search_term_id: number | null;
  process_status: number;
  failed_reason: string | null;
  created_at: string;
}

// DB row for countries table
export interface Country {
  id: number;
  code: string;
  name: string;
  name_cn: string;
  slug: string;
  flag_emoji: string;
  timezone: string;
  is_active: number;
  created_at: string;
}

// DB row for locations table
export interface Location {
  id: number;
  name: string;
  name_cn: string;
  slug: string;
  country_id: number | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

// DB row for companies table
export interface Company {
  id: number;
  name: string;
  slug: string;
  thumbnail: string | null;
  location_id: number | null;
  job_count: number;
  description?: string | null;
  website?: string | null;
  created_at: string;
  updated_at: string;
}

// DB row for processed jobs table (with joined fields)
export interface Job {
  id: number;
  crawled_id: number;
  slug: string;
  title: string;
  description: string;
  company_id: number | null;
  location_id: number | null;
  country_id: number | null;
  search_term_id: number | null;
  posted_at: string | null;
  salary_lower: number;
  salary_upper: number;
  salary_currency: string;
  salary_pay_cycle: string;
  detected_extensions: string | null;
  job_highlights: string | null;
  apply_options: string | null;
  location_requirement: number;
  location_requirement_label?: string | null;
  english_level_required: EnglishLevel;
  chinese_friendly?: number;
  source?: string;
  created_at: string;
  updated_at: string;
  // joined fields
  company_name?: string;
  company_slug?: string;
  company_thumbnail?: string;
  location_name?: string;
  location_name_cn?: string;
  location_slug?: string;
  company_website?: string | null;
  country_code?: string;
  country_name_cn?: string;
  country_flag_emoji?: string;
}

// ChatGPT translation response shape for a single job
export interface TranslationResult {
  index: number;
  title_zh: string;
  description_zh: string;
  country_code: string;
  country_name: string;
  country_name_cn: string;
  country_timezone: string;
  location_name: string;
  location_name_cn: string;
  salary_lower: number;
  salary_upper: number;
  salary_currency: string;
  salary_pay_cycle: 'hour' | 'day' | 'week' | 'month' | 'year';
  job_highlights_zh: Array<{
    title: string;
    items: string[];
  }>;
  location_requirement: number;
  /** Which country/region, in Chinese: 美国 / 欧盟 / 亚太. Empty when unrestricted or unknown. */
  location_requirement_label: string;
  english_level_required: EnglishLevel;
}
