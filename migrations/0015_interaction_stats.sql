CREATE TABLE IF NOT EXISTS interaction_stats (
  page TEXT NOT NULL,
  action TEXT NOT NULL,
  job_id INTEGER NOT NULL,
  total INTEGER NOT NULL,
  PRIMARY KEY (page, action, job_id)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_interaction_stats_job_action ON interaction_stats(job_id, action);
