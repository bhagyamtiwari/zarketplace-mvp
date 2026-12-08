// Phone OTP first, email + password second. No Google, no magic link.
//  - Phone tab (the default): mobile number, then the 6-digit code. One flow
//    for signing in and for signing up, because Supabase cannot tell us
//    whether a number has an account until the code is verified.
//  - Sign-in tab: email + password.
//  - Sign-up tab: first name + surname, email, phone, password, confirm
//    password. All required.
// Passwords must be 10+ chars with a letter AND a digit.
//
// The "complete" step exists because a phone-first account arrives with
// nothing but a number: no name, no email. listings.seller_email is NOT NULL
// and every vendor email goes to it, so an account with no email cannot sell
// and cannot be written to. The step collects both before the modal closes.
// profiles.email is the column that gets it; auth.users.email stays empty,
// because updateUser({ email }) would only set it after a confirmation click
// and we would be back to an account that cannot sell in the meantime. The
// places that need an address read `user.email ?? profile?.email`.
//
// Signup behavior is driven by Supabase's "Confirm email" project setting:
//   - When ON  : signup creates the account but does not return a session.
//                The user MUST click the verification link in their email
//                before they can sign in. We show that instruction here.
//   - When OFF : signup returns a session and we log the user in immediately;
//                a verification link is still emailed for the badge.
// We detect which mode is active via the `needsConfirmation` flag returned
// from `signUpWithPassword` and branch the UX accordingly.

import * as React from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Mail, X, Loader2, Lock, Phone } from 'lucide-react';
import { useAuth, E164_RE } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { PhoneOtpForm } from './PhoneOtpForm';
import { log } from '../lib/log';

const mlog = log('authmodal');

// Standard, pragmatic email regex.
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
// 10+ chars, at least one letter AND one digit.
const PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*\d).{10,}$/;

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  message?: string;
  redirectTo?: string;
  onSuccess?: () => void;
  /** Sign in only, no account creation: the admin portal's gate. */
  signInOnly?: boolean;
}

type Mode = 'phone' | 'signin' | 'signup' | 'forgot' | 'complete';

export function AuthModal({ open, onClose, message, redirectTo, onSuccess, signInOnly = false }: AuthModalProps) {
  const { signInWithPassword, signUpWithPassword, sendPasswordReset, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const succeed = React.useCallback(() => {
    onClose();
    if (onSuccess) onSuccess();
    if (redirectTo) navigate(redirectTo);
  }, [onClose, onSuccess, redirectTo, navigate]);

  // Phone is the default way in. The admin gate opens on email instead: the
  // numbers on admin accounts are the ones the backfill had to skip, so
  // offering a phone field there would be offering a dead end.
  const [mode, setMode] = React.useState<Mode>(signInOnly ? 'signin' : 'phone');
  const [firstName, setFirstName] = React.useState('');
  const [lastName, setLastName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  // Phone is required to create an account. There is no OTP and no SMS yet -
  // DLT approval is still pending - but linking a number to an account after
  // the fact means chasing that user individually, so we capture it now and
  // switch the login method later.
  const [dialCode, setDialCode] = React.useState('+91');
  const [phoneDigits, setPhoneDigits] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  // After a phone code is verified: a returning customer is done, a brand new
  // number still owes us a name and an email.
  const afterPhoneVerify = React.useCallback(async () => {
    try {
      const { data } = await supabase.auth.getUser();
      const authEmail = data.user?.email ?? null;
      if (authEmail) { succeed(); return; }
      // No email on the sign-in record. The profile may still carry one, for
      // a phone-first account that has been through this step before.
      const { data: row } = await supabase
        .from('profiles')
        .select('email, full_name')
        .eq('id', data.user?.id ?? '')
        .maybeSingle();
      if (row?.email) { succeed(); return; }
      mlog('phone login needs account completion');
      setMode('complete');
    } catch (err) {
      // Signed in either way; a failure to read the profile should not strand
      // them on the modal.
      mlog.warn('could not check account completeness', err);
      succeed();
    }
  }, [succeed]);

  const saveCompletion = React.useCallback(async () => {
    const first = firstName.trim().replace(/\s+/g, ' ');
    const last = lastName.trim().replace(/\s+/g, ' ');
    const trimmedEmail = email.trim().toLowerCase();
    if (!first || !last) { setError('Enter your first name and surname.'); return; }
    if (!EMAIL_RE.test(trimmedEmail)) { setError('Enter a valid email address.'); return; }
    setLoading(true);
    setError(null);
    try {
      const { data } = await supabase.auth.getUser();
      const id = data.user?.id;
      if (!id) { setError('Your session expired. Please sign in again.'); return; }
      const { error: err } = await supabase
        .from('profiles')
        .update({ email: trimmedEmail, full_name: `${first} ${last}` })
        .eq('id', id);
      if (err) {
        // A unique violation here means the email is on another account.
        mlog.warn('completion save failed', err);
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

  React.useEffect(() => {
    if (!open) {
      setFirstName('');
      setLastName('');
      setEmail('');
      setPassword('');
      setConfirmPassword('');
      setDialCode('+91');
      setPhoneDigits('');
      setError(null);
      setNotice(null);
      setLoading(false);
      // Reopens on the phone tab, which is the shortest way in for almost
      // everyone. Switching to Sign in after a successful signup is handled
      // separately and deliberately.
      setMode(signInOnly ? 'signin' : 'phone');
    }
  }, [open, signInOnly]);

  const emailValid = EMAIL_RE.test(email);
  const passwordValid = mode === 'forgot' ? true : PASSWORD_RE.test(password);
  const confirmValid = mode === 'signup' ? password === confirmPassword : true;
  const e164 = `${dialCode}${phoneDigits}`;
  const phoneValid = mode === 'signup' ? E164_RE.test(e164) : true;
  const namesValid = mode === 'signup' ? firstName.trim().length > 0 && lastName.trim().length > 0 : true;
  const canSubmit =
    mode === 'forgot'
      ? emailValid
      : emailValid && passwordValid && confirmValid && phoneValid && namesValid
        && (mode === 'signin' || confirmPassword.length > 0);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (mode === 'signup' && !namesValid) { setError('Enter your first name and surname.'); return; }
    if (!emailValid) { setError('Enter a valid email address.'); return; }
    if (mode !== 'forgot' && !passwordValid) { setError('Password must be 10+ characters and include a letter and a digit.'); return; }
    if (mode === 'signup' && !confirmValid) { setError('Passwords do not match.'); return; }
    if (mode === 'signup' && !phoneValid) { setError('Enter a valid phone number with its country code.'); return; }

    setLoading(true);
    try {
      if (mode === 'forgot') {
        const t = mlog.time('sendPasswordReset');
        const { error: err } = await sendPasswordReset(email);
        t.end({ error: err });
        if (err) setError(err);
        else setNotice(`If an account exists for ${email}, a password reset link is on its way. Check your inbox.`);
      } else if (mode === 'signin') {
        const t = mlog.time('signInWithPassword');
        const { error: err } = await signInWithPassword(email, password);
        t.end({ error: err });
        if (err) setError(err);
        else succeed();
      } else {
        const t = mlog.time('signUpWithPassword');
        const { error: err, needsConfirmation } = await signUpWithPassword(email, password, e164, firstName, lastName);
        t.end({ error: err, needsConfirmation });
        if (err) { setError(err); return; }
        if (needsConfirmation) {
          setMode('signin');
          setNotice(`Account created. We sent a verification link to ${email}. Click the link in your inbox, then sign in here.`);
        } else {
          succeed();
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const headingBlock = (
    <div className="flex flex-col items-center gap-1.5 text-center">
      <h2 className="text-2xl font-black uppercase tracking-tighter">
        {mode === 'signup'
          ? 'Create free account'
          : mode === 'forgot'
            ? 'Reset Password'
            : mode === 'complete'
              ? 'Almost there'
              : 'Sign In'}
      </h2>
      {/* No line under the heading on sign-up: the heading says it. */}
      {(message || mode !== 'signup') && (
        <p className="text-[11px] font-bold uppercase tracking-widest">
          {mode === 'complete'
            ? 'We need a name and an email for your account'
            : (message ?? (mode === 'forgot'
                ? "Enter your email and we'll send you a reset link."
                : mode === 'phone'
                  ? 'We will text you a code'
                  : 'Sign in with your email and password'))}
        </p>
      )}
    </div>
  );

  // Three ways in, so three tabs. Phone first: it is one field and one code,
  // and it is the only one that needs no password.
  const tabsBlock = mode === 'forgot' || mode === 'complete' || signInOnly ? null : (
    <div className="grid grid-cols-3 gap-0 border border-black/10">
      {([
        ['phone', 'Mobile'],
        ['signin', 'Email'],
        ['signup', 'New account'],
      ] as [Mode, string][]).map(([m, label]) => (
        <button
          key={m}
          type="button"
          onClick={() => switchMode(m)}
          className={`px-2 py-2.5 text-[10px] font-black uppercase tracking-wider leading-tight transition-colors ${
            mode === m ? 'bg-black text-white' : 'bg-white text-black hover:bg-black/5'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );

  const content = (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="bg-white w-full max-w-md relative flex flex-col max-h-[calc(100dvh-2rem)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sits on the panel, not inside the scroll area, so it is reachable
                at any window height. */}
            <button
              onClick={onClose}
              className="absolute top-4 right-4 z-10 text-black hover:text-black/60 transition-colors"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>

            {/* Three panels, not one form with branches: PhoneOtpForm has its
                own <form>, and a form inside a form is invalid HTML. */}
            {mode === 'phone' ? (
              <div className="flex flex-col gap-4 overflow-y-auto px-8 pt-8 pb-6">
                {headingBlock}
                {tabsBlock}
                <PhoneOtpForm
                  mode="login"
                  onDone={() => { void afterPhoneVerify(); }}
                  footer={
                    <p className="text-center text-[11px] font-normal leading-snug text-black">
                      By continuing you agree to the{' '}
                      <Link to="/terms" className="underline underline-offset-4 text-black">zarketplace terms</Link>.
                    </p>
                  }
                />
              </div>
            ) : mode === 'complete' ? (
              <form
                onSubmit={(e) => { e.preventDefault(); void saveCompletion(); }}
                className="flex flex-col gap-4 overflow-y-auto px-8 pt-8 pb-6"
              >
                {headingBlock}
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor="complete-first" className="text-[11px] font-black uppercase tracking-widest">First name</label>
                    <div className="flex items-center border-b border-black/10 focus-within:border-black transition-colors">
                      <input
                        id="complete-first"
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
                    <label htmlFor="complete-last" className="text-[11px] font-black uppercase tracking-widest">Surname</label>
                    <div className="flex items-center border-b border-black/10 focus-within:border-black transition-colors">
                      <input
                        id="complete-last"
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
                  <label htmlFor="complete-email" className="text-[11px] font-black uppercase tracking-widest">Email</label>
                  <div className="flex items-center border-b border-black/10 focus-within:border-black transition-colors">
                    <Mail className="mr-3 h-4 w-4 text-black" aria-hidden="true" />
                    <input
                      id="complete-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      autoComplete="email"
                      className="min-w-0 flex-1 py-2.5 text-sm font-bold focus:outline-none placeholder:font-normal placeholder:text-black/40"
                    />
                  </div>
                  <p className="text-[11px] font-normal leading-snug text-black/60">
                    Order updates and payout messages go here. We do not post or share it.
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
              </form>
            ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4 overflow-y-auto px-8 pt-8 pb-6">
              {headingBlock}

              {tabsBlock}

              {mode === 'signup' && (
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor="signup-first" className="text-[11px] font-black uppercase tracking-widest">First name</label>
                    <div className="flex items-center border-b border-black/10 focus-within:border-black transition-colors">
                      <input
                        id="signup-first"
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
                    <label htmlFor="signup-last" className="text-[11px] font-black uppercase tracking-widest">Surname</label>
                    <div className="flex items-center border-b border-black/10 focus-within:border-black transition-colors">
                      <input
                        id="signup-last"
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
              )}

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-black uppercase tracking-widest">Email</label>
                <div className="flex items-center border-b border-black/10 focus-within:border-black transition-colors">
                  <Mail className="h-4 w-4 text-black mr-3" />
                  <input
                    type="email"
                    autoFocus={mode !== 'signup'}
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete={mode === 'signin' ? 'username' : 'email'}
                    // Kept as type=email now that phone sign-in has a tab of
                    // its own: the field only ever takes an address.
                    className="flex-1 py-2.5 text-sm font-bold focus:outline-none placeholder:font-normal placeholder:text-black/40"
                  />
                </div>
                {email && !emailValid && (
                  <p className="text-xs font-semibold text-red-600">
                    {mode === 'signin' && /^[+\d][\d\s-]{6,}$/.test(email.trim())
                      ? 'That looks like a mobile number. Use the Mobile tab to sign in with it.'
                      : 'Enter a valid email.'}
                  </p>
                )}
              </div>

              {mode === 'signup' && (
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-black uppercase tracking-widest">Phone</label>
                  <div className="flex items-center border-b border-black/10 focus-within:border-black transition-colors">
                    <Phone className="h-4 w-4 text-black mr-3" />
                    {/* Country code is its own field so a non-Indian number is
                        still possible, but +91 is the answer for this market
                        and nobody should have to pick it. */}
                    <input
                      type="tel"
                      required
                      value={dialCode}
                      onChange={(e) => {
                        const v = e.target.value.replace(/[^\d+]/g, '');
                        setDialCode(v.startsWith('+') ? v.slice(0, 4) : `+${v}`.slice(0, 4));
                      }}
                      aria-label="Country code"
                      className="w-14 py-2.5 text-sm font-bold focus:outline-none tracking-wider"
                    />
                    <input
                      type="tel"
                      required
                      inputMode="numeric"
                      value={phoneDigits}
                      onChange={(e) => setPhoneDigits(e.target.value.replace(/\D/g, '').slice(0, 14))}
                      placeholder="98765 43210"
                      autoComplete="tel-national"
                      className="flex-1 py-2.5 text-sm font-bold focus:outline-none tracking-wider placeholder:font-normal placeholder:text-black/40"
                    />
                  </div>
                  {phoneDigits && !phoneValid && (
                    <p className="text-xs font-semibold text-red-600">Enter a valid phone number.</p>
                  )}
                </div>
              )}

              {mode !== 'forgot' && (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-black uppercase tracking-widest">Password</label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-[11px] font-bold uppercase tracking-widest text-black hover:text-black/70 underline transition-colors"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="flex items-center border-b border-black/10 focus-within:border-black transition-colors">
                    <Lock className="h-4 w-4 text-black mr-3" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'signup' ? 'At least 10 characters, a letter and a digit' : '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022'}
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      className="flex-1 py-2.5 text-sm font-bold focus:outline-none placeholder:font-normal placeholder:text-black/40"
                    />
                  </div>
                  {mode === 'signup' && password && !passwordValid && (
                    <p className="text-xs font-semibold text-red-600">
                      10+ chars with a letter and a digit.
                    </p>
                  )}
                </div>
              )}

              {mode === 'signup' && (
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-black uppercase tracking-widest">Confirm Password</label>
                  <div className="flex items-center border-b border-black/10 focus-within:border-black transition-colors">
                    <Lock className="h-4 w-4 text-black mr-3" />
                    <input
                      type="password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Retype password"
                      autoComplete="new-password"
                      className="flex-1 py-2.5 text-sm font-bold focus:outline-none placeholder:font-normal placeholder:text-black/40"
                    />
                  </div>
                  {confirmPassword && !confirmValid && (
                    <p className="text-xs font-semibold text-red-600">Passwords do not match.</p>
                  )}
                </div>
              )}

              {error && (
                <p className="text-sm font-semibold text-red-600">{error}</p>
              )}
              {notice && (
                <p className="text-sm font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 p-3 leading-relaxed">
                  {notice}
                </p>
              )}

              <button
                type="submit"
                disabled={loading || !canSubmit}
                className="mt-1 w-full bg-black py-3.5 text-xs font-black uppercase tracking-[0.4em] text-white hover:bg-zinc-800 disabled:opacity-50 flex items-center justify-center gap-3"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === 'signup' ? 'Create free account' : mode === 'forgot' ? 'Send Reset Link' : 'Sign In'}
              </button>

              {mode === 'forgot' ? (
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="text-[11px] font-bold uppercase tracking-widest text-black hover:text-black/70 text-center underline transition-colors"
                >
                  Back to Sign In
                </button>
              ) : (
                <p className="text-center text-[11px] font-normal leading-snug text-black">
                  By continuing you agree to the{' '}
                  <Link to="/terms" className="underline underline-offset-4 text-black">zarketplace terms</Link>.
                </p>
              )}
            </form>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(content, document.body);
}
