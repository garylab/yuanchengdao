import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import Database from 'better-sqlite3';
import { InteractionBuffer } from '../src/services/interactionBuffer.ts';

function fixture() {
  const local = new Database(':memory:');
  const d1 = new Database(':memory:');
  d1.exec(readFileSync(new URL('../migrations/0015_interaction_stats.sql', import.meta.url), 'utf8'));
  const storage = {
    nextAlarm: null,
    async getAlarm() { return this.nextAlarm; },
    async setAlarm(time) { this.nextAlarm = time; },
    transactionSync(fn) { return local.transaction(fn)(); },
    sql: {
      exec(sql, ...params) {
        if (!params.length) return local.exec(sql); // Constructor DDL
        const stmt = local.prepare(sql);
        if (stmt.reader) return { toArray: () => stmt.all(...params) };
        return stmt.run(...params);
      },
    },
  };
  const db = {
    prepare(sql) { return { bind: (...params) => () => d1.prepare(sql).run(...params) }; },
    async batch(statements) {
      d1.transaction(() => statements.forEach(run => run()))();
      await this.afterCommit?.();
    },
  };
  const restart = () => new InteractionBuffer({ storage }, { DB: db });
  let buffer = restart();
  return {
    storage, db, d1,
    restart() { buffer = restart(); },
    post(events) {
      return buffer.fetch(new Request('https://buffer/events', { method: 'POST', body: JSON.stringify(events) }));
    },
    flush() { storage.nextAlarm = null; return buffer.alarm(); },
  };
}

test('a lost D1 acknowledgement, concurrent fetch and restart preserve counts', async () => {
  const f = fixture();
  const view = { page: '/', action: 'view', jobId: 9, visitor: 'a'.repeat(64), uniqueAction: 'unique_view' };
  const apply = { ...view, action: 'apply', uniqueAction: 'unique_apply' };
  assert.equal((await f.post([view, view, apply])).status, 204);
  f.db.afterCommit = async () => {
    await f.post([view, apply, { ...view, visitor: 'b'.repeat(64) }]);
    throw Error('lost acknowledgement');
  };
  await assert.rejects(f.flush(), /lost acknowledgement/);
  assert.ok(f.storage.nextAlarm);
  f.restart();
  f.db.afterCommit = () => f.post([view]);
  await f.flush();
  delete f.db.afterCommit;
  await f.flush();
  await f.flush();
  assert.deepEqual(Object.fromEntries(f.d1.prepare('SELECT action, total FROM interaction_stats').raw().all()), {
    view: 5, apply: 2, unique_view: 2, unique_apply: 1,
  });
  assert.equal(f.storage.nextAlarm, null);
});

test('unique counts span source pages and remain scoped to the job', async () => {
  const f = fixture();
  const event = { page: '/', action: 'open', jobId: 9, visitor: 'e'.repeat(64), uniqueAction: 'unique_view' };
  await f.post([event, { ...event, page: '/job/a' }, { ...event, jobId: 10 }, { ...event, visitor: undefined }]);
  await f.flush();
  assert.deepEqual(f.d1.prepare("SELECT page, job_id, total FROM interaction_stats WHERE action='unique_view' ORDER BY job_id").raw().all(), [
    ['/job', 9, 1], ['/job', 10, 1],
  ]);
  assert.deepEqual(f.d1.prepare("SELECT total FROM interaction_stats WHERE page='/' AND action='open' AND job_id=9").pluck().get(), 2);
});

test('a backlog larger than one alarm batch drains without new events', async () => {
  const f = fixture();
  for (let i = 0; i < 10; i++) {
    await f.post(Array.from({ length: 32 }, (_, j) => ({ page: '/', action: 'view', jobId: 1 + i * 32 + j })));
  }
  await f.flush();
  const total = () => f.d1.prepare('SELECT SUM(total) FROM interaction_stats').pluck().get();
  assert.ok(total() > 0 && total() < 320);
  assert.ok(f.storage.nextAlarm);
  await f.flush();
  assert.equal(total(), 320);
});
