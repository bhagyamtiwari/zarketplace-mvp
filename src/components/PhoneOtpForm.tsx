// Signing in: a number, then the code texted to it, both on one screen.
//
// One flow, not two. There is no "create account" anywhere, because from the
// outside there is no difference: you give your number, you type the code,
// and whether that found an account or made one is our problem, not yours.
// Supabase cannot even tell us which it was until the code is verified.
//
// The number stays on screen once the code is sent, with an Edit button
// beside it. A mistyped digit is the single most likely reason a code never
// arrives, and making someone navigate back a step to fix one is the kind of
// small cruelty that loses the sign-in entirely.
//
// Used twice, which is why it takes a mode:
//   - "login": not signed in. signInWithOtp, then verifyOtp type 'sms'.
//   - "link":  signed in already, putting a number on the account.
//              updateUser, then verifyOtp type 'phone_change'.
//
// Everything that costs money sits behind a disabled button: a CAPTCHA token
// is fetched before the request so a script never reaches the SMS hook, the
// button is dead while a request is in flight, and a resend waits a minute.
//
// The SMS wording is fixed by DLT registration and lives in the send-sms edge
// function. Nothing here chooses it, and nothing here should quote it: if the
// template changes, this copy must not go stale.

import * as React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Loader2, Phone, MessageSquare, Pencil } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { formatNational, sanitiseNationalInput, isValidIndianMobile, toE164, IN_DIAL_CODE } from '../lib/phone';
import { RESEND_COOLDOWN_SECONDS } from '../lib/otpThrottle';
import { log } from '../lib/log';
import { stepForward } from '../lib/motion';

const olog = log('phone-otp');

const CODE_LENGTH = 6;

interface PhoneOtpFormProps {
  mode?: 'login' | 'link';
  /** Called once a session exists ("login") or the number is linked ("link"). */
  onDone: () => void;
  /** Rendered under the buttons, e.g. the terms line. */
  footer?: React.ReactNode;
  autoFocus?: boolean;
  /** Prefills the number field, e.g. with the unverified one on file. */
  initialDigits?: string;
}

export function PhoneOtpForm({
  mode = 'login',
  onDone,
  footer,
  autoFocus = true,
  initialDigits = '',
}: PhoneOtpFormProps) {
  const { sendPhoneOtp, verifyPhoneOtp, startPhoneLink, confirmPhoneLink } = useAuth();

  const send = mode === 'link' ? startPhoneLink : sendPhoneOtp;
  const verify = mode === 'link' ? confirmPhoneLink : verifyPhoneOtp;

  const [digits, setDigits] = React.useState(() => sanitiseNationalInput(initialDigits));
  const [code, setCode] = React.useState('');
  const [sent, setSent] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [verifying, setVerifying] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [cooldown, setCooldown] = React.useState(0);
  // Which number the cooldown belongs to. A minute's wait is there to stop a
  // second SMS to the same number; correcting a wrong number should not be
  // made to serve that sentence. The per-number and per-device ceilings in
  // otpThrottle still cap what a browser can spend either way.
  const [cooldownFor, setCooldownFor] = React.useState<string | null>(null);

  const phoneRef = React.useRef<HTMLInputElement>(null);
  const codeRef = React.useRef<HTMLInputElement>(null);
  // Guards the auto-submit so one code is never verified twice.
  const submittedCode = React.useRef<string | null>(null);

  const phoneValid = isValidIndianMobile(digits);
  const e164 = toE164(digits);
  const waiting = cooldown > 0 && cooldownFor === e164;
  const busy = sending || verifying;

  React.useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => setCooldown((c) => (c <= 1 ? 0 : c - 1)), 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  const doSend = React.useCallback(
    async (resend: boolean) => {
      if (!phoneValid || busy || waiting) return;
      setSending(true);
      setError(null);
      setNotice(null);
      try {
        const t = olog.time(resend ? 'resend' : 'send');
        const res = await send(digits);
        t.end({ error: res.error });
        if (res.error) {
          setError(res.error);
          // A number the server rejected: unlock it so it can be corrected.
          if (res.restart) { setSent(false); phoneRef.current?.focus(); }
          // Honour a wait the server asked for, so a retry does not walk
          // straight back into the same rate limit.
          if (res.retryAfter) { setCooldown(res.retryAfter); setCooldownFor(e164); }
          return;
        }
        submittedCode.current = null;
        setCode('');
        setSent(true);
        setCooldown(RESEND_COOLDOWN_SECONDS);
        setCooldownFor(e164);
        setNotice(resend ? 'A new code is on its way.' : null);
        window.setTimeout(() => codeRef.current?.focus(), 50);
      } finally {
        setSending(false);
      }
    },
    [phoneValid, busy, waiting, send, digits, e164],
  );

  const doVerify = React.useCallback(
    async (value: string) => {
      const candidate = value.replace(/\D/g, '');
      if (candidate.length !== CODE_LENGTH || verifying) return;
      if (submittedCode.current === candidate) return;
      submittedCode.current = candidate;
      setVerifying(true);
      setError(null);
      setNotice(null);
      try {
        const t = olog.time('verify');
        const res = await verify(digits, candidate);
        t.end({ error: res.error });
        if (res.error) {
          setError(res.error);
          if (res.restart) { setSent(false); phoneRef.current?.focus(); }
          // Let them try again: the same digits may be retyped after a fix.
          submittedCode.current = null;
          setCode('');
          if (!res.restart) codeRef.current?.focus();
          return;
        }
        onDone();
      } finally {
        setVerifying(false);
      }
    },
    [verifying, verify, digits, onDone],
  );

  const editNumber = () => {
    setSent(false);
    setCode('');
    setError(null);
    setNotice(null);
    submittedCode.current = null;
    window.setTimeout(() => phoneRef.current?.focus(), 20);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (sent) void doVerify(code);
        else void doSend(false);
      }}
      className="flex flex-col gap-6"
    >
      <div className="flex flex-col gap-1">
        <label htmlFor="otp-phone" className="text-[11px] font-black uppercase tracking-widest">
          Mobile number
        </label>
        <div className="flex items-center border-b border-black/10 transition-colors focus-within:border-black">
          <Phone className="mr-3 h-4 w-4 text-black" aria-hidden="true" />
          <span className="py-2.5 pr-2 text-sm font-bold tracking-wider">{IN_DIAL_CODE}</span>
          <input
            id="otp-phone"
            ref={phoneRef}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            autoFocus={autoFocus}
            required
            // Locked once the code is on its way, so the number the code was
            // sent to is still the number on screen.
            readOnly={sent}
            disabled={busy && !sent}
            value={formatNational(digits)}
            onChange={(e) => {
              setDigits(sanitiseNationalInput(e.target.value));
              setError(null);
            }}
            placeholder="98765 43210"
            aria-describedby="otp-phone-help"
            className={`min-w-0 flex-1 py-2.5 text-sm font-bold tracking-wider focus:outline-none placeholder:font-normal placeholder:text-black/40 disabled:opacity-60 ${
              sent ? 'cursor-default' : ''
            }`}
          />
          {sent && (
            <button
              type="button"
              onClick={editNumber}
              disabled={verifying}
              className="press flex items-center gap-1.5 py-2.5 pl-3 text-[11px] font-bold uppercase tracking-widest text-black underline transition-colors hover:text-black/70 disabled:opacity-50"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              Edit
            </button>
          )}
        </div>
        {!sent && (
          <p id="otp-phone-help" className="text-[11px] font-normal leading-relaxed text-black/60">
            We will text you a 6-digit code. Indian mobile numbers only.
          </p>
        )}
        {!sent && digits.length >= 10 && !phoneValid && (
          <p className="text-xs font-semibold text-red-600">
            That is not a valid Indian mobile number.
          </p>
        )}
      </div>

      <AnimatePresence initial={false}>
      {sent && (
        <motion.div
          key="code"
          {...stepForward}
          className="flex flex-col gap-1.5"
        >
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor="otp-code" className="text-[11px] font-black uppercase tracking-widest">
              Code
            </label>
            <button
              type="button"
              disabled={busy || waiting}
              onClick={() => void doSend(true)}
              className="press flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-black underline transition-colors hover:text-black/70 disabled:no-underline disabled:opacity-50"
            >
              {sending ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : null}
              {waiting ? `Resend in ${cooldown}s` : 'Resend'}
            </button>
          </div>
          <div className="flex items-center border-b border-black/10 transition-colors focus-within:border-black">
            <MessageSquare className="mr-3 h-4 w-4 text-black" aria-hidden="true" />
            <input
              id="otp-code"
              ref={codeRef}
              type="text"
              inputMode="numeric"
              // Lets iOS and Android offer the code straight from the SMS.
              autoComplete="one-time-code"
              maxLength={CODE_LENGTH}
              required
              disabled={verifying}
              value={code}
              onChange={(e) => {
                const next = e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH);
                setCode(next);
                setError(null);
                // Autofilled or fully typed: submit without making them press
                // a button they cannot see the point of.
                if (next.length === CODE_LENGTH) void doVerify(next);
              }}
              placeholder="123456"
              className="min-w-0 flex-1 py-2.5 text-lg font-bold tracking-[0.5em] focus:outline-none placeholder:text-base placeholder:font-normal placeholder:tracking-[0.3em] placeholder:text-black/30 disabled:opacity-60"
            />
          </div>
          <p className="text-[11px] font-normal leading-relaxed text-black/60">
            Sent to {IN_DIAL_CODE} {formatNational(digits)}. It can take a few seconds.
          </p>
        </motion.div>
      )}
      </AnimatePresence>

      {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
      {notice && !error && <p className="text-sm font-semibold text-emerald-700">{notice}</p>}

      {/* BrandKit: loading is a spinner plus a present-progressive label, and
          a button never changes size while loading. The label stays put and
          the spinner joins it; the button is full-width, so nothing moves. */}
      <button
        type="submit"
        disabled={busy || (sent ? code.length !== CODE_LENGTH : !phoneValid || waiting)}
        className="press-wide mt-2 flex w-full items-center justify-center gap-3 bg-black py-4 text-xs font-black uppercase tracking-[0.4em] text-white transition-colors hover:bg-zinc-800 disabled:opacity-50"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {busy
          ? (sending ? 'Sending' : 'Checking')
          : sent
            ? (mode === 'link' ? 'Verify and save' : 'Continue')
            : 'Send code'}
      </button>

      {footer}
    </form>
  );
}
