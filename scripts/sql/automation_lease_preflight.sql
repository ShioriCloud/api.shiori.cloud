-- Run against the API database with its search_path, using a read-only role.
-- No claim values, owner names, file links or receipts are returned.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '10s';
SET LOCAL lock_timeout = '2s';

SELECT to_regclass('automation_jobs') AS jobs_table,
       a.atttypid::regtype AS claim_id_type,
       NOT a.attnotnull AS nullable, a.atthasdef AS has_default
FROM (VALUES (1)) AS seed(n)
LEFT JOIN pg_attribute a ON a.attrelid = to_regclass('automation_jobs')
 AND a.attname = 'claim_id' AND NOT a.attisdropped;

SELECT idempotency_key LIKE 'test:%' AS test_mode, state, count(*) AS jobs,
       count(*) FILTER (WHERE claimed_by IS NOT NULL AND
         claimed_at >= now() - interval '30 minutes') AS recent_owners
FROM automation_jobs
GROUP BY 1, 2 ORDER BY 1, 2;

-- A recent owner may still be running an old worker. Confirm independently.
SELECT j.id, j.anime_id, j.episode_number, j.state, j.claimed_at,
       j.claimed_by IS NOT NULL AS has_owner,
       (to_jsonb(j)->>'claim_id') IS NOT NULL AS has_claim_id,
       j.progress->>'nyaa_next_at' AS next_attempt_ms,
       j.progress->>'publication' IS NOT NULL AS has_publication,
       j.archive_file_key IS NOT NULL AS has_archive_key,
       j.download_link IS NOT NULL AS has_link
FROM automation_jobs j
WHERE j.idempotency_key LIKE 'test:%'
ORDER BY j.updated_at DESC, j.id
LIMIT 100;
ROLLBACK;
