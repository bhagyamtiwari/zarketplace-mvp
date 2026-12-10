-- PAN is asked for at the payout, not at acceptance.
--
-- Accepting an offer already asks a vendor for a name, a mobile number, a UPI
-- ID typed twice, a full pickup address and a tick against every clause. PAN
-- is not what sends the money, so it does not belong on that screen: it is a
-- record about what we have paid someone, and it is wanted only once we have
-- paid them enough in one financial year for it to matter. So we ask at the
-- moment a payout becomes due and the year's total crosses the line, which is
-- also what the profile page has always promised: "We may ask for your PAN
-- before a payout."
--
-- Where the line sits is a question for an accountant, not for this file, so
-- it lives in acquisition_config and moves without a deploy. Nothing in the
-- frontend knows the number. The database decides, writes the decision on the
-- vendor as pan_required_at, and the frontend reads only that.

ALTER TABLE public.acquisition_config
  ADD COLUMN IF NOT EXISTS pan_required_above numeric NOT NULL DEFAULT 50000;

ALTER TABLE public.vendors
  ADD COLUMN IF NOT EXISTS pan_required_at timestamptz;

COMMENT ON COLUMN public.vendors.pan_required_at IS
  'When this vendor''s payouts in one financial year first crossed acquisition_config.pan_required_above. Written by the database. Clearing it is an operator override and nothing re-derives it until the next payout.';

-- India's financial year, 1 April to 31 March, read in Indian time wherever
-- the server happens to be.
CREATE OR REPLACE FUNCTION public.financial_year_start(p_at timestamptz DEFAULT now())
RETURNS date LANGUAGE sql STABLE SET search_path = public AS $fn$
  SELECT make_date(
    EXTRACT(year FROM (p_at AT TIME ZONE 'Asia/Kolkata'))::int
      - CASE WHEN EXTRACT(month FROM (p_at AT TIME ZONE 'Asia/Kolkata')) < 4 THEN 1 ELSE 0 END,
    4, 1);
$fn$;
REVOKE ALL ON FUNCTION public.financial_year_start(timestamptz) FROM PUBLIC;

-- Called once per payout, as it is raised. Totals the year, marks the vendor
-- if the year has crossed the line, and tells them once if we do not already
-- hold a PAN. It never blocks the payout being raised: what we owe someone is
-- owed whether or not we have their paperwork.
CREATE OR REPLACE FUNCTION public.note_pan_requirement(p_vendor uuid, p_listing uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_threshold numeric;
  v_total numeric;
  v_pan text;
  v_marked timestamptz;
BEGIN
  SELECT pan_required_above INTO v_threshold FROM public.acquisition_config WHERE id = 1;
  IF v_threshold IS NULL THEN RETURN; END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_total
    FROM public.payouts
   WHERE vendor_id = p_vendor
     AND status IN ('due', 'sent')
     AND created_at >= public.financial_year_start();

  IF v_total < v_threshold THEN RETURN; END IF;

  SELECT pan, pan_required_at INTO v_pan, v_marked
    FROM public.vendors WHERE id = p_vendor;

  -- Already marked: the crossing happened on an earlier payout and they have
  -- been asked. Asking again on every item afterwards is nagging, and the
  -- payouts page says it to them anyway, every time they look.
  IF v_marked IS NOT NULL THEN RETURN; END IF;

  PERFORM set_config('zarketplace.internal', 'on', true);
  UPDATE public.vendors SET pan_required_at = now() WHERE id = p_vendor;
  PERFORM set_config('zarketplace.internal', 'off', true);

  IF v_pan IS NULL OR btrim(v_pan) = '' THEN
    PERFORM public.enqueue_vendor_notification(p_listing, 'pan_needed', '{}'::jsonb);
  END IF;
END $fn$;
REVOKE ALL ON FUNCTION public.note_pan_requirement(uuid, uuid) FROM PUBLIC;

-- pan_required_at is ours, like the trust score beside it. A vendor may set
-- their own PAN; they may not decide whether we needed one.
CREATE OR REPLACE FUNCTION public.protect_vendor_standing()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NOT public.is_admin()
     AND coalesce(current_setting('zarketplace.internal', true), '') <> 'on' THEN
    NEW.trust_score        := OLD.trust_score;
    NEW.listing_restricted := OLD.listing_restricted;
    NEW.restricted_at      := OLD.restricted_at;
    NEW.restricted_reason  := OLD.restricted_reason;
    NEW.banned             := OLD.banned;
    NEW.banned_at          := OLD.banned_at;
    NEW.banned_reason      := OLD.banned_reason;
    NEW.pan_required_at    := OLD.pan_required_at;
    IF OLD.upi_vpa IS NOT NULL THEN
      NEW.upi_vpa := OLD.upi_vpa;
    END IF;
    IF OLD.bank_account_number IS NOT NULL THEN
      NEW.bank_account_name   := OLD.bank_account_name;
      NEW.bank_account_number := OLD.bank_account_number;
      NEW.bank_ifsc           := OLD.bank_ifsc;
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $fn$;

-- The payout trigger, unchanged except for the one new line at the end.
CREATE OR REPLACE FUNCTION public.raise_payout_on_acceptance()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NEW.source = 'own_stock' THEN
    RETURN NEW;
  END IF;
  IF NEW.intake_status = 'accepted_into_inventory'
     AND OLD.intake_status IS DISTINCT FROM 'accepted_into_inventory' THEN
    INSERT INTO public.payouts (acquisition_id, vendor_id, amount)
    VALUES (NEW.listing_id, NEW.vendor_id, COALESCE(NEW.offer_amount, 0))
    ON CONFLICT (acquisition_id) DO NOTHING;
    PERFORM public.note_pan_requirement(NEW.vendor_id, NEW.listing_id);
  END IF;
  RETURN NEW;
END $fn$;

-- The gate itself. The admin screen disables its own button and says why, but
-- the button is not the rule: this is. A payout cannot be marked sent to a
-- vendor who has crossed the line and has no PAN on file.
CREATE OR REPLACE FUNCTION public.payout_needs_pan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_pan text; v_required timestamptz;
BEGIN
  IF NEW.status = 'sent' AND OLD.status IS DISTINCT FROM 'sent' THEN
    SELECT pan, pan_required_at INTO v_pan, v_required
      FROM public.vendors WHERE id = NEW.vendor_id;
    IF v_required IS NOT NULL AND (v_pan IS NULL OR btrim(v_pan) = '') THEN
      RAISE EXCEPTION 'This vendor has passed the PAN threshold for the year and has no PAN on file. Ask them for it before marking this payout sent.'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.payout_needs_pan() FROM PUBLIC;

DROP TRIGGER IF EXISTS payouts_need_pan ON public.payouts;
CREATE TRIGGER payouts_need_pan BEFORE UPDATE ON public.payouts
  FOR EACH ROW EXECUTE FUNCTION public.payout_needs_pan();

ALTER TABLE public.vendor_notifications DROP CONSTRAINT IF EXISTS vendor_notifications_kind_check;
ALTER TABLE public.vendor_notifications ADD CONSTRAINT vendor_notifications_kind_check
  CHECK (kind = ANY (ARRAY[
    'item_submitted','offer_made','offer_rejected','item_sold','label_issued',
    'ship_by_reminder','received_at_hub','accepted','payout_sent','refused',
    'abandonment_30','abandonment_7','vendor_cancelled',
    'possession_check','listing_expired','delisted_no_response','reoffer_made',
    'pan_needed'
  ]));

-- The hub pays people, so the hub has to know. One boolean, never the PAN
-- itself: the screen only needs to know whether it can pay, and this view is
-- security_invoker, so a vendor who reads it reads it about themselves.
CREATE OR REPLACE VIEW public.hub_queue AS
 SELECT l.id AS listing_id,
    l.title,
    l.brand,
    l.sku,
    l.image_url,
    l.condition,
    l.has_flaws,
    l.flaws_description,
    l.description,
    l.lifecycle_state,
    l.lifecycle_updated_at,
    a.offer_amount,
    a.intake_status,
    a.hub_notes,
    a.ship_by_deadline,
    a.ship_by_deadline IS NOT NULL AND a.ship_by_deadline < now() AS ship_by_overdue,
    s.awb,
    s.courier,
    s.status AS inbound_status,
    s.picked_up_at,
    p.id AS payout_id,
    p.status AS payout_status,
    p.amount AS payout_amount,
    s.label_url,
    COALESCE(NULLIF(btrim(l.pickup_address ->> 'phone'::text), ''::text), vp.phone) AS vendor_phone,
    COALESCE(NULLIF(btrim(l.pickup_address ->> 'fullName'::text), ''::text), vp.full_name) AS vendor_name,
    l.is_verified,
    (vn.pan_required_at IS NOT NULL AND COALESCE(btrim(vn.pan), '') = '') AS vendor_pan_needed
   FROM listings l
     JOIN acquisitions a ON a.listing_id = l.id
     LEFT JOIN shipments s ON s.listing_id = l.id AND s.leg = 'INBOUND'::text
     LEFT JOIN payouts p ON p.acquisition_id = l.id
     LEFT JOIN profiles vp ON vp.id = a.vendor_id
     LEFT JOIN vendors vn ON vn.id = a.vendor_id
  WHERE l.lifecycle_state = ANY (ARRAY['SOLD'::text, 'LABEL_ISSUED'::text, 'PICKED_UP'::text, 'IN_TRANSIT_INBOUND'::text, 'RECEIVED_AT_HUB'::text, 'ACCEPTED'::text, 'PAYOUT_SENT'::text, 'REPACKED'::text, 'SHIPPED_OUTBOUND'::text]);

-- CREATE OR REPLACE VIEW drops the view's options. Without this line the hub
-- queue runs as its owner and every signed-in account can read every row of
-- it, vendor names and phone numbers included.
ALTER VIEW public.hub_queue SET (security_invoker = true);
