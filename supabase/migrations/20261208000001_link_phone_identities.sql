-- Put the number already on file onto the sign-in record, so phone OTP login
-- lands an existing customer on their own account.
--
-- Why it is needed. Supabase looks a phone login up by auth.users.phone, and
-- that column is empty for every one of the 102 accounts here: the number was
-- deliberately routed through raw_user_meta_data at signup (see
-- 20260808000002) because no SMS could be sent yet, and the handle_new_user
-- trigger copied it to profiles.phone. Without this migration, the first
-- phone login by an existing customer would not find them. GoTrue would
-- create a second auth.users row, handle_new_user would make a second
-- profile, and they would arrive as a stranger with no items and no orders.
--
-- What it does, in one pass:
--   1. Repairs the leading-zero numbers. Fourteen rows hold '+91' followed by
--      eleven digits starting with 0, from people typing the old STD prefix
--      into the national field. They satisfy the profiles_phone_e164 CHECK
--      but they are not dialable, so no OTP would ever arrive. One zero comes
--      out. This matches toNationalDigits() in src/lib/phone.ts, and
--      tests/phone.test.ts pins the two together: if the login form and this
--      migration disagreed, an account would be reachable only by a number
--      the form cannot produce.
--   2. Copies each unambiguous number onto auth.users.phone and marks it
--      confirmed, which is what makes the lookup succeed.
--
-- What it deliberately leaves alone:
--   - Numbers shared by more than one profile. Two numbers are: one on seven
--     accounts (founder and test accounts) and one on two. auth.users.phone
--     is UNIQUE, so a choice would have to be made about who owns the number,
--     and that is not a choice a migration should make silently. Those nine
--     accounts keep email login, and PhoneCapturePrompt asks whoever signs in
--     to verify the number themselves, which settles the ownership honestly.
--   - Accounts with no number at all. Three of those. Same prompt.
--
-- Safe to run twice: the WHERE clause skips any row already carrying a phone.
-- To undo: UPDATE auth.users SET phone = NULL, phone_confirmed_at = NULL
-- WHERE phone IS NOT NULL; (email login is untouched either way).

-- 1. Repair the leading zero, on the profile first so both tables agree.
UPDATE public.profiles
SET phone = '+91' || substring(phone FROM 5)
WHERE phone ~ '^\+910[6-9]\d{9}$';

-- 2. Copy the number onto the sign-in record, for the accounts where it is
--    unambiguous. phone_confirmed_at is set because the number is not new
--    information: it was given at signup and it is the number we already use
--    for pickups and delivery calls. Leaving it unconfirmed would make GoTrue
--    treat the account as pending and refuse the login it is meant to enable.
--
--    The plus comes off. GoTrue stores and looks up a phone without one, so
--    '+919876543210' here would have matched nothing and every one of these
--    customers would still have been handed a new account. The first run of
--    this migration got that wrong; 20261208000002 repaired the rows.
WITH unambiguous AS (
  SELECT p.id, p.phone
  FROM public.profiles p
  WHERE p.phone ~ '^\+91[6-9]\d{9}$'
    AND (SELECT count(*) FROM public.profiles q WHERE q.phone = p.phone) = 1
)
UPDATE auth.users u
SET phone = ltrim(s.phone, '+'),
    phone_confirmed_at = COALESCE(u.phone_confirmed_at, now()),
    updated_at = now()
FROM unambiguous s
WHERE u.id = s.id
  AND u.phone IS NULL;
