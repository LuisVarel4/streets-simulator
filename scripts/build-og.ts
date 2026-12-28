/**
 * Draws the pictures that appear when someone shares a link (public/og/es.jpg and en.jpg): the real map at 7:00.
 * Uses an installed Chrome to set the type; point CHROME at it if it is not found. Usage: node scripts/build-og.ts medellin
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { cities } from '../src/cities/index.ts';
import { baselineResult } from '../src/sim/engine.ts';
import { decodeShapes } from '../src/simulator/geometry.ts';
import { readPack } from './lib.ts';

const city = cities[process.argv[2] ?? 'medellin'], dir = `public/cities/${city.id}`, W = 1200, H = 630;
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
if (!chrome) throw new Error('Chrome not found. Set CHROME to its path.');

const net = readPack(`${dir}/network.dat`) as any, local = readPack(`${dir}/local.dat`) as any, r = baselineResult(net, readPack(`${dir}/baseline.dat`) as any, 7, city.center);
const [cx, cy] = city.center, k = Math.cos((cy * Math.PI) / 180), a = (58 * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), span = 4700;
const at = (lon: number, lat: number) => { const x = (lon - cx) * k, y = lat - cy; return [630 + (x * c + y * s) * span, 452 - (y * c - x * s) * span]; };
const trace = (pts: Float64Array, start: Uint32Array, l: number) => { let d = '', seen = false; for (let i = start[l]; i < start[l + 1]; i++) { const [x, y] = at(pts[2 * i], pts[2 * i + 1]); if (x > -20 && x < W + 20 && y > -20 && y < H + 20) seen = true; d += `${i === start[l] ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`; } return seen ? d : ''; };
const main = decodeShapes(net.shape, net.shapeStart), side = decodeShapes(local.shape, local.shapeStart);
let quiet = ''; for (let l = 0; l + 1 < local.shapeStart.length; l++) quiet += trace(side, local.shapeStart, l);
const RAMP: [number, string][] = [[0.45, '#AEB9CF'], [0.7, '#A3ADC4'], [0.85, '#E3A94F'], [1, '#DB6A2C'], [1.25, '#D52941'], [Infinity, '#8E1230']], WIDTH = [6, 4, 3, 2.1, 1.3, 2];
const groups = new Map<string, string>();
for (let l = 0; l < net.meta.links; l++) { const v = Math.max(r.ratio[2 * l], r.ratio[2 * l + 1]), i = RAMP.findIndex(([top]) => v <= top), key = `${i}|${WIDTH[net.linkClass[l]]}`; groups.set(key, (groups.get(key) ?? '') + trace(main, net.shapeStart, l)); }
const map = `<svg width="${W}" height="${H}" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${quiet}" stroke="#DDD2B8" stroke-width=".9"/>${[...groups].sort().map(([key, d]) => { const [i, w] = key.split('|'); return `<path d="${d}" stroke="${RAMP[+i][1]}" stroke-width="${w}"/>`; }).join('')}</svg>`;

const font = fs.readFileSync('node_modules/@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2').toString('base64'), logo = fs.readFileSync('public/favicon.svg', 'utf8');
const TEXT = { es: ['Cambia las calles.<br>Mira el tráfico.', 'Simulador de calles de Medellín'], en: ['Change the streets.<br>Watch the traffic.', 'Medellín streets simulator'] };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'og-'));
fs.mkdirSync('public/og', { recursive: true });
for (const [lang, [title, name]] of Object.entries(TEXT)) {
  const html = `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:O;src:url(data:font/woff2;base64,${font});font-weight:100 900}
*{margin:0}body{width:${W}px;height:${H}px;overflow:hidden;background:#FFF8E8;color:#272838;font-family:O;position:relative}svg{display:block}
.fade{position:absolute;inset:0;background:linear-gradient(180deg,#FFF8E8 34%,#FFF8E8d9 44%,#FFF8E800 58%)}
h1{position:absolute;left:60px;top:58px;font-size:104px;line-height:1.0;font-weight:850;letter-spacing:-.03em;white-space:nowrap}
p{position:absolute;right:44px;bottom:38px;display:flex;align-items:center;gap:18px;background:#2B4570;color:#fff;border-radius:16px;padding:14px 26px 14px 16px;font-size:33px;font-weight:700}p b{font-weight:700;padding-top:7px}p svg{width:52px;height:52px}</style>
${map}<div class="fade"></div><h1>${title}</h1><p>${logo}<b>${name}</b></p>`;
  const page = path.join(tmp, `${lang}.html`), png = path.join(tmp, `${lang}.png`);
  fs.writeFileSync(page, html);
  execFileSync(chrome, ['--headless=new', '--hide-scrollbars', '--force-device-scale-factor=2', `--user-data-dir=${path.join(tmp, 'profile')}`, `--window-size=${W},${H}`, '--virtual-time-budget=3000', `--screenshot=${png}`, pathToFileURL(page).href], { stdio: 'ignore', timeout: 40000 });
  // under 300 KB: WhatsApp drops heavier previews
  const { size, width, height } = await sharp(png).resize(W, H, { fit: 'cover', position: 'top' }).jpeg({ quality: 82, mozjpeg: true }).toFile(`public/og/${lang}.jpg`);
  console.log(lang, `${width}×${height}`, `${(size / 1024).toFixed(0)} KB`);
}
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Chrome may still hold its profile for a moment */ }
