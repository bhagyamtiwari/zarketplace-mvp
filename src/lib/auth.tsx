// Auth context + hook backed by Supabase Auth: phone OTP and email+password.
// No Google, no magic link. See docs/AUTH.md for the full flow.
//
// Usage:
//   - Wrap <App /> with <AuthProvider>.
//   - In components: `const { user, profile, signInWithPassword, signOut, loading } = useAuth();`
//   - To gate a page: redirect to "/" or open the AuthModal when `!user`.
//
// Flows:
//   - Phone:    sendPhoneOtp(phone) -> SMS -> verifyPhoneOtp(phone, code).
//               Supabase finds the account by auth.users.phone, so the
//               20261208000001 backfill is what keeps an existing customer
//               landing on their own profile instead of a new one. A number
//               with no account gets one, and handle_new_user makes the
//               profile row.
//   - Link:     a signed-in email user calls startPhoneLink(phone) then
//               confirmPhoneLink(phone, code) to put their number on their
//               own account, which is how anyone the backfill skipped gets
//               phone login.
//   - Sign in:  signInWithPassword(email, password).
//   - Sign up:  signUpWithPassword(email, password). If Supabase's "Confirm
//               email" setting is ON, the user must click the emailed link
//               (-> /auth/callback) before a session exists; otherwise they're
//               logged in immediately. Either way a profile row is auto-created
//               by the on_auth_user_created trigger in Postgres.
//   - Reset:    sendPasswordReset(email) mails a link to /reset-password, where
//               updatePassword(newPassword) sets the new password.

import * as React from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { log } from './log';
import { identifyUser, resetAnalytics } from './analytics';
import { getCaptchaToken } from './captcha';
import { describeAuthError, otpFailure } from './authErrors';
import { toE164 } from './phone';
import { blockedReason, clearSends, recordSend } from './otpThrottle';

const alog = log('auth');

// E.164: leading +, country code, up to 15 digits total. Mirrors the
// profiles_phone_e164 CHECK constraint in the database.
export const E164_RE = /^\+[1-9]\d{7,14}$/;

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  is_admin: boolean;
  default_address: Record<string, string> | null;
  default_upi_vpa: string | null;
  // Payout details, collected at first sale rather than at listing time.
  // payout_locked_at is set the moment they are submitted; from then on UPI
  // and Instagram are frozen.
  instagram: string | null;
  pickup_address: Record<string, string> | null;
  payout_locked_at: string | null;
}

/**
 * What every phone step returns. `restart` means the number itself was the
 * problem, so the form should go back to the number field; `retryAfter` is a
 * wait the server asked for, in seconds, which the resend cooldown honours.
 */
export interface OtpResult {
  error: string | null;
  restart?: boolean;
  retryAfter?: number;
}

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  emailVerified: boolean;
  signInWithPassword: (email: string, password: string) => Promise<{ error: string | null }>;
  signUpWithPassword: (
    email: string,
    password: string,
    phone: string,
    firstName: string,
    lastName: string,
  ) => Promise<{ error: string | null; needsConfirmation: boolean }>;
  resendVerification: () => Promise<{ error: string | null }>;
  /** Sends a login code by SMS. `phone` may be in any shape a person types. */
  sendPhoneOtp: (phone: string) => Promise<OtpResult>;
  /** Exchanges the 6-digit code for a session. */
  verifyPhoneOtp: (phone: string, token: string) => Promise<OtpResult>;
  /** Signed in already: sends a code to put this number on the account. */
  startPhoneLink: (phone: string) => Promise<OtpResult>;
  /** Signed in already: confirms the code and links the number. */
  confirmPhoneLink: (phone: string, token: string) => Promise<OtpResult>;
  sendPasswordReset: (email: string) => Promise<{ error: string | null }>;
  updatePassword: (password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = React.useState<Session | null>(null);
  const [profile, setProfile] = React.useState<Profile | null>(null);
  const [loading, setLoading] = React.useState(true);

  const loadProfile = React.useCallback(async (userId: string) => {
    const t = alog.time(`loadProfile ${userId}`);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      t.end({ found: !!data, error });
      setProfile((data as Profile | null) ?? null);
    } catch (err) {
      alog.error('loadProfile THREW', err);
    }
  }, []);

  React.useEffect(() => {
    let mounted = true;
    alog('AuthProvider mounted, calling getSession()');

    // Race getSession against a 4s timeout so the UI never blocks indefinitely
    // when supabase-js can't reach the auth endpoint or a browser extension
    // (SES lockdown, etc.) stalls the underlying lock.
    const sessionPromise = supabase.auth.getSession();
    const timeoutPromise = new Promise<{ timedOut: true }>((resolve) =>
      setTimeout(() => resolve({ timedOut: true }), 4000),
    );
    Promise.race([sessionPromise, timeoutPromise]).then(async (result) => {
      if (!mounted) return;
      if ('timedOut' in result) {
        alog.warn('getSession timeout - proceeding as anon');
        setLoading(false);
        return;
      }
      const { data, error } = result;
      alog('getSession returned', { hasSession: !!data.session, userId: data.session?.user?.id, error });
      setSession(data.session);
      if (data.session?.user) await loadProfile(data.session.user.id);
      setLoading(false);
    }).catch((err) => {
      alog.error('getSession THREW', err);
      if (mounted) setLoading(false);
    });

    // Track the user id we last loaded a profile for. supabase-js fires
    // onAuthStateChange for every silent token refresh (~hourly) and for
    // window focus events; reloading the profile every time hammers the DB
    // for no benefit. We only refetch when the user identity actually
    // changes (sign-in, sign-out, user-updated).
    let lastLoadedUserId: string | null = null;

    const { data: sub } = supabase.auth.onAuthStateChange(async (event, newSession) => {
      alog('onAuthStateChange', event, { userId: newSession?.user?.id });
      setSession(newSession);

      const newUserId = newSession?.user?.id ?? null;
      if (!newUserId) {
        setProfile(null);
        lastLoadedUserId = null;
        resetAnalytics();
        return;
      }

      const identityChanged = newUserId !== lastLoadedUserId;
      // Tie analytics to the user so a funnel can follow one person across
      // sessions. No-op unless analytics is enabled and consented.
      if (identityChanged) identifyUser(newUserId, newSession?.user?.email ?? null);
      const userMutated = event === 'USER_UPDATED';
      if (identityChanged || userMutated) {
        await loadProfile(newUserId);
        lastLoadedUserId = newUserId;
      } else {
        alog('skipping loadProfile (no identity change)', { event });
      }
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signInWithPassword = React.useCallback(async (email: string, password: string) => {
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) return { error: 'Please enter your email.' };
    if (!password) return { error: 'Please enter your password.' };
    alog('signInWithPassword called', { email: trimmed });
    // Supabase's CAPTCHA setting is project-wide: with it on, a password
    // sign-in without a token is rejected too.
    let captchaToken: string | undefined;
    try {
      captchaToken = await getCaptchaToken();
    } catch (err) {
      return { error: describeAuthError(err, 'password').message };
    }
    const { error } = await supabase.auth.signInWithPassword({
      email: trimmed,
      password,
      options: { captchaToken },
    });
    if (error) alog.warn('signInWithPassword error', error.message);
    else alog('signInWithPassword success');
    return { error: error ? describeAuthError(error, 'password').message : null };
  }, []);

  const signUpWithPassword = React.useCallback(async (email: string, password: string, phone: string, firstName: string, lastName: string) => {
    const trimmed = email.trim().toLowerCase();
    const first = firstName.trim().replace(/\s+/g, ' ');
    const last = lastName.trim().replace(/\s+/g, ' ');
    if (!first || !last) return { error: 'Please enter your first name and surname.', needsConfirmation: false };
    if (!trimmed) return { error: 'Please enter your email.', needsConfirmation: false };
    if (!password || password.length < 10)
      return { error: 'Password must be at least 10 characters.', needsConfirmation: false };
    if (!E164_RE.test(phone))
      return { error: 'Enter a valid phone number.', needsConfirmation: false };
    alog('signUpWithPassword called', { email: trimmed });
    // The phone rides in user metadata rather than supabase.auth.signUp's own
    // `phone` field: that one starts a phone-auth flow and wants to send an
    // SMS, which we cannot do until DLT clears. The handle_new_user trigger
    // copies it onto the profile. Deliberately not a second auth factor yet -
    // this is data capture so a later updateUser({ phone }) linking step has
    // something to link. full_name is copied onto the profile the same way;
    // first_name stays in the metadata so a greeting never has to guess where
    // a first name ends.
    let captchaToken: string | undefined;
    try {
      captchaToken = await getCaptchaToken();
    } catch (err) {
      return { error: describeAuthError(err, 'password').message, needsConfirmation: false };
    }
    const { data, error } = await supabase.auth.signUp({
      email: trimmed,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        data: { phone, first_name: first, last_name: last, full_name: `${first} ${last}` },
        captchaToken,
      },
    });
    if (error) {
      alog.warn('signUpWithPassword error', error.message);
      return { error: describeAuthError(error, 'password').message, needsConfirmation: false };
    }
    // If email confirmations are ON, session is null until the user clicks the link.
    const needsConfirmation = !data.session;
    alog('signUpWithPassword success', { needsConfirmation });
    return { error: null, needsConfirmation };
  }, []);

  const resendVerification = React.useCallback(async () => {
    const email = session?.user?.email;
    if (!email) return { error: 'Not signed in.' };
    alog('resendVerification called', { email });
    let captchaToken: string | undefined;
    try {
      captchaToken = await getCaptchaToken();
    } catch (err) {
      return { error: describeAuthError(err, 'password').message };
    }
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback`, captchaToken },
    });
    if (error) alog.warn('resendVerification error', error.message);
    return { error: error ? describeAuthError(error, 'password').message : null };
  }, [session]);

  // ---- Phone OTP ------------------------------------------------------
  //
  // The SMS body is fixed by DLT registration and lives in the send-sms edge
  // function, which the Send SMS hook calls. Nothing here chooses wording.

  const sendPhoneOtp = React.useCallback(async (phone: string) => {
    const e164 = toE164(phone);
    if (!e164) return { error: 'Enter a 10-digit Indian mobile number.', restart: true };

    // Courtesy brake before anything is spent. The server-side SMS limits in
    // the Supabase dashboard are the real ceiling.
    const blocked = blockedReason(e164);
    if (blocked) return { error: blocked };

    alog('sendPhoneOtp called', { phone: e164 });
    let captchaToken: string | undefined;
    try {
      captchaToken = await getCaptchaToken();
    } catch (err) {
      return otpFailure(err, 'send');
    }

    const { error } = await supabase.auth.signInWithOtp({
      phone: e164,
      options: { captchaToken },
    });
    if (error) {
      alog.warn('sendPhoneOtp error', { code: error.code, message: error.message });
      return otpFailure(error, 'send');
    }
    // Only counted once the request actually went out, so a CAPTCHA failure
    // or a rejected number does not eat someone's allowance.
    recordSend(e164);
    alog('sendPhoneOtp success');
    return { error: null };
  }, []);

  const verifyPhoneOtp = React.useCallback(async (phone: string, token: string) => {
    const e164 = toE164(phone);
    if (!e164) return { error: 'Enter a 10-digit Indian mobile number.', restart: true };
    const code = token.replace(/\D/g, '');
    if (code.length !== 6) return { error: 'Enter the 6-digit code from the SMS.' };

    alog('verifyPhoneOtp called', { phone: e164 });
    const { data, error } = await supabase.auth.verifyOtp({ phone: e164, token: code, type: 'sms' });
    if (error) {
      alog.warn('verifyPhoneOtp error', { code: error.code, message: error.message });
      return otpFailure(error, 'verify');
    }
    // onAuthStateChange sets the session and loads the profile; nothing to do
    // here but clear the send allowance now the number is proven.
    clearSends(e164);
    alog('verifyPhoneOtp success', { userId: data.user?.id });
    return { error: null };
  }, []);

  // ---- Linking a number to an account that already exists -------------
  //
  // For the accounts the backfill could not place: two profiles sharing one
  // number, and anyone who signed up without one. The user signs in by email
  // as usual, then proves the number here. Supabase calls this a phone
  // change, and it sends its OTP through the same hook, so the SMS is
  // identical to a login code.

  const startPhoneLink = React.useCallback(async (phone: string) => {
    const e164 = toE164(phone);
    if (!e164) return { error: 'Enter a 10-digit Indian mobile number.', restart: true };
    const blocked = blockedReason(e164);
    if (blocked) return { error: blocked };

    alog('startPhoneLink called', { phone: e164 });
    // updateUser takes no captchaToken: it is an authenticated call, and the
    // session is already the proof that a human got this far.
    const { error } = await supabase.auth.updateUser({ phone: e164 });
    if (error) {
      alog.warn('startPhoneLink error', { code: error.code, message: error.message });
      return otpFailure(error, 'link');
    }
    recordSend(e164);
    return { error: null };
  }, []);

  const confirmPhoneLink = React.useCallback(async (phone: string, token: string) => {
    const e164 = toE164(phone);
    if (!e164) return { error: 'Enter a 10-digit Indian mobile number.', restart: true };
    const code = token.replace(/\D/g, '');
    if (code.length !== 6) return { error: 'Enter the 6-digit code from the SMS.' };

    alog('confirmPhoneLink called', { phone: e164 });
    const { error } = await supabase.auth.verifyOtp({ phone: e164, token: code, type: 'phone_change' });
    if (error) {
      alog.warn('confirmPhoneLink error', { code: error.code, message: error.message });
      return otpFailure(error, 'verify');
    }
    clearSends(e164);
    // auth.users.phone is now set, which is what phone login looks up. The
    // profile column is the app's own copy and is kept in step so the rest of
    // the site (payouts, pickups, order contact) sees the verified number.
    const { data: userData } = await supabase.auth.getUser();
    if (userData?.user) {
      const { error: profileErr } = await supabase
        .from('profiles')
        .update({ phone: e164 })
        .eq('id', userData.user.id);
      if (profileErr) alog.warn('profile phone update failed', profileErr.message);
    }
    return { error: null };
  }, []);

  const sendPasswordReset = React.useCallback(async (email: string) => {
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) return { error: 'Please enter your email.' };
    alog('sendPasswordReset called', { email: trimmed });
    let captchaToken: string | undefined;
    try {
      captchaToken = await getCaptchaToken();
    } catch (err) {
      return { error: describeAuthError(err, 'password').message };
    }
    const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
      redirectTo: `${window.location.origin}/reset-password`,
      captchaToken,
    });
    if (error) alog.warn('sendPasswordReset error', error.message);
    return { error: error ? describeAuthError(error, 'password').message : null };
  }, []);

  const updatePassword = React.useCallback(async (password: string) => {
    if (!password || password.length < 10)
      return { error: 'Password must be at least 10 characters.' };
    alog('updatePassword called');
    const { error } = await supabase.auth.updateUser({ password });
    if (error) alog.warn('updatePassword error', error.message);
    return { error: error?.message ?? null };
  }, []);

  const signOut = React.useCallback(async () => {
    alog('signOut called');
    // Clear local state first so the UI updates immediately even if the
    // network call to Supabase is slow.
    setSession(null);
    setProfile(null);
    resetAnalytics();
    try { await supabase.auth.signOut(); } catch (err) { alog.warn('signOut error', err); }
  }, []);

  const refreshProfile = React.useCallback(async () => {
    if (session?.user) await loadProfile(session.user.id);
  }, [session, loadProfile]);

  const user = session?.user ?? null;
  const emailVerified = !!user?.email_confirmed_at;

  const value: AuthContextValue = {
    user,
    session,
    profile,
    loading,
    emailVerified,
    signInWithPassword,
    signUpWithPassword,
    resendVerification,
    sendPhoneOtp,
    verifyPhoneOtp,
    startPhoneLink,
    confirmPhoneLink,
    sendPasswordReset,
    updatePassword,
    signOut,
    refreshProfile,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/**
 * The name to greet someone by. The first name given at sign-up, while the
 * profile's name still begins with it (so "Mary Ann" stays whole); once the
 * name is changed on the Profile tab, the first word of the new one. Null
 * when we have neither, and the caller falls back to wording without a name.
 */
export function useFirstName(): string | null {
  const { user, profile } = useAuth();
  const meta = (user?.user_metadata?.first_name as string | undefined)?.trim() || null;
  const full = profile?.full_name?.trim() || null;
  if (meta && (!full || full.toLowerCase().startsWith(meta.toLowerCase()))) return meta;
  return full ? full.split(/\s+/)[0] : meta;
}
