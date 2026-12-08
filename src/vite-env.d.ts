/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  /**
   * Cloudflare Turnstile site key, for Supabase Auth's CAPTCHA protection.
   * A site key is public by design; the secret key lives in the Supabase
   * dashboard. Unset means no CAPTCHA token is sent, which is correct only
   * while the dashboard setting is off.
   */
  readonly VITE_TURNSTILE_SITE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
