-- Employers now pick the company location from the `locations` taxonomy on the
-- post-job form, so a submission can be published without the admin retyping
-- the place name. `location_text` stays as the free-text fallback for places
-- that are not in the taxonomy yet.
ALTER TABLE job_submissions ADD COLUMN location_id INTEGER REFERENCES locations(id);
