import { defineConfig } from 'astro/config';

export default defineConfig({
  i18n: { defaultLocale: 'en', locales: ['en', 'es'] },
  devToolbar: { enabled: false },
  vite: { worker: { format: 'es' }, build: { chunkSizeWarningLimit: 1500 } },
});
