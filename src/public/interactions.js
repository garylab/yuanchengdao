// Loaded with the deferred app bundle. Nothing here blocks a link or form.
(function () {
  const page = document.body.dataset.statsPage;
  if (!page) return;

  const endpoint = '/api/interactions';
  let queue = [];
  let timer;
  let visitor;
  try {
    const key = 'ycd.stats.visitor';
    visitor = localStorage.getItem(key);
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(visitor || '')) {
      visitor = crypto.randomUUID();
      localStorage.setItem(key, visitor);
    }
  } catch {
    visitor = undefined;
  }

  function flush(leaving) {
    clearTimeout(timer);
    timer = undefined;
    if (!queue.length) return;
    const body = JSON.stringify({ events: queue, visitor });
    queue = [];
    if (leaving && navigator.sendBeacon) {
      try {
        if (navigator.sendBeacon(endpoint, new Blob([body], { type: 'application/json' }))) return;
      } catch { /* A blocked beacon can still fall back to fetch. */ }
    }
    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  }

  function record(action, element) {
    const job = element && element.closest('[data-job-id]');
    const jobId = job ? Number(job.dataset.jobId) : 0;
    queue.push({ page, action, jobId });
    if (queue.length >= 32) flush(false);
    else if (timer === undefined) timer = setTimeout(() => flush(false), 800);
  }

  function renderMetric(label, value, minimum) {
    if (!label) return false;
    const visible = value >= minimum;
    // The label and its icon share a wrapper.
    label.parentElement.classList.toggle('hidden', !visible);
    label.textContent = visible ? String(value) : '';
    return visible;
  }

  function readCounts(elements) {
    const pending = new Map();
    for (const counts of elements) {
      if (!counts || counts.dataset.loading || Date.now() - Number(counts.dataset.updated || 0) < 300_000) continue;
      const id = counts.closest('[data-job-id]').dataset.jobId;
      counts.dataset.loading = '1';
      if (!pending.has(id)) pending.set(id, []);
      pending.get(id).push(counts);
    }
    const ids = [...pending.keys()];
    for (let start = 0; start < ids.length; start += 50) {
      const batch = ids.slice(start, start + 50);
      fetch(endpoint + '/jobs?ids=' + batch.join(','))
        .then(response => response.ok ? response.json() : null)
        .then(result => {
          if (!result) return;
          for (const id of batch) {
            const total = result.jobs[id];
            if (!total) continue;
            for (const counts of pending.get(id)) {
              const showViewers = renderMetric(counts.querySelector('[data-viewers]'), total.viewers, 10);
              const showApplicants = renderMetric(counts.querySelector('[data-applicants]'), total.applicants, 1);
              const details = [];
              if (showViewers) details.push('累计查看 ' + total.views + ' 次');
              if (showApplicants) details.push('点击申请 ' + total.applies + ' 次');
              counts.title = details.length ? details.join('，') + '。访客按浏览器去重，数据定期更新。' : '';
              counts.dataset.updated = String(Date.now());
              counts.hidden = !showViewers && !showApplicants;
            }
          }
        })
        .catch(() => {})
        .finally(() => {
          for (const id of batch) {
            for (const counts of pending.get(id)) delete counts.dataset.loading;
          }
        });
    }
  }

  const fixedPaths = {
    '/': 'home', '/jobs/chinese': 'jobs_chinese', '/categories': 'categories',
    '/companies': 'companies', '/locations': 'locations', '/post-job': 'post_job',
    '/salary-report': 'salary_report', '/weekly-reports': 'weekly_reports', '/weekly': 'weekly_reports',
    '/account': 'account', '/favorites': 'favorites', '/login': 'login', '/feedback': 'feedback', '/about': 'about',
  };
  const detailPaths = {
    job: 'job', location: 'location', company: 'company', category: 'category', country: 'country',
    'weekly-reports': 'weekly_issue', weekly: 'weekly_issue',
  };

  function linkAction(link) {
    const url = new URL(link.href);
    if (url.protocol === 'mailto:') return 'contact_email';
    const area = link.closest('#mobile-menu') ? 'mobile'
      : link.closest('header') ? 'header'
      : link.closest('footer') ? 'footer'
      : link.closest('aside') ? 'sidebar' : 'content';
    let dest = 'external';
    if (url.origin === location.origin) {
      const path = url.pathname;
      if (path === '/api/auth/google') return 'google_login';
      if (path === '/account') {
        const kind = url.searchParams.get('kind');
        if (kind === 'category' || kind === 'company') return 'subscribe_' + kind;
      }
      if (url.searchParams.has('page') && path === location.pathname) {
        return Number(url.searchParams.get('page')) < Number(new URL(location.href).searchParams.get('page') || 1)
          ? 'pagination_previous' : 'pagination_next';
      }
      if (link.classList.contains('job-title')) return 'job_title_link';
      if (link.closest('.job-expand') && path.startsWith('/job/')) return 'job_detail_link';
      dest = path.endsWith('/feed.xml') ? 'rss'
        : path.startsWith('/jobs/english-') ? 'jobs_english'
        : Object.hasOwn(fixedPaths, path) ? fixedPaths[path]
        : Object.hasOwn(detailPaths, path.split('/')[1]) ? detailPaths[path.split('/')[1]] : 'other';
    } else if (area === 'footer') {
      if (url.hostname === 'hirelala.com') return 'footer_hirelala';
      if (url.hostname === 'mockreal.com') return 'footer_mockreal';
    } else if (link.closest('#telegram-link-hint')) {
      return 'telegram_open';
    }
    return 'link_' + area + '_' + dest;
  }

  const formActions = {
    'post-job-form': 'post_job', 'feedback-form': 'feedback_submit', 'subscription-form': 'subscription_save',
    'form-password': 'auth_password', 'form-otp': 'auth_otp', 'form-register': 'auth_register',
  };
  function formAction(form) {
    if (form.matches('[action="/api/auth/logout"]')) return 'sign_out';
    if (form.matches('[method="GET" i]')) return 'search_submit';
    return formActions[form.id] || 'submit_form';
  }

  const buttonIds = {
    'mobile-menu-btn': 'mobile_menu', 'share-btn': 'share_job', 'otp-send-btn': 'otp_send',
    'name-save': 'name_save', 'telegram-link': 'telegram_link', 'telegram-unlink': 'telegram_unlink',
    'subscription-cancel': 'subscription_cancel', 'post-job-again': 'post_another', 'location-clear': 'post_location_clear',
  };
  const classActions = {
    'fav-notes-toggle': 'favorite_notes_open', 'fav-notes-save': 'favorite_notes_save', 'fav-remove': 'favorite_remove',
    'subscription-delete': 'subscription_delete', 'subscription-edit': 'subscription_edit', 'subscription-test': 'subscription_test',
  };
  const comboFields = { searchTermId: 'category', locationId: 'location', companyId: 'company' };

  function controlAction(control) {
    if (control.dataset.statsAction) return control.dataset.statsAction;
    if (control.matches('.apply-btn')) return 'apply_list';
    if (control.matches('.favorite-btn')) return control.dataset.favorited === '1' ? 'favorite_remove' : 'favorite_add';
    if (control.matches('a[href]')) return linkAction(control);
    if (Object.hasOwn(buttonIds, control.id)) return buttonIds[control.id];
    if (control.matches('.filter-btn, .filter-option')) {
      const field = control.closest('.filter-dropdown').dataset.param === 'salary' ? 'salary' : 'location';
      return 'filter_' + field + (control.matches('.filter-btn') ? '_open' : '_select');
    }
    if (control.matches('[data-combobox-clear]')) {
      const combo = control.closest('.combobox');
      return 'subscription_' + comboFields[combo.dataset.name] + '_clear';
    }
    if (control.matches('.kind-tab')) return 'subscription_kind_' + control.dataset.kind;
    if (control.matches('.auth-tab')) return 'auth_tab_' + control.dataset.authTab;
    for (const name of control.classList) {
      if (Object.hasOwn(classActions, name)) return classActions[name];
    }
    if (control.form && control.type === 'submit') return formAction(control.form);
    return 'click_button';
  }

  // Capture sees controls whose own handler stops propagation or navigates.
  // The existing expand/collapse handler emits after the panel actually moves.
  const controls = 'a[href],button,input[type="submit"],[role="button"],.filter-option';
  let clickedForm;
  function recordClick(event) {
    if (event.type === 'auxclick' && event.button !== 1) return;
    const control = event.target instanceof Element && event.target.closest(controls);
    if (!control || control.disabled || control.matches('.job-collapse')) return;
    if (event.type === 'auxclick' && !control.matches('a[href]')) return;
    if (control.form && control.type === 'submit') {
      clickedForm = control.form;
      setTimeout(() => { clickedForm = undefined; }, 0);
    }
    record(controlAction(control), control);
  }
  document.addEventListener('click', recordClick, true);
  document.addEventListener('auxclick', recordClick, true);
  document.addEventListener('submit', event => {
    if (clickedForm !== event.target) record(formAction(event.target), event.target);
  }, true);

  const changeActions = {
    '#subscription-form [name="searchTermId"]': 'subscription_category_select',
    '#subscription-form [name="companyId"]': 'subscription_company_select',
    '#subscription-form [name="locationId"]': 'subscription_location_select',
    '#location-id': 'post_location_select',
    '#weekly-digest-toggle': 'digest_toggle', '[name="notifyEmail"]': 'subscription_email',
    '[name="notifyTelegram"]': 'subscription_telegram', '[name="salaryRange"]': 'subscription_salary',
    '.fav-status': 'favorite_status', '#feedback-category': 'feedback_category', '#logo-file': 'post_logo',
    '#location-requirement': 'post_location_rule', '#job-type': 'post_schedule', '#english-level': 'post_english',
  };
  document.addEventListener('change', event => {
    for (const [selector, action] of Object.entries(changeActions)) {
      if (event.target.matches(selector)) { record(action, event.target); break; }
    }
  }, true);
  document.addEventListener('job:expanded', event => {
    record('job_expand', event.target);
    readCounts([event.target.querySelector('[data-job-counts]')]);
  });
  document.addEventListener('job:collapsed', event => record('job_collapse', event.target));

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush(true);
  });
  window.addEventListener('pagehide', () => flush(true));

  function recordArrival() {
    record('page_view');
    const detail = document.querySelector('[data-job-detail]');
    readCounts(document.querySelectorAll('[data-home-view-counts]'));
    if (detail) {
      record('job_detail_view', detail);
      readCounts([detail.querySelector('[data-job-counts]')]);
    }
  }

  recordArrival();
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    recordArrival();
    readCounts(document.querySelectorAll('.job-row.expanded [data-job-counts]'));
  });
})();
