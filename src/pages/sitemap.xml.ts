import type { APIRoute } from 'astro';
import { HOME, SIM } from '../site.ts';
/** every page in both languages, each one naming its translation */
export const GET: APIRoute = ({ site }) => {
  const abs = (p: string) => new URL(p, site).href;
  const url = (p: Record<'es' | 'en', string>, l: 'es' | 'en') => `<url><loc>${abs(p[l])}</loc><xhtml:link rel="alternate" hreflang="es" href="${abs(p.es)}"/><xhtml:link rel="alternate" hreflang="en" href="${abs(p.en)}"/><xhtml:link rel="alternate" hreflang="x-default" href="${abs(p.es)}"/></url>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${[HOME, SIM].flatMap((p) => [url(p, 'es'), url(p, 'en')]).join('')}</urlset>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
};
