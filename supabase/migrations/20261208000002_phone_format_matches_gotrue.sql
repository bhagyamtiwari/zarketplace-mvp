-- Two format bugs that only showed up once the phone provider was switched on
-- and real requests started hitting GoTrue.
--
-- GoTrue stores a phone number WITHOUT a leading plus. `signInWithOtp({ phone:
-- '+919876543210' })` is normalised to '919876543210' before the lookup, and
-- that is the string written to auth.users.phone. The profiles table wants the
-- opposite: profiles_phone_e164 requires the leading plus. Nothing stated
-- that anywhere, and both bugs follow from assuming the two agreed.
--
-- 1. The 20261208000001 backfill wrote '+91XXXXXXXXXX' into auth.users.phone.
--    GoTrue looks for '91XXXXXXXXXX', so it matched none of the 90 accounts it
--    was supposed to link. Every one of those customers would still have been
--    handed a brand new account on their first phone login, which is the exact
--    failure that migration existed to prevent. Stripping the plus is what
--    makes it real.
--
-- 2. handle_new_user copied NEW.phone straight onto the profile. For a phone
--    signup that value has no plus, so the insert violated
--    profiles_phone_e164 and the whole signup failed with a 500 from
--    POST /otp. Observed twice in the auth logs at 17:51 on 2026-12-08,
--    before this migration.

-- 1. The sign-in record, in the format GoTrue actually queries by.
--    A straight strip, so numbers that were distinct stay distinct and the
--    UNIQUE index cannot be troubled.
UPDATE auth.users
SET phone = ltrim(phone, '+'),
    updated_at = now()
WHERE phone LIKE '+%';

-- 2. The trigger, normalising instead of trusting the two formats to agree.
--    meta_phone (the signup form's value) already arrives with a plus and
--    keeps its strict check. auth_phone (GoTrue's) is rebuilt with one.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  meta_phone text := NULLIF(btrim(COALESCE(NEW.raw_user_meta_data->>'phone', '')), '');
  auth_phone text := NULLIF(btrim(COALESCE(NEW.phone, '')), '');
BEGIN
  -- Never let a malformed value from the client reach the column and trip the
  -- CHECK: signup would fail with a database error instead of creating the
  -- account. The form validates first; this is the backstop.
  IF meta_phone IS NOT NULL AND meta_phone !~ '^\+[1-9]\d{7,14}$' THEN
    meta_phone := NULL;
  END IF;

  -- GoTrue's own column carries no plus. The profiles CHECK requires one, so
  -- put it back rather than letting the difference fail the signup.
  IF auth_phone IS NOT NULL THEN
    auth_phone := '+' || regexp_replace(auth_phone, '\D', '', 'g');
    IF auth_phone !~ '^\+[1-9]\d{7,14}$' THEN
      auth_phone := NULL;
    END IF;
  END IF;

  INSERT INTO public.profiles (id, email, full_name, phone)
  VALUES (NEW.id, NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name'),
    COALESCE(meta_phone, auth_phone))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$fn$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC;
