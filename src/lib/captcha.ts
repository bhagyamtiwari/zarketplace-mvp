// Cloudflare Turnstile, for Supabase Auth's CAPTCHA protection.
//
// Why it matters here: every OTP is an SMS, and an SMS costs money. Without a
// CAPTCHA, a script can point signInWithOtp at ten thousand numbers and the
// bill is ours. Supabase checks the token server-side, before the Send SMS
// hook runs, so a forged or replayed token never reaches MSG91.
//
// Supabase's CAPTCHA setting is project-wide, not per-endpoint: switching it
// on makes EVERY auth call require a token, password sign-in and password
// reset included. So every call in auth.tsx goes through here, not just the
// OTP send. Turning the dashboard setting on without this would have locked
// the existing email users out.
//
// Only the site key lives in the frontend, which is what a site key is for.
// The secret key goes in the Supabase dashboard and nowhere else.
//
// With VITE_TURNSTILE_SITE_KEY unset, getCaptchaToken() resolves to undefined
// and the auth calls omit the field, which is exactly what a project with the
// setting switched off expects. That keeps local dev working without keys.

import { log } from './log';

const clog = log('captcha');

const SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY ?? '').trim();
const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** True when a site key is configured, so a token will actually be fetched. */
export const captchaConfigured = !!SITE_KEY;

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  execute: (id: string, opts?: Record<string, unknown>) => void;
  reset: (id: string) => void;
  remove: (id: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** Thrown when a token cannot be obtained. Carries copy fit to show a user. */
export class CaptchaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CaptchaError';
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadScript(): Promise<TurnstileApi> {
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new CaptchaError('No browser to run the check in.'));
      return;
    }
    if (window.turnstile) {
      resolve(window.turnstile);
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    const el = existing ?? document.createElement('script');
    const onLoad = () => {
      if (window.turnstile) resolve(window.turnstile);
      // The script loaded but the global is missing: an extension or a
      // content blocker got in the way.
      else reject(new CaptchaError('The security check could not start. Turn off any ad blocker for this site and try again.'));
    };
    el.addEventListener('load', onLoad, { once: true });
    el.addEventListener('error', () => {
      // Reset so a later attempt can retry rather than reusing this failure.
      scriptPromise = null;
      reject(new CaptchaError('The security check could not load. Check your connection and try again.'));
    }, { once: true });
    if (!existing) {
      el.src = SCRIPT_SRC;
      el.async = true;
      el.defer = true;
      document.head.appendChild(el);
    } else if (window.turnstile) {
      onLoad();
    }
  });
  return scriptPromise;
}

// One widget, reused. Turnstile tokens are single-use, so the widget is reset
// before every execute and a fresh token comes back each time.
let widgetId: string | null = null;
let settle: { resolve: (t: string) => void; reject: (e: Error) => void } | null = null;

function host(): HTMLElement {
  let el = document.getElementById('zk-turnstile');
  if (!el) {
    el = document.createElement('div');
    el.id = 'zk-turnstile';
    // Centred and above the auth modal, because a managed challenge is
    // sometimes an interactive box and it has to be reachable when it is.
    el.style.cssText =
      'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;';
    document.body.appendChild(el);
  }
  return el;
}

function finish(fn: () => void) {
  settle = null;
  fn();
}

/**
 * A fresh CAPTCHA token, or undefined when no site key is configured.
 *
 * Resolves silently for most visitors: the widget is interaction-only, so
 * nothing is shown unless Cloudflare decides a human needs to confirm.
 *
 * Call it immediately before the auth request. Tokens are single-use and
 * expire after five minutes, so one cannot be cached across a retry.
 */
export async function getCaptchaToken(): Promise<string | undefined> {
  if (!captchaConfigured) return undefined;
  if (settle) throw new CaptchaError('A security check is already running.');

  const turnstile = await loadScript();

  return new Promise<string>((resolve, reject) => {
    settle = { resolve, reject };

    // A challenge nobody completes must not leave the button spinning.
    const timer = window.setTimeout(() => {
      if (!settle) return;
      if (widgetId) turnstile.reset(widgetId);
      finish(() => reject(new CaptchaError('The security check timed out. Please try again.')));
    }, 90_000);

    const done = (fn: () => void) => {
      window.clearTimeout(timer);
      finish(fn);
    };

    try {
      if (widgetId === null) {
        widgetId = turnstile.render(host(), {
          sitekey: SITE_KEY,
          appearance: 'interaction-only',
          execution: 'execute',
          callback: (token: string) => {
            clog('token issued');
            done(() => resolve(token));
          },
          'error-callback': (code?: string) => {
            clog.warn('turnstile error', code);
            done(() => reject(new CaptchaError('The security check failed. Please try again.')));
            return true;
          },
          'expired-callback': () => {
            clog.warn('turnstile token expired before use');
            done(() => reject(new CaptchaError('The security check expired. Please try again.')));
          },
          'timeout-callback': () => {
            clog.warn('turnstile challenge timed out');
            done(() => reject(new CaptchaError('The security check timed out. Please try again.')));
          },
        });
      } else {
        // Clears the spent token so execute() issues a new one.
        turnstile.reset(widgetId);
      }
      turnstile.execute(widgetId, { sitekey: SITE_KEY });
    } catch (err) {
      clog.error('turnstile render/execute threw', err);
      // A half-built widget is worse than none: drop it so the next attempt
      // starts clean.
      if (widgetId !== null) {
        try { turnstile.remove(widgetId); } catch { /* already gone */ }
        widgetId = null;
      }
      done(() => reject(new CaptchaError('The security check could not start. Please try again.')));
    }
  });
}
