import type { Env } from '../types';

const FLUSH_INTERVAL_MS = 5 * 60 * 1000;
const FLUSH_SIZE = 250;
// D1 permits 100 bound parameters per statement. Each row binds four.
const ROWS_PER_STATEMENT = 25;

type InteractionEvent = {
  page: string;
  action: string;
  jobId: number;
  visitor?: string;
  uniqueAction?: 'unique_view' | 'unique_apply';
};

type CounterRow = {
  id: number;
  page: string;
  action: string;
  job_id: number;
  total: number;
};

// The "site" instance is the sole writer of interaction_stats. Keep cumulative
// totals here so a retry after an ambiguous D1 commit is always idempotent.
export class InteractionBuffer implements DurableObject {
  private readonly storage: DurableObjectStorage;
  private readonly sql: SqlStorage;

  constructor(state: DurableObjectState, private readonly env: Env) {
    this.storage = state.storage;
    this.sql = state.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS counters (
        id INTEGER PRIMARY KEY,
        page TEXT NOT NULL,
        action TEXT NOT NULL,
        job_id INTEGER NOT NULL,
        total INTEGER NOT NULL,
        dirty_since INTEGER,
        UNIQUE (page, action, job_id)
      );
      CREATE INDEX IF NOT EXISTS dirty_counters ON counters(dirty_since) WHERE dirty_since IS NOT NULL;
      CREATE TABLE IF NOT EXISTS job_visitors (
        job_id INTEGER NOT NULL,
        visitor TEXT NOT NULL,
        viewed INTEGER NOT NULL DEFAULT 0,
        applied INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (job_id, visitor)
      ) WITHOUT ROWID;
    `);
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/events') {
      return new Response(null, { status: 404 });
    }
    // Only the Worker calls this endpoint. It validates the public payload and
    // replaces the browser token with a digest scoped to this job.
    const events = await request.json<InteractionEvent[]>();
    if (!Array.isArray(events) || !events.length || events.length > 32) {
      return new Response(null, { status: 400 });
    }
    if (await this.storage.getAlarm() === null) {
      await this.storage.setAlarm(Date.now() + FLUSH_INTERVAL_MS);
    }

    const now = Date.now();
    this.storage.transactionSync(() => {
      for (const { page, action, jobId, visitor, uniqueAction } of events) {
        this.increment(page, action, jobId, now);
        if (visitor && uniqueAction && jobId > 0) {
          const column = uniqueAction === 'unique_view' ? 'viewed' : 'applied';
          const inserted = this.sql.exec(`
            INSERT INTO job_visitors (job_id, visitor, ${column}) VALUES (?, ?, 1)
            ON CONFLICT(job_id, visitor) DO UPDATE SET ${column} = 1 WHERE ${column} = 0
            RETURNING job_id
          `, jobId, visitor).toArray();
          if (inserted.length) this.increment('/job', uniqueAction, jobId, now);
        }
      }
    });
    return new Response(null, { status: 204 });
  }

  private increment(page: string, action: string, jobId: number, now: number): void {
    this.sql.exec(`
      INSERT INTO counters (page, action, job_id, total, dirty_since) VALUES (?, ?, ?, 1, ?)
      ON CONFLICT(page, action, job_id) DO UPDATE SET
        total = total + 1, dirty_since = COALESCE(dirty_since, excluded.dirty_since)
    `, page, action, jobId, now);
  }

  async alarm(): Promise<void> {
    const rows = this.sql.exec<CounterRow>(`
      SELECT id, page, action, job_id, total FROM counters
      WHERE dirty_since IS NOT NULL ORDER BY dirty_since, id LIMIT ?
    `, FLUSH_SIZE).toArray();
    if (!rows.length) return;

    // A future alarm survives a D1 outage even after automatic retries run out.
    // An empty wakeup ends the cycle when there have been no further writes.
    await this.storage.setAlarm(Date.now() + FLUSH_INTERVAL_MS);
    const statements = [];
    for (let i = 0; i < rows.length; i += ROWS_PER_STATEMENT) {
      const chunk = rows.slice(i, i + ROWS_PER_STATEMENT);
      const values = chunk.map(() => '(?, ?, ?, ?)').join(',');
      statements.push(this.env.DB.prepare(`
        INSERT INTO interaction_stats (page, action, job_id, total) VALUES ${values}
        ON CONFLICT(page, action, job_id) DO UPDATE SET total = excluded.total
        WHERE excluded.total > interaction_stats.total
      `).bind(...chunk.flatMap(row => [row.page, row.action, row.job_id, row.total])));
    }
    await this.env.DB.batch(statements);

    // A fetch can advance a counter while D1 is writing. Keep it queued behind
    // older work, so a constantly changing key cannot starve the backlog.
    const now = Date.now();
    this.storage.transactionSync(() => {
      for (const row of rows) {
        this.sql.exec(`
          UPDATE counters SET dirty_since = CASE WHEN total = ? THEN NULL ELSE ? END WHERE id = ?
        `, row.total, now, row.id);
      }
    });
    if (rows.length === FLUSH_SIZE) await this.storage.setAlarm(now + 1000);
  }
}
