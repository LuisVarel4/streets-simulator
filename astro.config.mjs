import { defineConfig } from 'astro/config';

export default defineConfig({
  // not Astro's default 4321: other local sites leave offline caches there that would load instead of this one
  server: { port: 4330 },
  i18n: { defaultLocale: 'en', locales: ['en', 'es'] },
  devToolbar: { enabled: false },
  vite: { worker: { format: 'es' }, build: { chunkSizeWarningLimit: 1500 } },
});
