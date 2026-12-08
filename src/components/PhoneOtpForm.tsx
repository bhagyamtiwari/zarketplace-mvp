// The two-step phone login: number, then the code that arrives by SMS.
//
// Used twice, which is why it takes a mode rather than being two components:
//   - "login": not signed in. signInWithOtp, then verifyOtp type 'sms'.
//   - "link":  signed in by email, putting a number on the account. The same
//              two steps, but updateUser then verifyOtp type 'phone_change'.
//
// Everything that costs money is behind a disabled button. The send button is
// disabled while a request is in flight and for 30 seconds afterwards, the
// CAPTCHA token is fetched before the request so a bot never reaches the SMS
// hook, and a client-side ceiling (otpThrottle) stops a stuck finger running
// up a bill before the server-side limits notice.
//
// The SMS wording is fixed by DLT registration and lives in the send-sms edge
// function. Nothing on this screen can change it, and nothing here should
// quote it: if the template changes, this copy must not go stale.

import * as React from 'react';
import { Loader2, Phone, MessageSquare, ArrowLeft } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { formatNational, sanitiseNationalInput, isValidIndianMobile, toE164, IN_DIAL_CODE } from '../lib/phone';
import { RESEND_COOLDOWN_SECONDS } from '../lib/otpThrottle';
import { log } from '../lib/log';

const olog = log('phone-otp');

const CODE_LENGTH = 6;

interface PhoneOtpFormProps {
  mode?: 'login' | 'link';
  /** Called once a session exists ("login") or the number is linked ("link"). */
  onDone: () => void;
  /** Rendered under the code field, e.g. a link back to password sign-in. */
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

  const [step, setStep] = React.useState<'phone' | 'code'>('phone');
  const [digits, setDigits] = React.useState(() => sanitiseNationalInput(initialDigits));
  const [code, setCode] = React.useState('');
  const [sending, setSending] = React.useState(false);
  const [verifying, setVerifying] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [cooldown, setCooldown] = React.useState(0);

  const codeRef = React.useRef<HTMLInputElement>(null);
  // Guards the auto-submit so one code is never verified twice.
  const submittedCode = React.useRef<string | null>(null);

  const phoneValid = isValidIndianMobile(digits);
  const e164 = toE164(digits);

  // The resend countdown. One interval, cleared on unmount, so a closed modal
  // leaves no timer behind.
  React.useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => setCooldown((c) => (c <= 1 ? 0 : c - 1)), 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  const doSend = React.useCallback(
    async (resend: boolean) => {
      if (!phoneValid || sending || (resend && cooldown > 0)) return;
      setSending(true);
      setError(null);
      setNotice(null);
      try {
        const t = olog.time(resend ? 'resend' : 'send');
        const res = await send(digits);
        t.end({ error: res.error });
        if (res.error) {
          setError(res.error);
          // A number the server rejected: back to the field holding it.
          if (res.restart) setStep('phone');
          // Honour a server-stated wait even on a failed send, so a retry
          // does not walk straight into the same rate limit.
          if (res.retryAfter) setCooldown(res.retryAfter);
          return;
        }
        submittedCode.current = null;
        setCode('');
        setStep('code');
        setCooldown(RESEND_COOLDOWN_SECONDS);
        if (resend) setNotice('A new code is on its way.');
        // Focus the code field once it has rendered.
        window.setTimeout(() => codeRef.current?.focus(), 50);
      } finally {
        setSending(false);
      }
    },
    [phoneValid, sending, cooldown, send, digits],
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
          if (res.restart) setStep('phone');
          // Let them correct it: the same code may be retyped after a fix.
          submittedCode.current = null;
          setCode('');
          codeRef.current?.focus();
          return;
        }
        onDone();
      } finally {
        setVerifying(false);
      }
    },
    [verifying, verify, digits, onDone],
  );

  const busy = sending || verifying;

  if (step === 'phone') {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void doSend(false);
        }}
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="otp-phone" className="text-[11px] font-black uppercase tracking-widest">
            Mobile number
          </label>
          <div className="flex items-center border-b border-black/10 focus-within:border-black transition-colors">
            <Phone className="mr-3 h-4 w-4 text-black" aria-hidden="true" />
            <span className="py-2.5 pr-2 text-sm font-bold tracking-wider">{IN_DIAL_CODE}</span>
            <input
              id="otp-phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              autoFocus={autoFocus}
              required
              disabled={busy}
              value={formatNational(digits)}
              onChange={(e) => {
                setDigits(sanitiseNationalInput(e.target.value));
                setError(null);
              }}
              placeholder="98765 43210"
              aria-describedby="otp-phone-help"
              className="min-w-0 flex-1 py-2.5 text-sm font-bold tracking-wider focus:outline-none placeholder:font-normal placeholder:text-black/40 disabled:opacity-60"
            />
          </div>
          <p id="otp-phone-help" className="text-[11px] font-normal leading-snug text-black/60">
            We will text you a 6-digit code. Indian mobile numbers only.
          </p>
          {digits.length >= 10 && !phoneValid && (
            <p className="text-xs font-semibold text-red-600">
              That is not a valid Indian mobile number.
            </p>
          )}
        </div>

        {error && <p className="text-sm font-semibold text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={busy || !phoneValid}
          className="mt-1 flex w-full items-center justify-center gap-3 bg-black py-3.5 text-xs font-black uppercase tracking-[0.4em] text-white hover:bg-zinc-800 disabled:opacity-50"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Sending" /> : 'Send code'}
        </button>

        {footer}
      </form>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void doVerify(code);
      }}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <label htmlFor="otp-code" className="text-[11px] font-black uppercase tracking-widest">
          Enter the code
        </label>
        <div className="flex items-center border-b border-black/10 focus-within:border-black transition-colors">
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
              // Autofilled or fully typed: submit without making them press a
              // button they cannot see the point of.
              if (next.length === CODE_LENGTH) void doVerify(next);
            }}
            placeholder="123456"
            className="min-w-0 flex-1 py-2.5 text-lg font-bold tracking-[0.5em] focus:outline-none placeholder:text-base placeholder:font-normal placeholder:tracking-[0.3em] placeholder:text-black/30 disabled:opacity-60"
          />
        </div>
        <p className="text-[11px] font-normal leading-snug text-black/60">
          Sent to {IN_DIAL_CODE} {formatNational(digits)}.
        </p>
      </div>

      {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
      {notice && !error && <p className="text-sm font-semibold text-emerald-700">{notice}</p>}

      <button
        type="submit"
        disabled={verifying || code.length !== CODE_LENGTH}
        className="mt-1 flex w-full items-center justify-center gap-3 bg-black py-3.5 text-xs font-black uppercase tracking-[0.4em] text-white hover:bg-zinc-800 disabled:opacity-50"
      >
        {verifying ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-label="Checking" />
        ) : mode === 'link' ? (
          'Verify and save'
        ) : (
          'Sign in'
        )}
      </button>

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setStep('phone');
            setCode('');
            setError(null);
            setNotice(null);
            submittedCode.current = null;
          }}
          className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-black underline transition-colors hover:text-black/70 disabled:opacity-50"
        >
          <ArrowLeft className="h-3 w-3" aria-hidden="true" />
          Change number
        </button>
        <button
          type="button"
          disabled={busy || cooldown > 0}
          onClick={() => void doSend(true)}
          className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-black underline transition-colors hover:text-black/70 disabled:no-underline disabled:opacity-50"
        >
          {sending ? (
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          ) : null}
          {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
        </button>
      </div>

      {footer}
    </form>
  );
}
