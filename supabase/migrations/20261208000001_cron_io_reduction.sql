-- Cuts the constant background write load that was draining the instance's
-- disk IO budget and taking the site down with no traffic involved.
--
-- Three things were happening every minute, around the clock:
--   1. zarketplace-dispatch-vendor-emails fired an HTTP POST through pg_net
--      whether or not a single email was queued.
--   2. Each cron tick wrote one insert and two updates to
--      cron.job_run_details, which pg_cron never prunes. It had reached
--      143,154 rows / 24 MB, half of a 49 MB database, going back to
--      2026-08-31.
--   3. On restart pg_cron sequentially scans that whole table to mark
--      orphaned runs failed. Measured at 2.1s, 2,638 blocks read.
--
-- The database is small enough to sit entirely in shared_buffers, so none of
-- this was read IO. It was all writes, and writes are what the burst balance
-- on a Micro instance is spent on.

-- 1. Do nothing unless there is something to send. The outbox has a partial
--    index on queued rows, so the guard is an index lookup, and on an empty
--    outbox the function now writes nothing and makes no network call.
CREATE OR REPLACE FUNCTION public.dispatch_vendor_emails()
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE v_url text; v_secret text; v_auth text; v_request_id bigint;
BEGIN
  -- MAX_ATTEMPTS in the edge function is 4; a row past that is dead and must
  -- not keep waking the dispatcher up.
  IF NOT EXISTS (
    SELECT 1 FROM public.vendor_notifications
    WHERE status = 'queued' AND attempts < 4
  ) THEN
    RETURN NULL;
  END IF;

  SELECT value INTO v_url FROM public.internal_config WHERE key = 'functions_url';
  SELECT value INTO v_secret FROM public.internal_config WHERE key = 'dispatch_secret';
  SELECT value INTO v_auth FROM public.internal_config WHERE key = 'functions_auth_key';
  IF v_url IS NULL OR v_secret IS NULL THEN
    RAISE WARNING 'dispatch_vendor_emails is not configured';
    RETURN NULL;
  END IF;
  IF v_auth IS NULL THEN
    RAISE WARNING 'dispatch_vendor_emails has no functions_auth_key: the function gateway will refuse the call';
  END IF;

  SELECT net.http_post(
    url := v_url || '/dispatch-vendor-emails',
    headers := jsonb_strip_nulls(jsonb_build_object(
      'Content-Type', 'application/json',
      'x-dispatch-secret', v_secret,
      'Authorization', CASE WHEN v_auth IS NOT NULL THEN 'Bearer ' || v_auth END,
      'apikey', v_auth
    )),
    body := '{}'::jsonb
  ) INTO v_request_id;

  RETURN v_request_id;
END $function$;

-- 2. Keep a week of cron history. Enough to debug a failed sweep, not enough
--    to become the largest table in the database again.
CREATE OR REPLACE FUNCTION public.prune_cron_history()
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'cron', 'pg_catalog'
AS $function$
DECLARE v_deleted bigint;
BEGIN
  DELETE FROM cron.job_run_details WHERE start_time < now() - interval '7 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END $function$;

-- New functions are executable by PUBLIC, which means callable by anyone
-- through /rest/v1/rpc. Nothing outside cron has any business calling this.
REVOKE ALL ON FUNCTION public.prune_cron_history() FROM PUBLIC;

-- 3. Schedule the prune, and halve the dispatch tick rate. Two minutes is
--    still well inside the 24-hour WhatsApp service window that MODEL.md
--    treats as the real SLA, and it halves the cron bookkeeping writes.
SELECT cron.schedule('zarketplace-prune-cron-history', '40 2 * * *', 'SELECT public.prune_cron_history();');

SELECT cron.alter_job(
  (SELECT jobid FROM cron.job WHERE jobname = 'zarketplace-dispatch-vendor-emails'),
  schedule := '*/2 * * * *'
);
