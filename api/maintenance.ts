// The down screen.
//
// Served for every storefront route while the shop is deliberately closed, in
// place of the app shell. The point is intake: with this in front of the app
// nobody can place an order, send us an item or accept an offer, because no
// form on the site can be reached. A banner would not do that.
//
// The copy therefore claims nothing about a fault. It says the shop is closed
// and what that means for the visitor, which stays true whether we closed it
// on purpose or the backend went down, and leaves an address to reach us at.
//
// It is a function and not a static file in public/ for one reason: the status
// code. A down screen served 200 invites Google to index "we are closed" in
// place of the real page, which outlives the closure by weeks. 503 with
// Retry-After is the documented way to say "this is temporary, come back", and
// only a function can set it. no-store keeps it out of the CDN so the site
// returns the moment the rewrite in vercel.json is taken out again.
//
// Self-contained on purpose: no bundle, no fonts we must wait for, nothing
// that can fail the way the thing it stands in for failed. Inter if the
// browser already has it or Google Fonts answers, the system stack if not.
//
// Two entries in vercel.json point here, and both are needed. The rewrites
// catch every route the app owns, but not "/": Vercel checks the filesystem
// before it applies rewrites, and "/" is the one storefront path that matches
// a real built file, index.html, so the rewrite never runs for it. The
// redirects send "/" to /closed, which owns no file and so falls through to
// the rewrite. 307, never 308, because a permanent redirect on the homepage
// would sit in browser caches long after the shop reopened.
//
// Taking it down: delete the two "redirects" and the two maintenance entries
// at the top of "rewrites" in vercel.json, then deploy. Nothing else
// references this file.

/** Roughly how long before a crawler should try again. One hour. */
const RETRY_AFTER_SECONDS = 3600;

const HTML = `<!doctype html>
<html lang="en-IN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>zarketplace | Temporarily down</title>
    <meta name="description" content="zarketplace is temporarily closed. We are not taking new orders or new items in the meantime. Back shortly." />
    <meta name="theme-color" content="#000000" />
    <link rel="icon" href="/favicon.ico" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="zarketplace" />
    <meta property="og:title" content="zarketplace | Temporarily down" />
    <meta property="og:description" content="The shop is closed for a short while. Back shortly." />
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
        background: #000;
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
        max-width: 760px;
        width: 100%;
        margin: 0 auto;
        padding: 64px 24px 48px;
      }
      .mark {
        font-size: 13px;
        font-weight: 900;
        letter-spacing: -0.02em;
        text-transform: lowercase;
        margin: 0 0 auto;
      }
      .label {
        font-size: 10px;
        font-weight: 900;
        letter-spacing: 0.3em;
        text-transform: uppercase;
        color: rgba(255, 255, 255, 0.4);
        margin: 56px 0 20px;
      }
      h1 {
        font-size: clamp(44px, 13vw, 128px);
        font-weight: 900;
        line-height: 0.88;
        letter-spacing: -0.03em;
        text-transform: uppercase;
        margin: 0;
      }
      h1 .whisper {
        display: block;
        font-family: "Playfair Display", Georgia, serif;
        font-style: italic;
        font-weight: 400;
        text-transform: lowercase;
        letter-spacing: -0.01em;
      }
      .body {
        margin: 32px 0 0;
        max-width: 46ch;
        font-size: 15px;
        line-height: 1.6;
        color: rgba(255, 255, 255, 0.6);
      }
      .body p { margin: 0 0 12px; }
      .body p:last-child { margin-bottom: 0; }
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 24px;
        margin-top: 40px;
      }
      button {
        appearance: none;
        background: #fff;
        color: #000;
        border: 0;
        padding: 15px 34px;
        font-family: inherit;
        font-size: 11px;
        font-weight: 900;
        letter-spacing: 0.2em;
        text-transform: uppercase;
        cursor: pointer;
      }
      button:hover { background: rgba(255, 255, 255, 0.8); }
      .mail {
        font-size: 12px;
        color: rgba(255, 255, 255, 0.6);
      }
      .mail a { color: #fff; text-decoration: none; border-bottom: 1px solid rgba(255, 255, 255, 0.4); }
      .mail a:hover { border-bottom-color: #fff; }
      footer {
        border-top: 1px solid rgba(255, 255, 255, 0.1);
        padding: 20px 24px 28px;
        font-size: 10px;
        letter-spacing: 0.08em;
        line-height: 1.7;
        color: rgba(255, 255, 255, 0.4);
        text-align: center;
      }
      @media (min-width: 640px) {
        .wrap { padding: 72px 48px 56px; }
        footer { padding: 24px 48px 32px; }
      }
    </style>
  </head>
  <body>
    <main class="wrap">
      <p class="mark">zarketplace</p>
      <p class="label">Temporarily closed</p>
      <h1>Back<span class="whisper">shortly.</span></h1>
      <div class="body">
        <p>The shop is closed for a short while. We are not taking new orders or new items in the meantime.</p>
        <p>Nothing to do at your end. Check back a little later.</p>
      </div>
      <div class="actions">
        <button type="button" onclick="location.reload()">Try again</button>
        <span class="mail">Need us now? <a href="mailto:contact@zarketplace.com">contact@zarketplace.com</a></span>
      </div>
    </main>
    <footer>zarketplace is a trading name of ADNIZ Private Limited.</footer>
  </body>
</html>
`;

export default async function handler(_req: any, res: any) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // Never cached: the site must come back the moment the rewrite is removed.
  res.setHeader('Cache-Control', 'no-store, must-revalidate');
  res.setHeader('Retry-After', String(RETRY_AFTER_SECONDS));
  res.status(503).send(HTML);
}
