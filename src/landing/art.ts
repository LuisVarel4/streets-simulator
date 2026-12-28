/** Everything that moves on the landing page, seen from above and drawn in metres, facing right. */
export type Kind = 'car' | 'taxi' | 'van' | 'truck' | 'moto' | 'bike' | 'person' | 'bus' | 'train';
type G = CanvasRenderingContext2D;
/** length and width in metres */
export const SIZE: Record<Kind, [number, number]> = { car: [4.4, 1.86], taxi: [4.2, 1.8], van: [5.3, 2.05], truck: [8, 2.5], moto: [2.1, 0.95], bike: [1.85, 0.75], person: [0.42, 0.62], bus: [11.5, 2.75], train: [20, 3] };
export const PAINT = ['#FFFDF6', '#D5D9E2', '#8E9ABD', '#2B4570', '#0F6E7C', '#E3B04B', '#5D6478', '#C9D7DB'];
const CLOTHES = ['#2B4570', '#0F6E7C', '#D9822B', '#7180AC', '#2D8A68', '#F6C90E', '#5D6478', '#FFFDF6'], HAIR = ['#2A2020', '#3D2B22', '#1E1C22', '#5B4231'];
const GLASS = '#1E2638';

const box = (g: G, x: number, y: number, w: number, h: number, r: number | number[], fill: string) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = fill; g.fill(); };
const poly = (g: G, p: number[], fill: string) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) i ? g.lineTo(p[i], p[i + 1]) : g.moveTo(p[i], p[i + 1]); g.closePath(); g.fillStyle = fill; g.fill(); };
const dot = (g: G, x: number, y: number, rx: number, ry: number, fill: string) => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fillStyle = fill; g.fill(); };
const line = (g: G, p: number[], w: number, c: string) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) i ? g.lineTo(p[i], p[i + 1]) : g.moveTo(p[i], p[i + 1]); g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = c; g.stroke(); };
const shade = (g: G, w: number) => { const s = g.createLinearGradient(0, -w / 2, 0, w / 2); s.addColorStop(0, '#ffffff38'); s.addColorStop(0.45, '#ffffff00'); s.addColorStop(1, '#0b102033'); return s; };

function person(g: G, i: number) {
  dot(g, 0.05, 0.05, 0.2, 0.33, '#0b102026'); dot(g, 0, 0, 0.17, 0.3, CLOTHES[i % CLOTHES.length]);
  dot(g, 0.03, 0, 0.145, 0.14, HAIR[i % HAIR.length]); dot(g, 0.1, 0, 0.06, 0.09, '#D9A988');
}
function sedan(g: G, paint: string, taxi = false) {
  const [L, W] = SIZE.car, x = -L / 2, y = -W / 2;
  box(g, x + 0.1, y + 0.16, L, W, 0.6, '#0b10203d');
  box(g, 0.42, y - 0.13, 0.2, W + 0.26, 0.08, paint); // mirrors
  const body = () => { g.beginPath(); g.moveTo(x + 0.35, y); g.lineTo(x + L - 0.9, y); g.quadraticCurveTo(x + L - 0.06, y + 0.06, x + L, y + 0.55); g.lineTo(x + L, y + W - 0.55); g.quadraticCurveTo(x + L - 0.06, y + W - 0.06, x + L - 0.9, y + W); g.lineTo(x + 0.35, y + W); g.quadraticCurveTo(x, y + W, x, y + W - 0.4); g.lineTo(x, y + 0.4); g.quadraticCurveTo(x, y, x + 0.35, y); };
  body(); g.fillStyle = paint; g.fill(); body(); g.fillStyle = shade(g, W); g.fill();
  poly(g, [0.42, -0.68, 0.98, -0.78, 0.98, 0.78, 0.42, 0.68], GLASS); // windscreen
  poly(g, [-1.1, -0.66, -1.55, -0.72, -1.55, 0.72, -1.1, 0.66], GLASS);
  poly(g, [0.36, -0.72, -1.05, -0.72, -1.3, -0.84, 0.75, -0.84], GLASS); poly(g, [0.36, 0.72, -1.05, 0.72, -1.3, 0.84, 0.75, 0.84], GLASS);
  poly(g, [0.5, -0.5, 0.9, -0.58, 0.9, -0.2, 0.5, -0.05], '#ffffff2e');
  box(g, L / 2 - 0.24, y + 0.2, 0.17, 0.36, 0.08, '#FFF6CF'); box(g, L / 2 - 0.24, -y - 0.56, 0.17, 0.36, 0.08, '#FFF6CF');
  box(g, x + 0.05, y + 0.16, 0.12, 0.36, 0.05, '#B65A45'); box(g, x + 0.05, -y - 0.52, 0.12, 0.36, 0.05, '#B65A45');
  if (taxi) box(g, -0.5, -0.32, 0.34, 0.64, 0.08, '#FFFDF6');
}
function moto(g: G, i: number, pedal = false) {
  const c = CLOTHES[(i * 3 + 1) % CLOTHES.length], L = pedal ? 1.7 : 1.95;
  dot(g, 0.06, 0.1, L / 2, 0.3, '#0b102030');
  line(g, [-L / 2 + 0.1, 0, -L / 2 + 0.5, 0], pedal ? 0.07 : 0.17, '#1b1f2b'); line(g, [L / 2 - 0.5, 0, L / 2 - 0.1, 0], pedal ? 0.07 : 0.17, '#1b1f2b');
  if (pedal) line(g, [-0.5, 0, 0.5, 0], 0.07, '#0F6E7C'); else { box(g, -0.72, -0.17, 1.3, 0.34, 0.16, PAINT[(i * 5 + 3) % PAINT.length]); box(g, 0.68, -0.08, 0.14, 0.16, 0.05, '#FFF6CF'); }
  line(g, [0.48, -0.36, 0.42, 0, 0.48, 0.36], 0.07, '#1b1f2b');
  line(g, [0.45, -0.32, -0.02, -0.27], 0.14, c); line(g, [0.45, 0.32, -0.02, 0.27], 0.14, c);
  dot(g, -0.12, 0, 0.21, 0.33, c); dot(g, 0.02, 0, 0.18, 0.165, pedal ? '#F6C90E' : PAINT[(i * 7) % PAINT.length]); if (!pedal) box(g, 0.08, -0.12, 0.1, 0.24, 0.05, GLASS);
}
/** buses and trains come without a roof, so the riders can be counted */
function open(g: G, L: number, W: number, paint: string, riders: number, seed: number, cab: boolean) {
  box(g, -L / 2 + 0.12, -W / 2 + 0.18, L, W, 0.45, '#0b10203d'); box(g, -L / 2, -W / 2, L, W, [0.35, cab ? 0.9 : 0.35, cab ? 0.9 : 0.35, 0.35], paint);
  box(g, -L / 2 + 0.24, -W / 2 + 0.24, L - (cab ? 1 : 0.48), W - 0.48, 0.22, '#EFE9DA');
  if (cab) box(g, L / 2 - 0.62, -W / 2 + 0.3, 0.34, W - 0.6, 0.15, GLASS);
  const cols = Math.ceil(riders / 2), room = L - (cab ? 1.5 : 1);
  for (let i = 0; i < riders; i++) { g.save(); g.translate(-L / 2 + 0.55 + ((i >> 1) + 0.5) * (room / cols), (i % 2 ? 1 : -1) * W * 0.21); g.scale(1.25, 1.25); person(g, i * 3 + seed); g.restore(); }
}

const cache = new Map<string, HTMLCanvasElement>();
/** draws one vehicle at the origin of g; `i` varies colours, `riders` fills buses and trains */
export function draw(g: G, kind: Kind, i: number, ppm: number, riders = 0) {
  const dpr = Math.min(2, devicePixelRatio), key = `${kind}|${i % 56}|${ppm.toFixed(2)}|${riders}`; let c = cache.get(key);
  const [L, W] = SIZE[kind], w = (L + 0.8) * ppm, h = (W + 0.8) * ppm;
  if (!c) {
    c = document.createElement('canvas'); c.width = Math.ceil(w * dpr); c.height = Math.ceil(h * dpr);
    const s = c.getContext('2d')!; s.translate(c.width / 2, c.height / 2); s.scale(ppm * dpr, ppm * dpr);
    if (kind === 'car') sedan(s, PAINT[i % PAINT.length]); else if (kind === 'taxi') sedan(s, '#F6C90E', true);
    else if (kind === 'moto' || kind === 'bike') moto(s, i, kind === 'bike'); else if (kind === 'person') person(s, i);
    else if (kind === 'van') { box(s, -L / 2 + 0.1, -W / 2 + 0.16, L, W, 0.4, '#0b10203d'); box(s, -L / 2, -W / 2, L, W, [0.3, 0.7, 0.7, 0.3], PAINT[(i * 3 + 1) % PAINT.length]); s.beginPath(); s.roundRect(-L / 2, -W / 2, L, W, 0.4); s.fillStyle = shade(s, W); s.fill(); poly(s, [1.2, -0.75, 1.85, -0.86, 1.85, 0.86, 1.2, 0.75], GLASS); for (let k = 0; k < 4; k++) line(s, [-2.1 + k * 0.8, -0.7, -2.1 + k * 0.8, 0.7], 0.05, '#0b10201f'); }
    else if (kind === 'truck') { box(s, -L / 2 + 0.12, -W / 2 + 0.2, L, W, 0.3, '#0b10203d'); box(s, L / 2 - 2.1, -W / 2 + 0.08, 2.1, W - 0.16, [0.2, 0.6, 0.6, 0.2], PAINT[(i * 3) % PAINT.length]); poly(s, [L / 2 - 1.15, -0.95, L / 2 - 0.6, -1.02, L / 2 - 0.6, 1.02, L / 2 - 1.15, 0.95], GLASS); box(s, -L / 2, -W / 2, L - 2.25, W, 0.16, '#F3EEDF'); box(s, -L / 2, -W / 2, L - 2.25, W * 0.32, 0.16, '#ffffff80'); }
    else if (kind === 'bus') open(s, L, W, '#2D8A68', riders, i, true);
    else { const n = 3, l = (L - 0.5) / n; for (let k = 0; k < n; k++) { s.save(); s.translate(-L / 2 + l / 2 + k * (l + 0.25), 0); open(s, l, W, '#1F5FA8', Math.floor(riders / n) + (k < riders % n ? 1 : 0), i + k * 5, k === n - 1); s.restore(); } }
    cache.set(key, c);
  }
  g.drawImage(c, -w / 2, -h / 2, w, h);
}

export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** keeps a canvas sharp and animates it only while it is on screen */
export function scene(canvas: HTMLCanvasElement, layout: (w: number, h: number) => void, frame: (g: G, dt: number, t: number) => void) {
  const g = canvas.getContext('2d')!; let on = false, last = 0, w = 0, h = 0;
  const paint = (t: number) => { const dpr = Math.min(2, devicePixelRatio); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); frame(g, Math.min(0.05, Math.max(0, (t - last) / 1000)), t / 1000); last = t; };
  const tick = (t: number) => { if (!on) return; paint(t); if (!still) requestAnimationFrame(tick); };
  new ResizeObserver(() => {
    if (canvas.clientWidth === w && canvas.clientHeight === h) return;
    w = canvas.clientWidth; h = canvas.clientHeight; if (!w || !h) return;
    const dpr = Math.min(2, devicePixelRatio); canvas.width = w * dpr; canvas.height = h * dpr; layout(w, h); last = performance.now(); paint(last);
  }).observe(canvas);
  new IntersectionObserver(([e]) => { const was = on; on = e.isIntersecting; if (on && !was) { last = performance.now(); requestAnimationFrame(tick); } }, { rootMargin: '80px' }).observe(canvas);
  return () => { if (w) paint(performance.now()); };
}
export { seeded } from './art-static.ts';
