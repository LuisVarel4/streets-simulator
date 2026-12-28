import type { Lang } from './i18n/ui.ts';

/** Spanish is the default language and lives at the root; English lives under /en/ */
export const HOME: Record<Lang, string> = { es: '/', en: '/en/' };
export const SIM: Record<Lang, string> = { es: '/simulator/', en: '/en/simulator/' };
export const other = (l: Lang): Lang => (l === 'es' ? 'en' : 'es');

const WEB = 'https://web.luisvarela.dev';
export const LINKS = {
  donate: `${WEB}/donate/`,
  contact: `${WEB}/contact/`,
  linkedin: 'https://www.linkedin.com/in/luisvare-la/',
  code: 'https://github.com/LuisVarel4/streets-simulator',
  email: 'luisvarela2002@gmail.com',
};
export const projectUrl = (l: Lang) => `${WEB}/${l === 'es' ? 'es/' : ''}projects/`;
export const mailto = (subject: string) => `mailto:${LINKS.email}?subject=${encodeURIComponent(subject)}`;

/** widths of the smaller pictures in public/img/small/, made by scripts/build-sizes.ts */
export const SMALL: Record<string, number> = { skyline: 1000, avenue: 700, other: 540 };
/** lets the browser pick the small or the full picture; width is the full one's */
export const srcset = (name: string, width: number) => `/img/small/${name}.webp ${SMALL[name] ?? SMALL.other}w, /img/${name}.webp ${width}w`;
