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
// Email is optional now. The one place it is genuinely required is listing an
// item, because listings.seller_email is NOT NULL and every offer and payout
// message goes to it, so Sell asks for it there rather than holding up a
// sign-in for it.

import * as React from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Mail, X, Loader2, Lock } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { PhoneOtpForm } from './PhoneOtpForm';
import { log } from '../lib/log';

const mlog = log('authmodal');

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

type Mode = 'phone' | 'details' | 'password' | 'forgot';

export function AuthModal({ open, onClose, message, redirectTo, onSuccess, signInOnly = false }: AuthModalProps) {
  const { signInWithPassword, sendPasswordReset, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const succeed = React.useCallback(() => {
    onClose();
    if (onSuccess) onSuccess();
    if (redirectTo) navigate(redirectTo);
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
  const afterPhoneVerify = React.useCallback(async () => {
    try {
      const { data } = await supabase.auth.getUser();
      const { data: row } = await supabase
        .from('profiles')
        .select('full_name')
        .eq('id', data.user?.id ?? '')
        .maybeSingle();
      if (row?.full_name && row.full_name.trim()) { succeed(); return; }
      mlog('new account, asking for a name');
      setMode('details');
    } catch (err) {
      // They are signed in either way; a failed read should not strand them.
      mlog.warn('could not check the profile', err);
      succeed();
    }
  }, [succeed]);

  const saveDetails = React.useCallback(async () => {
    const first = firstName.trim().replace(/\s+/g, ' ');
    const last = lastName.trim().replace(/\s+/g, ' ');
    const trimmedEmail = email.trim().toLowerCase();
    if (!first || !last) { setError('Enter your first name and surname.'); return; }
    if (trimmedEmail && !EMAIL_RE.test(trimmedEmail)) { setError('That email does not look right. Leave it blank if you would rather not.'); return; }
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
          // Only written when given: an empty string here would look like an
          // address we hold and never reach anyone.
          ...(trimmedEmail ? { email: trimmedEmail } : {}),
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

  const heading =
    mode === 'details' ? 'Almost there'
      : mode === 'forgot' ? 'Reset password'
        : 'Sign in';

  const subheading =
    mode === 'details' ? 'Tell us who you are'
      : mode === 'forgot' ? "Enter your email and we'll send you a reset link."
        : mode === 'password' ? 'Sign in with your email and password'
          : (message ?? 'Enter your number and we will text you a code');

  const headingBlock = (
    <div className="flex flex-col items-center gap-1.5 text-center">
      <h2 className="text-2xl font-black uppercase tracking-tighter">{heading}</h2>
      <p className="text-[11px] font-bold uppercase tracking-widest">{subheading}</p>
    </div>
  );

  const termsLine = (
    <p className="text-center text-[11px] font-normal leading-snug text-black">
      By continuing you agree to the{' '}
      <Link to="/terms" className="underline underline-offset-4 text-black">zarketplace terms</Link>.
    </p>
  );

  const panel = (() => {
    if (mode === 'phone') {
      return (
        <div className="flex flex-col gap-4 overflow-y-auto px-8 pt-8 pb-6">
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
                  className="border border-black/15 px-5 py-3 text-center text-[11px] font-black uppercase tracking-[0.2em] text-black transition-colors hover:border-black"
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
          className="flex flex-col gap-4 overflow-y-auto px-8 pt-8 pb-6"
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
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor="details-email" className="text-[11px] font-black uppercase tracking-widest">Email</label>
              <span className="text-[10px] font-bold uppercase tracking-widest text-black/40">Optional</span>
            </div>
            <div className="flex items-center border-b border-black/10 transition-colors focus-within:border-black">
              <Mail className="mr-3 h-4 w-4 text-black" aria-hidden="true" />
              <input
                id="details-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="min-w-0 flex-1 py-2.5 text-sm font-bold focus:outline-none placeholder:font-normal placeholder:text-black/40"
              />
            </div>
            <p className="text-[11px] font-normal leading-snug text-black/60">
              Order updates go to your phone either way. An email is how we
              reach you about an offer on something you send us.
            </p>
          </div>
          {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="mt-1 flex w-full items-center justify-center gap-3 bg-black py-3.5 text-xs font-black uppercase tracking-[0.4em] text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Saving" /> : 'Finish'}
          </button>
          {termsLine}
        </form>
      );
    }

    return (
      <form onSubmit={handlePasswordSubmit} className="flex flex-col gap-4 overflow-y-auto px-8 pt-8 pb-6">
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
          className="mt-1 flex w-full items-center justify-center gap-3 bg-black py-3.5 text-xs font-black uppercase tracking-[0.4em] text-white hover:bg-zinc-800 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Working" /> : mode === 'forgot' ? 'Send reset link' : 'Sign in'}
        </button>

        {mode === 'forgot' ? (
          <button
            type="button"
            onClick={() => switchMode('password')}
            className="text-center text-[11px] font-bold uppercase tracking-widest text-black underline transition-colors hover:text-black/70"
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
            className="text-center text-[11px] font-bold uppercase tracking-widest text-black underline transition-colors hover:text-black/70"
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
          <motion.div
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
              className="absolute right-4 top-4 z-10 text-black transition-colors hover:text-black/60"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
            {panel}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(content, document.body);
}
