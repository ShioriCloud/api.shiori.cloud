-- Run before the API upgrade, with legacy workers stopped.
ALTER TABLE automation_jobs ADD COLUMN IF NOT EXISTS claim_id uuid;
