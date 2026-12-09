import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({ mode }) => {
  // Images are served from /i/ in production by a rewrite in vercel.json.
  // The dev server has no such rewrite, so it proxies the same path to the
  // storage bucket and local pages load the images production would.
  const env = loadEnv(mode, process.cwd(), '');
  const supabaseUrl = env.VITE_SUPABASE_URL || '';
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Allow tunnel hosts (cloudflared, ngrok) when testing payment webhooks
      // from localhost. `.trycloudflare.com` / `.ngrok-free.app` covers any
      // dynamic subdomain those services assign us.
      proxy: supabaseUrl
        ? {
            '^/i/': {
              target: supabaseUrl,
              changeOrigin: true,
              rewrite: (p: string) => p.replace(/^\/i\//, '/storage/v1/object/public/listing-images/'),
            },
          }
        : undefined,
      allowedHosts: [
        '.trycloudflare.com',
        '.ngrok-free.app',
        '.ngrok.io',
        '.loca.lt',
      ],
    },
  };
});
