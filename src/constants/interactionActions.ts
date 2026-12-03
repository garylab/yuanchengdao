// Only names from this catalog may reach storage. In particular, button text,
// search terms, entered field values and URLs are never used as action keys.
export const JOB_VIEW_ACTIONS: readonly string[] = ['job_expand', 'job_detail_view'];

export function applyChannelAction(index: number): string {
  return `apply_channel_${index + 1}`;
}

// The job summary queries match this same action family in SQLite.
export const APPLY_ACTION_GLOB = 'apply_*';
const channelAction = /^apply_channel_([1-9]\d{0,9})$/;

const labels: Record<string, string> = {
  page_view: '浏览页面',
  job_expand: '展开职位',
  job_collapse: '收起职位',
  job_detail_view: '打开职位详情',
  job_title_link: '点击职位标题',
  job_detail_link: '展开区内点击详情',
  similar_job: '点击相似职位',
  recommended_job: '点击推荐职位',
  salary_job: '点击高薪职位',
  apply_list: '列表内点击申请',
  apply_detail_top: '详情顶部点击申请',
  apply_detail_bottom: '详情底部点击申请',
  apply_favorite: '收藏记录内点击申请',
  favorite_add: '点击收藏',
  favorite_remove: '点击取消收藏',
  share_job: '点击分享职位',
  mobile_menu: '点击移动菜单',
  pagination_next: '下一页',
  pagination_previous: '上一页',
  subscribe_jobs: '订阅新职位',
  subscribe_filter: '订阅当前筛选',
  subscribe_search: '订阅此搜索',
  subscribe_company: '订阅公司',
  subscribe_category: '订阅职能',
  filter_clear: '清除筛选',
  filter_location_open: '打开地点筛选',
  filter_location_select: '选择地点筛选',
  filter_salary_open: '打开薪资筛选',
  filter_salary_select: '选择薪资筛选',
  feishu_group: '打开飞书群',
  telegram_channel: '打开 Telegram 频道',
  contact_email: '点击联系邮箱',
  company_website: '打开公司官网',
  footer_hirelala: '页脚 · 海拉拉',
  footer_mockreal: '页脚 · MockReal',
  google_login: '点击 Google 登录',
  search_submit: '提交搜索',
  sign_out: '退出登录',
  name_save: '保存昵称',
  telegram_link: '绑定 Telegram',
  telegram_open: '打开 Telegram 绑定链接',
  telegram_unlink: '解除 Telegram 绑定',
  digest_toggle: '切换周报订阅',
  subscription_test: '测试订阅',
  subscription_edit: '编辑订阅',
  subscription_delete: '删除订阅',
  subscription_save: '保存订阅',
  subscription_cancel: '取消编辑订阅',
  subscription_kind_category: '选择按职能订阅',
  subscription_kind_keyword: '选择按关键词订阅',
  subscription_kind_company: '选择按公司订阅',
  subscription_category_select: '选择订阅职能',
  subscription_category_clear: '清除订阅职能',
  subscription_company_select: '选择订阅公司',
  subscription_company_clear: '清除订阅公司',
  subscription_location_select: '选择订阅地点',
  subscription_location_clear: '清除订阅地点',
  subscription_salary: '调整订阅薪资',
  subscription_email: '切换邮件提醒',
  subscription_telegram: '切换 Telegram 提醒',
  auth_tab_password: '选择密码登录',
  auth_tab_otp: '选择验证码登录',
  auth_tab_register: '选择注册',
  auth_password: '提交密码登录',
  auth_otp: '提交验证码登录',
  auth_register: '提交注册',
  otp_send: '发送验证码',
  post_job: '提交职位',
  post_another: '继续发布职位',
  post_location_clear: '清除公司地点',
  post_location_select: '选择公司地点',
  post_logo: '选择公司标志',
  post_location_rule: '更改申请地点要求',
  post_schedule: '更改工作类型',
  post_english: '更改英语要求',
  feedback_category: '选择反馈类别',
  feedback_submit: '提交反馈',
  favorites_filter: '筛选收藏记录',
  favorite_status: '更改申请状态',
  favorite_notes_open: '展开或收起备注',
  favorite_notes_save: '保存备注',
  click_button: '点击其他按钮',
  submit_form: '提交其他表单',
};

const linkAreas = { header: '顶部', mobile: '移动菜单', footer: '页脚', content: '正文', sidebar: '侧栏' };
const linkDestinations = {
  home: '首页', job: '职位详情', jobs_chinese: '中文友好', jobs_english: '英语要求',
  categories: '职位分类', category: '职能页', companies: '公司列表', company: '公司页',
  locations: '地区列表', location: '地区页', country: '国家页', post_job: '发布职位',
  salary_report: '薪资报告', weekly_reports: '周报', weekly_issue: '往期周报',
  account: '我的账户', favorites: '收藏夹', login: '登录', feedback: '意见反馈',
  about: '关于', rss: 'RSS', external: '站外链接', other: '其他链接',
};
for (const [area, areaLabel] of Object.entries(linkAreas)) {
  for (const [dest, destLabel] of Object.entries(linkDestinations)) {
    labels[`link_${area}_${dest}`] = `${areaLabel} · ${destLabel}`;
  }
}

export function isInteractionAction(action: string): boolean {
  return Object.hasOwn(labels, action) || channelAction.test(action);
}

export function isJobViewAction(action: string): boolean {
  return JOB_VIEW_ACTIONS.includes(action);
}

export function isApplyAction(action: string): boolean {
  return action.startsWith('apply_') && isInteractionAction(action);
}

export function interactionActionLabel(action: string): string {
  if (action === 'unique_view') return '查看访客数';
  if (action === 'unique_apply') return '点击申请访客数';
  const channel = channelAction.exec(action);
  if (channel) return `点击申请渠道 ${channel[1]}`;
  return Object.hasOwn(labels, action) ? labels[action] : action;
}
