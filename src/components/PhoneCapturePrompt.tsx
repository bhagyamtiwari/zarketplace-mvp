// A verified number, required, for any signed-in account without one.
//
// Why it is a wall and not a nudge. Login is a code to your phone now. An
// account with no verified number has nothing to sign in with the day its
// password goes, and chasing those people individually costs more the longer
// it is left. It was a dismissable prompt while a missing number was only
// untidy; it is required now that it is the credential.
//
// Who sees it: any signed-in account with no auth.users.phone, which after
// the 20261208000001 backfill is twelve accounts.
//   - Nine share one of two numbers, so the backfill could not say who owned
//     which and skipped all nine.
//   - Three never gave a number at all.
// The field is prefilled with whatever the profile already holds, so for most
// of them this is one tap and one code.
//
// There is always a way out, and it is Sign out, not "later". That matters
// for the nine: auth.users.phone is UNIQUE, so of the seven accounts sharing
// one number, the first to verify takes it and the other six cannot. Walling
// those six in with no exit and no explanation would be the worst version of
// this screen, so a number already claimed says exactly that and offers the
// door.

import React from 'react';
import { Phone, Check, Loader2 } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { toNationalDigits } from '../lib/phone';
import { PhoneOtpForm } from './PhoneOtpForm';

export function PhoneCapturePrompt() {
  const { user, profile, refreshProfile, signOut } = useAuth();

  const [done, setDone] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  // user.phone is auth.users.phone: set only by a verified code, and the one
  // column phone login looks up. profile.phone is the app's own copy and may
  // hold an unverified number from signup, which is why it cannot be the test.
  //
  // profile === null means "not loaded yet", not "nothing on file": acting on
  // it during that window would flash this at every user on every load.
  const unverified = !!user && !!profile && !user.phone;
  if (!unverified) return null;

  const finish = async () => {
    setDone(true);
    await refreshProfile();
    // The component unmounts itself once user.phone arrives with the session
    // refresh. Nothing to close by hand.
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="phone-gate-title"
    >
      <div className="flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col gap-4 overflow-y-auto border border-black bg-white p-7">
        {done ? (
          <div className="flex items-center gap-3">
            <Check className="h-5 w-5" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <h2 id="phone-gate-title" className="text-sm font-black uppercase tracking-[0.2em]">
                Number verified
              </h2>
              <p className="text-[10px] font-bold uppercase leading-[1.9] tracking-widest ink-mid">
                You can sign in with it from now on.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <Phone className="h-4 w-4" aria-hidden="true" />
              <h2 id="phone-gate-title" className="text-sm font-black uppercase tracking-[0.2em]">
                Add your number
              </h2>
              <p className="text-[10px] font-bold uppercase leading-[1.9] tracking-widest ink-mid">
                Your account needs a verified mobile number. It is how you sign
                in from now on, and how we reach you about an order. We do not
                send marketing texts.
              </p>
            </div>

            <PhoneOtpForm
              mode="link"
              autoFocus={false}
              initialDigits={toNationalDigits(profile?.phone ?? '') ?? ''}
              onDone={() => { void finish(); }}
            />

            <div className="flex flex-col gap-2 border-t border-black/10 pt-4">
              <p className="text-[10px] font-normal leading-relaxed ink-mid">
                If this number is already on another zarketplace account, sign
                in to that one instead. A number belongs to one account.
              </p>
              <button
                type="button"
                disabled={signingOut}
                onClick={async () => {
                  setSigningOut(true);
                  try { await signOut(); } finally { setSigningOut(false); }
                }}
                className="flex items-center justify-center gap-2 border border-black/15 px-5 py-3 text-[10px] font-black uppercase tracking-[0.25em] ink-mid transition-colors hover:border-black hover:text-black disabled:opacity-50"
              >
                {signingOut ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
                Sign out
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
