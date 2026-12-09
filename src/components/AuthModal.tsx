// One way in: your number, the code we text you, and that is the whole of it.
//
// There is no "create account" and no "sign in" to choose between, because
// from the outside they are the same act. You give your number; whether that
// found an account or made one is ours to work out. Supabase cannot even tell
// us which it was until the code comes back verified. A brand new account is
// then asked for a name, and offered the chance to leave an email.
//
// Email and password stays, as a real option rather than a hidden one.
// Everyone who already has an account made one that way, and taking their
// way in away to make a point about passwords would be a cost paid entirely
// by existing customers. So both work: a number and a code, or the email and
// password you signed up with. What is gone is only the creating of new
// passwords, because a new account now arrives through a code.
//
// The one thing an email account cannot keep doing is staying without a
// number: PhoneCapturePrompt requires one, since an account with no verified
// number has nothing to sign in with the day the password goes.
//
// Email is required on a new account. Not for sign-in, which is the number
// and the code, but because a shop that cannot email you cannot send an
// order confirmation, an invoice or an offer on something you sent us, and
// listings.seller_email is NOT NULL besides. Asking once at the start costs
// a field; not asking costs a support thread later, for every one of them.
//
// No new passwords. The code to the number is the credential, and a second,
// weaker one next to it would add a reset flow, a thing to leak and a thing
// to forget, in exchange for nothing a session cookie does not already do.
// Password sign-in stays for the accounts that already have one: taking
// their way in away to make a point would be a cost paid entirely by
// existing customers.

import * as React from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Mail, X, Loader2, Lock, Check } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { PhoneOtpForm } from './PhoneOtpForm';
import { log } from '../lib/log';
import { EASE, DUR, stepForward, CONFIRM_DWELL_MS, CONFIRM_DWELL_REDUCED_MS } from '../lib/motion';

import { useDialog } from '../lib/dialog';

import { scrollToTop } from '../lib/scrollToTop';const mlog = log('authmodal');

// Standard, pragmatic email regex.
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  message?: string;
  redirectTo?: string;
  onSuccess?: () => void;
  /** The admin portal's gate: email and password only, no phone. */
  signInOnly?: boolean;
}

type Mode = 'phone' | 'verified' | 'details' | 'password' | 'forgot';

export function AuthModal({ open, onClose, message, redirectTo, onSuccess, signInOnly = false }: AuthModalProps) {
  const { signInWithPassword, sendPasswordReset, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const dialogRef = useDialog({ open, onClose });
  const succeed = React.useCallback(() => {
    onClose();
    if (onSuccess) onSuccess();
    // Going somewhere: the router's ScrollToTop puts us at the top of it.
    if (redirectTo) { navigate(redirectTo); return; }
    // Staying put: the modal closes onto a page that has changed underneath
    // (a header that now knows your name, a gate that has opened) while you
    // are still parked wherever you were when you pressed Sign in.
    scrollToTop();
  }, [onClose, onSuccess, redirectTo, navigate]);

  const [mode, setMode] = React.useState<Mode>(signInOnly ? 'password' : 'phone');
  const [firstName, setFirstName] = React.useState('');
  const [lastName, setLastName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) {
      setFirstName('');
      setLastName('');
      setEmail('');
      setPassword('');
      setError(null);
      setNotice(null);
      setLoading(false);
      setMode(signInOnly ? 'password' : 'phone');
    }
  }, [open, signInOnly]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  // After a code is verified. A returning customer is done. An account with
  // no name on it has not been through the details step, which is the only
  // reliable sign of a brand new one: a phone-first account arrives carrying
  // nothing but its number.
  //
  // The code being right is the moment the whole flow turns on, and it used
  // to pass in silence: the panel vanished and the page behind it changed.
  // So it is said out loud now, and held for a beat before moving on.
  //
  // The beat runs *over* the profile lookup rather than after it, so in the
  // normal case it costs nothing: by the time the confirmation has been on
  // screen long enough to read, we already know where to go next. Only a
  // slow lookup makes anyone wait, and then they are waiting on a screen
  // that is telling them it worked.
  const afterPhoneVerify = React.useCallback(async () => {
    setMode('verified');
    const dwell = reduced ? CONFIRM_DWELL_REDUCED_MS : CONFIRM_DWELL_MS;
    const startedAt = Date.now();

    let needsDetails = false;
    try {
      const { data } = await supabase.auth.getUser();
      const { data: row } = await supabase
        .from('profiles')
        .select('full_name')
        .eq('id', data.user?.id ?? '')
        .maybeSingle();
      // A name is the only reliable sign of an account that has been through
      // this before: a phone-first account arrives carrying nothing but its
      // number.
      needsDetails = !(row?.full_name && row.full_name.trim());
    } catch (err) {
      // They are signed in either way; a failed read should not strand them.
      mlog.warn('could not check the profile', err);
      needsDetails = false;
    }

    const remaining = Math.max(0, dwell - (Date.now() - startedAt));
    window.setTimeout(() => {
      if (needsDetails) {
        mlog('new account, asking for a name');
        setMode('details');
      } else {
        succeed();
      }
    }, remaining);
  }, [succeed, reduced]);

  const saveDetails = React.useCallback(async () => {
    const first = firstName.trim().replace(/\s+/g, ' ');
    const last = lastName.trim().replace(/\s+/g, ' ');
    const trimmedEmail = email.trim().toLowerCase();
    if (!first || !last) { setError('Enter your first name and surname.'); return; }
    if (!trimmedEmail) { setError('Enter your email address.'); return; }
    if (!EMAIL_RE.test(trimmedEmail)) { setError('That email does not look right.'); return; }
    setLoading(true);
    setError(null);
    try {
      const { data } = await supabase.auth.getUser();
      const id = data.user?.id;
      if (!id) { setError('Your session expired. Please start again.'); return; }
      const { error: err } = await supabase
        .from('profiles')
        .update({
          full_name: `${first} ${last}`,
          email: trimmedEmail,
        })
        .eq('id', id);
      if (err) {
        mlog.warn('details save failed', err);
        setError(
          err.code === '23505'
            ? 'That email is already on another zarketplace account.'
            : 'We could not save that. Please try again.',
        );
        return;
      }
      const { error: metaErr } = await supabase.auth.updateUser({
        data: { first_name: first, last_name: last, full_name: `${first} ${last}` },
      });
      if (metaErr) mlog.warn('name metadata update failed', metaErr);
      await refreshProfile();
      succeed();
    } finally {
      setLoading(false);
    }
  }, [firstName, lastName, email, refreshProfile, succeed]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const trimmed = email.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmed)) { setError('Enter a valid email address.'); return; }
    setLoading(true);
    try {
      if (mode === 'forgot') {
        const t = mlog.time('sendPasswordReset');
        const { error: err } = await sendPasswordReset(trimmed);
        t.end({ error: err });
        if (err) setError(err);
        else setNotice(`If an account exists for ${trimmed}, a password reset link is on its way. Check your inbox.`);
      } else {
        if (!password) { setError('Enter your password.'); return; }
        const t = mlog.time('signInWithPassword');
        const { error: err } = await signInWithPassword(trimmed, password);
        t.end({ error: err });
        if (err) setError(err);
        else succeed();
      }
    } finally {
      setLoading(false);
    }
  };

  // "Sign in / Create account": there is no separate sign-up. A number we
  // have not seen before becomes an account on the first code, and a heading
  // that only said Sign in made people with no account think they were in
  // the wrong place.
  const heading =
    mode === 'details' ? 'Almost there'
      : mode === 'forgot' ? 'Reset password'
        : mode === 'password' ? 'Sign in'
          : 'Sign in / Create account';

  const subheading =
    mode === 'details' ? 'Tell us who you are'
      : mode === 'forgot' ? "Enter your email and we'll send you a reset link."
        : mode === 'password' ? 'Sign in with your email and password'
          : (message ?? 'Enter your number and we will text you a code');

  const headingBlock = (
    <div className="flex flex-col items-center gap-2.5 text-center">
      <h2 className="text-2xl font-black uppercase tracking-tighter">{heading}</h2>
      <p className="text-xs font-normal leading-relaxed text-black/60">{subheading}</p>
    </div>
  );

  const termsLine = (
    <p className="text-center text-[11px] font-normal leading-snug text-black">
      By continuing you agree to the{' '}
      <Link to="/terms" className="underline underline-offset-4 text-black">zarketplace terms</Link>.
    </p>
  );

  const panel = (() => {
    // The beat between proving who you are and being somewhere else.
    // role="status" so it is announced rather than only seen: for a screen
    // reader this moment was previously silent as well as invisible.
    if (mode === 'verified') {
      return (
        <div
          role="status"
          className="flex flex-col items-center gap-5 px-8 py-20 text-center"
        >
          <motion.span
            initial={{ scale: 0.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: DUR.step, ease: EASE }}
            className="flex h-14 w-14 items-center justify-center border border-black"
          >
            <Check className="h-7 w-7" aria-hidden="true" />
          </motion.span>
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl font-black uppercase tracking-tighter">Verified</h2>
            <p className="text-xs font-normal leading-relaxed text-black/60">
              Signing you in.
            </p>
          </div>
        </div>
      );
    }

    if (mode === 'phone') {
      return (
        <div className="flex flex-col gap-6 overflow-y-auto px-8 pt-10 pb-8">
          {headingBlock}
          <PhoneOtpForm
            mode="login"
            onDone={() => { void afterPhoneVerify(); }}
            footer={
              <div className="flex flex-col gap-3">
                {termsLine}
                <button
                  type="button"
                  onClick={() => switchMode('password')}
                  className="press-wide border border-black/15 px-5 py-3.5 text-center text-[11px] font-black uppercase tracking-[0.2em] text-black transition-colors hover:border-black"
                >
                  Sign in with email and password
                </button>
              </div>
            }
          />
        </div>
      );
    }

    if (mode === 'details') {
      return (
        <form
          onSubmit={(e) => { e.preventDefault(); void saveDetails(); }}
          className="flex flex-col gap-6 overflow-y-auto px-8 pt-10 pb-8"
        >
          {headingBlock}
          <div className="grid grid-cols-2 gap-4">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="details-first" className="text-[11px] font-black uppercase tracking-widest">First name</label>
              <div className="flex items-center border-b border-black/10 transition-colors focus-within:border-black">
                <input
                  id="details-first"
                  autoFocus
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="Aditya"
                  autoComplete="given-name"
                  autoCapitalize="words"
                  className="min-w-0 flex-1 py-2.5 text-sm font-bold focus:outline-none placeholder:font-normal placeholder:text-black/40"
                />
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="details-last" className="text-[11px] font-black uppercase tracking-widest">Surname</label>
              <div className="flex items-center border-b border-black/10 transition-colors focus-within:border-black">
                <input
                  id="details-last"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Kumar"
                  autoComplete="family-name"
                  autoCapitalize="words"
                  className="min-w-0 flex-1 py-2.5 text-sm font-bold focus:outline-none placeholder:font-normal placeholder:text-black/40"
                />
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="details-email" className="text-[11px] font-black uppercase tracking-widest">Email</label>
            <div className="flex items-center border-b border-black/10 transition-colors focus-within:border-black">
              <Mail className="mr-3 h-4 w-4 text-black" aria-hidden="true" />
              <input
                id="details-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="min-w-0 flex-1 py-2.5 text-sm font-bold focus:outline-none placeholder:font-normal placeholder:text-black/40"
              />
            </div>
            <p className="text-[11px] font-normal leading-relaxed text-black/60">
              Your order confirmations, invoices and our offer on anything you
              send us all go here. Updates reach your phone either way.
            </p>
          </div>
          {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="press-wide mt-2 flex w-full items-center justify-center gap-3 bg-black py-4 text-xs font-black uppercase tracking-[0.4em] text-white transition-colors hover:bg-zinc-800 disabled:opacity-50"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {loading ? 'Saving' : 'Finish'}
          </button>
          {termsLine}
        </form>
      );
    }

    return (
      <form onSubmit={handlePasswordSubmit} className="flex flex-col gap-6 overflow-y-auto px-8 pt-10 pb-8">
        {headingBlock}

        <div className="flex flex-col gap-1">
          <label htmlFor="auth-email" className="text-[11px] font-black uppercase tracking-widest">Email</label>
          <div className="flex items-center border-b border-black/10 transition-colors focus-within:border-black">
            <Mail className="mr-3 h-4 w-4 text-black" aria-hidden="true" />
            <input
              id="auth-email"
              type="email"
              autoFocus
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="username"
              className="min-w-0 flex-1 py-2.5 text-sm font-bold focus:outline-none placeholder:font-normal placeholder:text-black/40"
            />
          </div>
        </div>

        {mode === 'password' && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <label htmlFor="auth-password" className="text-[11px] font-black uppercase tracking-widest">Password</label>
              <button
                type="button"
                onClick={() => switchMode('forgot')}
                className="text-[11px] font-bold uppercase tracking-widest text-black underline transition-colors hover:text-black/70"
              >
                Forgot password?
              </button>
            </div>
            <div className="flex items-center border-b border-black/10 transition-colors focus-within:border-black">
              <Lock className="mr-3 h-4 w-4 text-black" aria-hidden="true" />
              <input
                id="auth-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={'••••••••••'}
                autoComplete="current-password"
                className="min-w-0 flex-1 py-2.5 text-sm font-bold focus:outline-none placeholder:font-normal placeholder:text-black/40"
              />
            </div>
          </div>
        )}

        {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
        {notice && (
          <p className="border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold leading-relaxed text-emerald-700">
            {notice}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="press-wide mt-2 flex w-full items-center justify-center gap-3 bg-black py-4 text-xs font-black uppercase tracking-[0.4em] text-white transition-colors hover:bg-zinc-800 disabled:opacity-50"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {loading
            ? (mode === 'forgot' ? 'Sending' : 'Signing in')
            : (mode === 'forgot' ? 'Send reset link' : 'Sign in')}
        </button>

        {mode === 'forgot' ? (
          <button
            type="button"
            onClick={() => switchMode('password')}
            className="press text-center text-[11px] font-bold uppercase tracking-widest text-black underline transition-colors hover:text-black/70"
          >
            Back to sign in
          </button>
        ) : (
          // Offered on the admin gate too. It opens on email because the
          // numbers on admin accounts are the shared ones the backfill had to
          // skip, but once an admin has verified theirs a code is a better
          // way in than a password, and nothing about being an admin makes
          // that less true.
          <button
            type="button"
            onClick={() => switchMode('phone')}
            className="press text-center text-[11px] font-bold uppercase tracking-widest text-black underline transition-colors hover:text-black/70"
          >
            Sign in with your number instead
          </button>
        )}
      </form>
    );
  })();

  const content = (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"
          onClick={onClose}
        >
          {/* A dialog, and now it says so. It was a div: Escape did nothing,
              Tab walked out of it into the page behind, and a screen reader
              read the shop through it. */}
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Sign in to zarketplace"
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sits on the panel, not inside the scroll area, so it is
                reachable at any window height. */}
            <button
              onClick={onClose}
              className="press absolute right-4 top-4 z-10 text-black transition-colors hover:text-black/60"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
            {/* mode="wait" so one step is gone before the next arrives:
                crossfading two forms on top of each other is how a flow
                starts to feel cheap. */}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={mode} {...stepForward} className="flex min-h-0 flex-col">
                {panel}
              </motion.div>
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(content, document.body);
}
