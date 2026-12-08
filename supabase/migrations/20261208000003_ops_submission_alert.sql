-- Tell an operator the moment an item is submitted.
--
-- The gap this closes: a vendor submits, the form promises an offer within 24
-- hours, and nothing anywhere pushes that fact at a human. Submissions sat for
-- days because the only place they showed up was a dashboard nobody had open.
--
-- Deliberately trigger-driven and not another cron. The last thing this
-- database needed was a second job ticking around the clock: see
-- 20261208000001_cron_io_reduction.sql, where a per-minute job that did
-- nothing was most of what took the site down. This fires on an actual
-- submission and costs exactly nothing in between.

-- The outbox. Same shape as vendor_notifications so the two read alike, but
-- the recipient is never carried on the row: notify-ops resolves it from
-- internal_config, so nothing that can write here can choose an address.
CREATE TABLE IF NOT EXISTS public.ops_notifications (
  id          bigserial PRIMARY KEY,
  kind        text NOT NULL,
  listing_id  uuid REFERENCES public.listings(id) ON DELETE CASCADE,
  vendor_id   uuid,
  payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
  status      text NOT NULL DEFAULT 'queued',
  attempts    integer NOT NULL DEFAULT 0,
  last_error  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz
);

CREATE INDEX IF NOT EXISTS ops_notifications_queued_idx
  ON public.ops_notifications (created_at) WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS ops_notifications_listing_idx
  ON public.ops_notifications (listing_id);

ALTER TABLE public.ops_notifications ENABLE ROW LEVEL SECURITY;

-- Operators only. There is no vendor-facing or buyer-facing read here: this
-- table is our own worklist and it names vendors.
DROP POLICY IF EXISTS ops_notifications_admin ON public.ops_notifications;
CREATE POLICY ops_notifications_admin ON public.ops_notifications
  FOR ALL USING (is_admin()) WITH CHECK (is_admin());

REVOKE ALL ON public.ops_notifications FROM anon;

-- Where the alerts go is NOT seeded here. internal_config.value is NOT NULL,
-- and no operator address belongs in a migration that lands in the
-- repository anyway. notify-ops treats a missing or blank ops_email as "not
-- configured yet", leaves the queue untouched and says so, so the rows wait
-- rather than burning their retries against a setup step.
--
--   INSERT INTO public.internal_config (key, value)
--   VALUES ('ops_email', 'you@example.com')
--   ON CONFLICT (key) DO UPDATE SET value = excluded.value;

-- Enqueue, then poke the dispatcher so the mail goes now rather than at the
-- next tick of something. A failed poke leaves the row queued rather than
-- losing it, and the admin queue is the backstop that does not depend on
-- email working at all.
CREATE OR REPLACE FUNCTION public.notify_ops_now()
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE v_url text; v_secret text; v_auth text; v_request_id bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.ops_notifications WHERE status = 'queued' AND attempts < 4) THEN
    RETURN NULL;
  END IF;

  SELECT value INTO v_url FROM public.internal_config WHERE key = 'functions_url';
  SELECT value INTO v_secret FROM public.internal_config WHERE key = 'dispatch_secret';
  SELECT value INTO v_auth FROM public.internal_config WHERE key = 'functions_auth_key';
  IF v_url IS NULL OR v_secret IS NULL THEN
    RAISE WARNING 'notify_ops_now is not configured';
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url := v_url || '/notify-ops',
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

REVOKE ALL ON FUNCTION public.notify_ops_now() FROM PUBLIC;

-- One alert per vendor submission. Own stock added through the admin portal
-- carries source <> 'vendor' and is not a thing anyone is waiting on, so it
-- raises nothing.
CREATE OR REPLACE FUNCTION public.enqueue_ops_submission_alert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE v_listing record;
BEGIN
  IF NEW.source IS DISTINCT FROM 'vendor' OR NEW.offer_status IS DISTINCT FROM 'pending_pricing' THEN
    RETURN NEW;
  END IF;

  SELECT title, brand, category, size_type, condition, image_url
    INTO v_listing
    FROM public.listings WHERE id = NEW.listing_id;

  -- Enough to decide whether to care without opening the dashboard. No
  -- vendor name, email or address: an operator who needs those is one click
  -- away in the portal, and an inbox is not where they belong.
  INSERT INTO public.ops_notifications (kind, listing_id, vendor_id, payload)
  VALUES ('submission_received', NEW.listing_id, NEW.vendor_id, jsonb_strip_nulls(jsonb_build_object(
    'title', v_listing.title,
    'brand', v_listing.brand,
    'category', v_listing.category,
    'size', v_listing.size_type,
    'condition', v_listing.condition,
    'image_url', v_listing.image_url
  )));

  PERFORM public.notify_ops_now();
  RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS acquisitions_ops_submission_alert ON public.acquisitions;
CREATE TRIGGER acquisitions_ops_submission_alert
  AFTER INSERT ON public.acquisitions
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_ops_submission_alert();
