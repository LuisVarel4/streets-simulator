/** The landing page's map: every street of the valley, laid on its side, through a whole day of traffic. */
import { loadPack } from '../sim/pack.ts';
import type { BaselineMeta, Network, NetworkMeta } from '../sim/types.ts';
import { baselineResult } from '../sim/engine.ts';
import { cities, DEFAULT_CITY } from '../cities/index.ts';
import { decodeShapes } from './geometry.ts';

const box = document.querySelector<HTMLElement>('#hero-map')!, canvas = box.querySelector('canvas')!, city = cities[box.dataset.city ?? DEFAULT_CITY], path = `/cities/${city.id}`;
const $ = (id: string) => document.getElementById(id)!, loc = document.documentElement.lang === 'es' ? 'es-CO' : 'en-US';
const RAMP: [number, number[]][] = [[0, [179, 203, 226]], [0.45, [147, 180, 212]], [0.7, [247, 190, 45]], [0.9, [255, 130, 72]], [1.05, [242, 56, 75]], [1.4, [143, 18, 57]]];
const LUT = Array.from({ length: 57 }, (_, i) => { const v = i / 40; let k = 1; while (k < RAMP.length - 1 && RAMP[k][0] < v) k++; const [a, A] = RAMP[k - 1], [b, B] = RAMP[k], f = Math.min(1, (v - a) / (b - a)); return `rgb(${A.map((x, j) => Math.round(x + (B[j] - x) * f))})`; });

const [net, base, local] = await Promise.all([
  loadPack<NetworkMeta, Omit<Network, 'meta'>>(`${path}/network.dat`), loadPack<BaselineMeta, { flow: Uint16Array }>(`${path}/baseline.dat`),
  loadPack<unknown, { shapeStart: Uint32Array; shape: Int32Array }>(`${path}/local.dat`),
]);
const main = decodeShapes(net.shape, net.shapeStart), side = decodeShapes(local.shape, local.shapeStart), L = net.meta.links;
const ratio = Array.from({ length: 24 }, (_, h) => { const r = baselineResult(net, base, h, city.center).ratio, o = new Float32Array(L); for (let l = 0; l < L; l++) o[l] = Math.max(r[2 * l], r[2 * l + 1]); return o; });

let back: HTMLCanvasElement, W = 0, H = 0, dpr = 1, turn = 0, project: (lon: number, lat: number) => [number, number];
const paths: Path2D[] = [];
function layout() {
  W = box.clientWidth; H = box.clientHeight; dpr = Math.min(2, devicePixelRatio);
  canvas.width = W * dpr; canvas.height = H * dpr;
  // the valley runs south to north-east: lay it on its side when there is room
  const wide = W > H * 1.15; turn = wide ? 58 : 12;
  const [cx, cy] = city.center, k = Math.cos((cy * Math.PI) / 180), a = (turn * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const span = wide ? Math.min(W / 0.36, H / 0.158) : Math.min(W / 0.2, H / 0.25), ox = wide ? W * 0.41 : W * 0.5, oy = wide ? H * 0.53 : H * 0.55;
  project = (lon, lat) => { const x = (lon - cx) * k, y = lat - cy; return [ox + (x * c + y * s) * span, oy - (y * c - x * s) * span]; };
  back = document.createElement('canvas'); back.width = canvas.width; back.height = canvas.height;
  const g = back.getContext('2d')!; g.scale(dpr, dpr); g.lineWidth = Math.max(0.45, W / 2600); g.strokeStyle = '#CBDBEA'; g.lineCap = 'round';
  g.beginPath(); trace(g, side, local.shapeStart); g.stroke();
  paths.length = 0;
  for (let l = 0; l < L; l++) { const p = new Path2D(); for (let i = net.shapeStart[l]; i < net.shapeStart[l + 1]; i++) { const [x, y] = project(main[2 * i], main[2 * i + 1]); i === net.shapeStart[l] ? p.moveTo(x, y) : p.lineTo(x, y); } paths.push(p); }
  $('north').style.rotate = `${turn}deg`;
}
function trace(g: CanvasRenderingContext2D, pts: Float64Array, start: Uint32Array) {
  for (let l = 0; l + 1 < start.length; l++) for (let i = start[l]; i < start[l + 1]; i++) { const [x, y] = project(pts[2 * i], pts[2 * i + 1]); i === start[l] ? g.moveTo(x, y) : g.lineTo(x, y); }
}
/** stroke per road class, in ROAD_CLASSES order */
const STROKE = [2.6, 1.8, 1.35, 0.95, 0.6, 0.9];
function draw(hour: number) {
  const h0 = Math.floor(hour) % 24, h1 = (h0 + 1) % 24, f = hour - Math.floor(hour), g = canvas.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.drawImage(back, 0, 0); g.scale(dpr, dpr); g.lineCap = 'round'; g.lineJoin = 'round';
  // group by colour and width: ~200 strokes per frame instead of 9,000
  const groups = new Map<number, Path2D>();
  for (let l = 0; l < L; l++) { const v = ratio[h0][l] * (1 - f) + ratio[h1][l] * f, k = Math.min(56, Math.round(v * 20) * 2) * 8 + net.linkClass[l]; let p = groups.get(k); if (!p) groups.set(k, (p = new Path2D())); p.addPath(paths[l]); }
  for (const [k, p] of [...groups].sort((a, b) => a[0] - b[0])) { g.strokeStyle = LUT[k >> 3]; g.lineWidth = STROKE[k & 7] * Math.max(0.8, Math.min(1.5, W / 1200)); g.stroke(p); }
  const s0 = base.meta.hours[h0].stats, s1 = base.meta.hours[h1].stats, m = Math.floor((f * 60) / 10) * 10;
  $('hero-clock').textContent = `${h0}:${String(m).padStart(2, '0')}`;
  $('hero-veh').textContent = (Math.round((s0.vehicles * (1 - f) + s1.vehicles * f) / 100) * 100).toLocaleString(loc);
  $('hero-speed').textContent = (s0.speed * (1 - f) + s1.speed * f).toLocaleString(loc, { maximumFractionDigits: 0 }) + ' km/h';
}
let hour = 7, on = !matchMedia('(prefers-reduced-motion: reduce)').matches, last = 0, visible = true, painted = 0;
const btn = $('hero-play') as HTMLButtonElement, label = () => { btn.textContent = on ? btn.dataset.pause! : btn.dataset.play!; };
const slider = $('hero-hour') as HTMLInputElement;
function frame(t: number) {
  if (!on || !visible) return;
  hour = (hour + Math.min(0.1, (t - last) / 1000) * 0.55) % 24; last = t;
  if (t - painted > 66) (painted = t), draw(hour), (slider.value = String(hour));
  requestAnimationFrame(frame);
}
const go = () => { last = performance.now(); requestAnimationFrame(frame); };
btn.onclick = () => { on = !on; label(); if (on) go(); };
slider.oninput = () => { on = false; label(); hour = +slider.value; draw(hour); };
new IntersectionObserver(([e]) => { const was = visible; visible = e.isIntersecting; if (visible && !was && on) go(); }).observe(box);
let first = true;
new ResizeObserver(() => { if (box.clientWidth === W && box.clientHeight === H) return; layout(); draw(hour); if (first) { first = false; box.classList.add('ready'); label(); if (on) go(); } }).observe(box);
