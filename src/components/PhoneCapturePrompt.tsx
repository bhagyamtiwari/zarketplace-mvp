// One-time "verify your number" prompt for accounts that cannot use phone
// login yet.
//
// What it is for has changed. It used to collect a number nobody checked and
// write it to the profile. Now that login is phone OTP, an unverified number
// is not worth much: Supabase looks up an account by auth.users.phone, and
// only a verified code puts a number there. So this prompt runs the real
// link flow, and the number it saves is one the user has proved they hold.
//
// Who sees it: any signed-in account with no verified number, which is
//   - the two profiles that shared one number, so the 20261208000001
//     backfill had to skip both,
//   - the three accounts that never gave a number at all,
//   - anyone who signs up by email from here on, since email signup collects
//     a number but cannot verify it without sending an SMS.
// The field is prefilled with whatever the profile already holds, so for most
// of them this is one tap and one code.
//
// Deliberately not a hard gate. It can be dismissed and it comes back next
// session while the number is still unverified. A wall in front of an account
// that already works would cost more vendors than the missing number does.

import React from 'react';
import { Phone, X, Check } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { toNationalDigits } from '../lib/phone';
import { PhoneOtpForm } from './PhoneOtpForm';

// Dismissal is per-session, not permanent: the number is genuinely needed, so
// closing it should mean "not now" rather than "never ask again".
const DISMISS_KEY = 'zk_phone_prompt_dismissed';

export function PhoneCapturePrompt() {
  const { user, profile, refreshProfile } = useAuth();

  const [dismissed, setDismissed] = React.useState(
    () => sessionStorage.getItem(DISMISS_KEY) === '1',
  );
  const [done, setDone] = React.useState(false);

  // user.phone is auth.users.phone: set only by a verified code, and the one
  // column phone login looks up. profile.phone is the app's own copy and may
  // hold an unverified number from signup, which is why it cannot be the test.
  //
  // profile === null means "not loaded yet", not "nothing on file": acting on
  // it during that window would flash the prompt at every user on every load.
  const unverified = !!user && !!profile && !user.phone;
  if (!unverified || dismissed) return null;

  const close = () => {
    sessionStorage.setItem(DISMISS_KEY, '1');
    setDismissed(true);
  };

  const finish = async () => {
    setDone(true);
    await refreshProfile();
    // Left on screen for a moment so the tick is seen, then gone. The
    // component unmounts itself once user.phone arrives with the next session
    // refresh; the timer covers the gap.
    window.setTimeout(() => {
      sessionStorage.setItem(DISMISS_KEY, '1');
      setDismissed(true);
    }, 2500);
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-50 flex justify-center p-4 sm:p-6">
      <div className="relative flex w-full max-w-md flex-col gap-4 border border-black bg-white p-6 shadow-[0_8px_40px_rgba(0,0,0,0.18)]">
        <button
          type="button"
          onClick={close}
          aria-label="Not now"
          className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center ink-low hover:text-black"
        >
          <X className="h-4 w-4" />
        </button>

        {done ? (
          <div className="flex items-center gap-3 pr-8">
            <Check className="h-5 w-5" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <h2 className="text-sm font-black uppercase tracking-[0.2em]">Number verified</h2>
              <p className="text-[10px] font-bold uppercase tracking-widest leading-[1.9] ink-mid">
                You can sign in with it from now on.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5 pr-8">
              <Phone className="h-4 w-4" aria-hidden="true" />
              <h2 className="text-sm font-black uppercase tracking-[0.2em]">Verify your number</h2>
              <p className="text-[10px] font-bold uppercase tracking-widest leading-[1.9] ink-mid">
                Confirm your mobile number so you can sign in with a code
                instead of a password. We also need it for delivery updates and
                order problems. We do not send marketing texts.
              </p>
            </div>

            <PhoneOtpForm
              mode="link"
              autoFocus={false}
              initialDigits={toNationalDigits(profile?.phone ?? '') ?? ''}
              onDone={() => { void finish(); }}
            />

            <button
              type="button"
              onClick={close}
              className="border border-black/15 px-5 py-3 text-[10px] font-black uppercase tracking-[0.25em] ink-mid hover:border-black hover:text-black"
            >
              Not now
            </button>
          </>
        )}
      </div>
    </div>
  );
}
