import { defineConfig } from 'astro/config';

/**
 * Link previews need absolute addresses. SITE_URL wins (set it when the site has its own domain).
 * On Cloudflare Pages, CF_PAGES_URL is https://<build>.<project>.pages.dev; production lives at <project>.pages.dev.
 */
const { SITE_URL, CF_PAGES_URL, CF_PAGES_BRANCH } = process.env;
const pages = CF_PAGES_URL && (CF_PAGES_BRANCH === 'main' ? CF_PAGES_URL.replace(/^(https:\/\/)[^.]+\.(?=[^.]+\.pages\.dev)/, '$1') : CF_PAGES_URL);

export default defineConfig({
  site: SITE_URL || pages || 'http://localhost:4330',
  // not Astro's default 4321: other local sites leave offline caches there that would load instead of this one
  server: { port: 4330 },
  i18n: { defaultLocale: 'es', locales: ['es', 'en'] },
  devToolbar: { enabled: false },
  vite: { worker: { format: 'es' }, build: { chunkSizeWarningLimit: 1500 } },
});
