-- A vendor's email address, in one place instead of nearly two.
--
-- Three people sent us an item on 9 December and were never told it arrived.
-- The cause: ensure_vendor_row copies auth.users.email into vendors.email,
-- and a vendor who signs in with their phone has no auth email at all. The
-- selling flow knows this and asks for an address at submit time, because
-- listings.seller_email is NOT NULL, but it writes it to profiles.email. The
-- dispatcher reads vendors.email. So the address was collected, stored, and
-- never looked at, and the notification was marked failed on its first and
-- only attempt.
--
-- Phone-first is now the majority path: of nine accounts created this month,
-- six have no email in auth at all. So this is not an edge case, it is the
-- normal way a vendor arrives.
--
-- Three changes, in the order they matter:
--   1. ensure_vendor_row falls back to profiles.email, so a vendor row is
--      born with an address whichever way the vendor signed in.
--   2. profiles.email changes propagate to vendors, so the two cannot drift
--      apart again and quietly swallow mail.
--   3. the addresses already collected are copied across, and the three
--      notifications that died are put back in the queue.

-- 1. A vendor row is created before the acquisition insert that notifies
--    them, so this is the only chance to get the address right at birth.
CREATE OR REPLACE FUNCTION public.ensure_vendor_row()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.vendors (id, email, full_name, phone, upi_vpa, pickup_address)
  -- auth first: for an email signup that address is the verified one. Then
  -- profiles, which is where a phone-first vendor's address lives.
  SELECT u.id, coalesce(nullif(btrim(u.email), ''), nullif(btrim(p.email), '')),
         p.full_name, p.phone, p.default_upi_vpa, p.pickup_address
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
   WHERE u.id = NEW.vendor_id
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.ensure_vendor_row() FROM PUBLIC;

-- 2. Keep them together from here on.
--
-- Only fills a blank, or follows an address that was already the same. An
-- address an operator deliberately set on the vendor row to something else is
-- left alone, because overwriting that would be a different bug in the other
-- direction.
CREATE OR REPLACE FUNCTION public.sync_vendor_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email IS NULL OR btrim(NEW.email) = '' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    UPDATE public.vendors
       SET email = NEW.email
     WHERE id = NEW.id
       AND (email IS NULL OR btrim(email) = '');
  ELSE
    UPDATE public.vendors
       SET email = NEW.email
     WHERE id = NEW.id
       AND (email IS NULL OR btrim(email) = '' OR email = OLD.email);
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sync_vendor_email() FROM PUBLIC;

DROP TRIGGER IF EXISTS profiles_sync_vendor_email ON public.profiles;
CREATE TRIGGER profiles_sync_vendor_email
  AFTER INSERT OR UPDATE OF email ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_vendor_email();

-- 3a. The addresses we already hold.
UPDATE public.vendors v
   SET email = p.email
  FROM public.profiles p
 WHERE p.id = v.id
   AND (v.email IS NULL OR btrim(v.email) = '')
   AND p.email IS NOT NULL
   AND btrim(p.email) <> '';

-- 3b. The messages that died of it.
--
-- Narrow on purpose. Only the ones that failed for this exact reason, only
-- where there is now somewhere to send them, and only where the item is still
-- waiting to be priced, so what the email says is still true. Two older
-- notifications failed for an unrelated reason on an item whose offer has
-- since been accepted; resending those would tell someone their item arrived
-- three months after they agreed a price for it, so they are left alone.
UPDATE public.vendor_notifications n
   SET status = 'queued', attempts = 0, last_error = NULL
  FROM public.vendors v, public.acquisitions a
 WHERE v.id = n.vendor_id
   AND a.listing_id = n.listing_id
   AND n.status = 'failed'
   AND n.sent_at IS NULL
   AND n.last_error = 'No email on file for this vendor'
   AND v.email IS NOT NULL
   AND btrim(v.email) <> ''
   AND a.offer_status = 'pending_pricing';
