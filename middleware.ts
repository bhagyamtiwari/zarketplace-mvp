// The password gate on the whole site, for the private preview.
//
// Why this is middleware and not a screen in the app. A gate the React app
// draws is not a gate: the bundle ships to anyone who asks for it, so the
// password would be readable in devtools and every page behind it would be
// one fetch away. This runs on Vercel's network before the filesystem and
// before the rewrites in vercel.json, so nothing is served, not the app
// shell, not /api/item, not the merchant feed, until the cookie is right.
// The password itself lives in the SITE_PASSWORD environment variable and
// never reaches the client.
//
// It answers 401 with no-store and X-Robots-Tag: noindex, so a crawler that
// finds the site during the preview records nothing and indexes nothing. That
// is the other half of the point: a soft launch that Google has already
// crawled is not a soft launch.
//
// The cookie holds a SHA-256 of the password rather than the password. Anyone
// who has the cookie is in, which is what a session cookie is for, but a
// cookie taken off one machine does not hand over the password itself, and
// changing SITE_PASSWORD invalidates every cookie already issued without any
// further work.
//
// Taking the gate off: delete this file and SITE_PASSWORD, then deploy. The
// matcher below deliberately skips /assets and /images, which are hashed
// build output and photographs. They are not worth an invocation each, and
// nothing about an item is readable from them without the pages that use
// them.

import { next } from '@vercel/functions';

export const config = {
  matcher: ['/((?!assets/|images/|favicon\\.ico).*)'],
};

const COOKIE = 'zk_access';
/** Thirty days, so nobody we invited is asked twice in a fortnight. */
const MAX_AGE = 60 * 60 * 24 * 30;

const HTML_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  // Never let the gate page, or a 401, settle into the CDN or a proxy.
  'Cache-Control': 'no-store, must-revalidate',
  'X-Robots-Tag': 'noindex, nofollow',
  Vary: 'Cookie',
};

/** The cookie value for a password: a hex SHA-256, salted with a fixed tag. */
async function tokenFor(password: string): Promise<string> {
  const bytes = new TextEncoder().encode(`zarketplace-gate:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Equal-length, no early exit. Both sides here are hex digests. */
function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

// Where to send someone once they are in. Only a path on this site: a value
// starting "//" or "http" would turn the gate into an open redirect.
function safePath(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return '/';
  return value;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function page(target: string, wrong: boolean): string {
  return `<!doctype html>
<html lang="en-IN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>zarketplace | Private preview</title>
    <meta name="robots" content="noindex, nofollow" />
    <meta name="theme-color" content="#000000" />
    <link rel="icon" href="/favicon.ico" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      rel="stylesheet"
      href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;900&family=Playfair+Display:ital,wght@1,400&display=swap"
      media="all"
    />
    <style>
      *, *::before, *::after { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; }
      body {
        min-height: 100vh;
        background: linear-gradient(#000, #1a1a1a);
        color: #fff;
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        -webkit-font-smoothing: antialiased;
        display: flex;
        flex-direction: column;
      }
      .wrap {
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: center;
        max-width: 640px;
        width: 100%;
        margin: 0 auto;
        padding: 56px 24px 48px;
      }
      .label {
        font-size: 10px;
        font-weight: 900;
        letter-spacing: 0.3em;
        text-transform: uppercase;
        color: rgba(255, 255, 255, 0.6);
        margin: 0 0 20px;
      }
      h1 {
        font-size: clamp(40px, 11vw, 92px);
        font-weight: 900;
        line-height: 0.9;
        letter-spacing: -0.03em;
        margin: 0;
      }
      h1 .whisper {
        display: block;
        font-family: "Playfair Display", Georgia, serif;
        font-style: italic;
        font-weight: 400;
        letter-spacing: -0.01em;
        font-size: 0.62em;
        color: rgba(255, 255, 255, 0.75);
      }
      p.body {
        margin: 28px 0 0;
        max-width: 42ch;
        font-size: 15px;
        line-height: 1.7;
        color: rgba(255, 255, 255, 0.6);
      }
      form { margin: 40px 0 0; }
      label.field {
        display: block;
        font-size: 10px;
        font-weight: 900;
        letter-spacing: 0.25em;
        text-transform: uppercase;
        margin: 0 0 10px;
      }
      input {
        appearance: none;
        width: 100%;
        background: transparent;
        border: 0;
        border-bottom: 1px solid rgba(255, 255, 255, 0.25);
        color: #fff;
        font-family: inherit;
        font-size: 16px;
        font-weight: 700;
        letter-spacing: 0.08em;
        padding: 12px 0;
        transition: border-color 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      }
      input:focus { outline: none; border-bottom-color: #fff; }
      .error {
        margin: 14px 0 0;
        font-size: 13px;
        font-weight: 600;
        color: #fca5a5;
      }
      button {
        appearance: none;
        margin-top: 28px;
        width: 100%;
        background: #fff;
        color: #000;
        border: 0;
        padding: 17px 34px;
        font-family: inherit;
        font-size: 11px;
        font-weight: 900;
        letter-spacing: 0.35em;
        text-transform: uppercase;
        cursor: pointer;
        transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), background 0.2s ease;
      }
      button:hover { background: rgba(255, 255, 255, 0.85); transform: scale(1.02); }
      button:active { transform: scale(0.98); }
      @media (prefers-reduced-motion: reduce) {
        input, button { transition: none; }
        button:hover, button:active { transform: none; }
      }
      footer {
        max-width: 640px;
        width: 100%;
        margin: 0 auto;
        padding: 0 24px 40px;
        font-size: 11px;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: rgba(255, 255, 255, 0.4);
      }
    </style>
  </head>
  <body>
    <main class="wrap">
      <p class="label">Private preview</p>
      <h1>zarketplace<span class="whisper">not open yet.</span></h1>
      <p class="body">
        We are showing the site to a small group before it opens to everyone.
        Enter the password to have a look around.
      </p>
      <form method="POST" action="${escapeHtml(target)}">
        <input type="hidden" name="next" value="${escapeHtml(target)}" />
        <label class="field" for="site-password">Password</label>
        <input
          id="site-password"
          name="password"
          type="password"
          autocomplete="current-password"
          autofocus
          required
        />
        ${wrong ? '<p class="error">That password is not right. Try again.</p>' : ''}
        <button type="submit">Enter</button>
      </form>
    </main>
    <footer>zarketplace</footer>
  </body>
</html>`;
}

export default async function middleware(request: Request): Promise<Response> {
  const password = process.env.SITE_PASSWORD;

  // No password configured is a configuration fault, not an open door. Fail
  // closed and say so: a gate that quietly lets everyone through the moment
  // an environment variable goes missing is the one failure nobody notices.
  if (!password) {
    console.error('SITE_PASSWORD is not set, so the preview gate cannot open.');
    return new Response('The preview gate is not configured.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const expected = await tokenFor(password);
  const url = new URL(request.url);
  const here = url.pathname + url.search;

  const contentType = request.headers.get('content-type') ?? '';
  if (request.method === 'POST' && contentType.includes('application/x-www-form-urlencoded')) {
    const form = new URLSearchParams(await request.text());
    const target = safePath(form.get('next'));
    const offered = await tokenFor(form.get('password') ?? '');
    if (sameToken(offered, expected)) {
      // 303 so the browser follows with GET and the password leaves the
      // history: a reload of the page they landed on must not re-POST it.
      return new Response(null, {
        status: 303,
        headers: {
          Location: target,
          'Set-Cookie': `${COOKIE}=${expected}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Lax`,
          'Cache-Control': 'no-store',
        },
      });
    }
    return new Response(page(target, true), { status: 401, headers: HTML_HEADERS });
  }

  const held = readCookie(request.headers.get('cookie'), COOKIE);
  if (held && sameToken(held, expected)) return next();

  return new Response(page(here, false), { status: 401, headers: HTML_HEADERS });
}
