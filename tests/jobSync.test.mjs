import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import Database from 'better-sqlite3';
import { recountEntityJobs, syncJobs } from '../src/services/jobSync.ts';

function fixture(t) {
  const sql = new Database(':memory:');
  t.after(() => sql.close());
  sql.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const DB = {
    prepare(query) {
      const statement = sql.prepare(query);
      return {
        bind(...values) { statement.bind(...values); return this; },
        all() { return { results: statement.all() }; },
        first() { return statement.get() ?? null; },
        run() { return { meta: statement.run() }; },
      };
    },
    batch(statements) { return sql.transaction(() => statements.map(s => s.run()))(); },
  };
  return { sql, env: { DB, SERPAPI_KEY: 'test-key' } };
}

test('crawl ticks skip existing pairs and enqueue new active terms and countries', async t => {
  const { sql, env } = fixture(t);
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ jobs_results: [] }));
  sql.exec(`
    INSERT INTO search_terms (term, is_active) VALUES ('engineer', 1), ('writer', 0);
    INSERT INTO countries (code, name, name_cn, slug, is_active)
      VALUES ('us', 'US', 'US', 'us', 1), ('ca', 'CA', 'CA', 'ca', 0);
    INSERT INTO crawl_plan (search_term_id, country_code, hit_count, miss_count, processed_at)
      VALUES (1, 'us', 3, 4, '2099-01-01 00:00:00');
  `);
  const history = sql.prepare('SELECT * FROM crawl_plan WHERE id = 1');
  const original = history.get();
  const sequence = sql.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'crawl_plan'").pluck();
  await syncJobs(env);
  assert.equal(sequence.get(), original.id);
  assert.equal(fetch.mock.callCount(), 0);

  sql.exec(`
    INSERT INTO search_terms (term) VALUES ('designer');
    INSERT INTO countries (code, name, name_cn, slug) VALUES ('gb', 'GB', 'GB', 'gb');
  `);
  await syncJobs(env);
  assert.deepEqual(sql.prepare('SELECT search_term_id, country_code FROM crawl_plan ORDER BY id').raw().all(), [
    [1, 'us'], [1, 'gb'], [3, 'us'], [3, 'gb'],
  ]);
  assert.equal(fetch.mock.callCount(), 1);
  const query = new URL(fetch.mock.calls[0].arguments[0]).searchParams;
  assert.equal(query.get('q'), 'engineer remote');
  assert.equal(query.get('gl'), 'gb');
  assert.deepEqual(history.get(), original);
});

test('rediscovering a stored job leaves its row and autoincrement sequence untouched', async t => {
  const { sql, env } = fixture(t);
  const jobId = btoa(JSON.stringify({ htidocid: 'known' }));
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    jobs_results: [{ job_id: jobId, title: 'Reposted', company_name: 'Company', location: 'Remote' }],
  }));
  sql.exec(`
    INSERT INTO search_terms (term) VALUES ('engineer');
    INSERT INTO countries (code, name, name_cn, slug) VALUES ('us', 'US', 'US', 'us');
    INSERT INTO jobs_crawled (job_id, htidocid, title, company_name, process_status)
      VALUES ('original', 'known', 'Original title', 'Company', 1);
  `);
  const result = await syncJobs(env);
  assert.equal(result.fetched, 0);
  assert.equal(sql.prepare('SELECT miss_count FROM crawl_plan').pluck().get(), 1);
  assert.deepEqual(sql.prepare('SELECT title FROM jobs_crawled').pluck().all(), ['Original title']);
  assert.equal(sql.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'jobs_crawled'").pluck().get(), 1);
});

test('recount updates only differing totals across all four entities, including zero', async t => {
  const { sql, env } = fixture(t);
  t.mock.method(Date, 'now', () => Date.parse('2026-12-01T00:00:00Z'));
  for (let id = 1; id <= 4; id++) {
    sql.exec(`
      INSERT INTO countries (code, name, name_cn, slug) VALUES ('c${id}', 'country', 'country', 'c${id}');
      INSERT INTO locations (name, name_cn, slug) VALUES ('location', 'location', 'l${id}');
      INSERT INTO companies (name, slug) VALUES ('company', 'co${id}');
      INSERT INTO search_terms (term) VALUES ('t${id}');
      INSERT INTO jobs_crawled (job_id, htidocid, title, company_name) VALUES ('j${id}', 'h${id}', 'job', 'company');
    `);
  }
  sql.exec(`
    INSERT INTO jobs (crawled_id, slug, title, description, company_id, location_id, country_id, search_term_id, posted_at)
    VALUES (1, 'a', 'a', '', 1, 2, 3, 4, '2026-11-01 00:00:00'),
           (2, 'b', 'b', '', 1, 2, 3, 4, '2026-11-30 12:00:00'),
           (3, 'c', 'c', '', 2, 3, 4, 1, '2026-10-31 23:59:59'),
           (4, 'd', 'd', '', 3, 4, 1, 2, NULL);
    UPDATE companies SET job_count = 9 WHERE id = 2;
    UPDATE locations SET job_count = NULL WHERE id = 3;
    UPDATE countries SET job_count = 2 WHERE id = 3;
    UPDATE search_terms SET job_count = 1 WHERE id = 1;
  `);
  const totalChanges = sql.prepare('SELECT total_changes()').pluck();
  const before = totalChanges.get();
  await recountEntityJobs(env);
  const after = totalChanges.get();
  assert.equal(after - before, 6);
  for (const [table, expected] of [
    ['companies', [2, 0, 0, 0]],
    ['locations', [0, 2, 0, 0]],
    ['countries', [0, 0, 2, 0]],
    ['search_terms', [0, 0, 0, 2]],
  ]) {
    assert.deepEqual(sql.prepare(`SELECT job_count FROM ${table} ORDER BY id`).pluck().all(), expected);
  }
  await recountEntityJobs(env);
  assert.equal(totalChanges.get(), after);
});
