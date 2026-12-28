/** The metro network after dark: real routes over the real streets, with trains running. Pointing at a line lights it up. */
import { cities, DEFAULT_CITY } from '../cities/index.ts';
import { loadPack } from '../sim/pack.ts';
import type { Network, NetworkMeta, TransitLine } from '../sim/types.ts';
import { decodeShapes } from '../simulator/geometry.ts';
import { scene, still } from './art.ts';

const c = document.querySelector<HTMLCanvasElement>('#net-map')!, path = `/cities/${cities[c.dataset.city ?? DEFAULT_CITY].id}`, rows = [...document.querySelectorAll<HTMLElement>('[data-line]')];
let hot = '', started = false;
// nothing is fetched until the section is close
new IntersectionObserver(([e], o) => { if (e.isIntersecting && !started) { started = true; o.disconnect(); void start(); } }, { rootMargin: '900px' }).observe(c);

async function start() {
  const [net, lines] = await Promise.all([loadPack<NetworkMeta, Omit<Network, 'meta'>>(`${path}/network.dat`), fetch(`${path}/transit.json`).then((r) => r.json()) as Promise<(TransitLine & { planned?: boolean })[]>]);
  const pts = decodeShapes(net.shape, net.shapeStart), k = Math.cos((6.25 * Math.PI) / 180);
  const X = lines.flatMap((l) => l.path.map((p) => p[0])), Y = lines.flatMap((l) => l.path.map((p) => p[1])), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y);
  const glow = (hex: string) => { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), lift = 0.42; return `rgb(${v.map((q) => Math.round(q + (255 - q) * lift))})`; };
  let at: (lon: number, lat: number) => [number, number], back: HTMLCanvasElement, L: { id: string; name: string; color: string; planned: boolean; xy: [number, number][]; km: number[]; stops: [number, number][]; ends: [string, string]; trains: number[]; speed: number; w: number }[] = [];
  scene(c, (w, h) => {
    const s = Math.min((w * 0.8) / ((x1 - x0) * k), (h * 0.88) / (y1 - y0)), ox = w / 2 - ((x0 + x1) / 2) * k * s, oy = h / 2 + ((y0 + y1) / 2) * s; at = (a, b) => [ox + a * k * s, oy - b * s];
    const dpr = Math.min(2, devicePixelRatio); back = document.createElement('canvas'); back.width = w * dpr; back.height = h * dpr; const g = back.getContext('2d')!; g.scale(dpr, dpr); g.lineCap = 'round';
    for (const [lo, hi, width, color] of [[3, 4, 0.6, '#33456B'], [1, 2, 0.9, '#3F547F'], [0, 0, 1.6, '#4C6496']] as const) {
      g.beginPath(); for (let l = 0; l < net.meta.links; l++) if (net.linkClass[l] >= lo && net.linkClass[l] <= hi) for (let i = net.shapeStart[l]; i < net.shapeStart[l + 1]; i++) { const [x, y] = at(pts[2 * i], pts[2 * i + 1]); i === net.shapeStart[l] ? g.moveTo(x, y) : g.lineTo(x, y); }
      g.lineWidth = width; g.strokeStyle = color; g.stroke();
    }
    L = lines.map((l) => { const len = l.km[l.km.length - 1], n = Math.max(1, Math.round(len / 3.2)); // `l.km` is per station; trains need the distance at every point of the path
      const far = [0]; for (let i = 1; i < l.path.length; i++) far.push(far[i - 1] + Math.hypot((l.path[i][0] - l.path[i - 1][0]) * k, l.path[i][1] - l.path[i - 1][1]));
      return { id: l.id, name: l.name, color: glow(l.color), planned: !!l.planned, xy: l.path.map((p) => at(p[0], p[1])), km: far.map((d) => (d / far[far.length - 1]) * len), stops: l.stations.map((q) => at(q.lon, q.lat)), ends: [l.stations[0].name, l.stations[l.stations.length - 1].name], trains: l.planned ? [] : Array.from({ length: n * 2 }, (_, i) => (i / n) * len), speed: l.speed / 95, w: (l.mode === 'metro' ? 5 : l.mode === 'cable' ? 2.2 : 3.4) * Math.min(1, 0.45 + w / 1100) }; });
  }, (g, dt) => {
    g.drawImage(back, 0, 0, c.clientWidth, c.clientHeight); g.lineCap = 'round'; g.lineJoin = 'round';
    const trace = (l: (typeof L)[number]) => { g.beginPath(); l.xy.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); };
    for (const l of [...L].sort((a, b) => +(a.id === hot) - +(b.id === hot))) {
      const lit = !hot || hot === l.id, big = hot === l.id ? 1.5 : 1, len = l.km[l.km.length - 1];
      g.globalAlpha = lit ? 0.22 : 0.05; g.strokeStyle = l.color; g.lineWidth = l.w * 3.2 * big; trace(l); g.stroke();
      g.globalAlpha = lit ? 1 : 0.2; g.lineWidth = l.w * big; g.setLineDash(l.planned ? [2, 8] : []); trace(l); g.stroke(); g.setLineDash([]);
      for (const [x, y] of l.stops) { g.beginPath(); g.arc(x, y, (l.w * 0.32 + 0.9) * big, 0, 7); g.fillStyle = '#18223A'; g.fill(); g.lineWidth = 1.2; g.strokeStyle = '#fff'; g.stroke(); }
      l.trains = l.trains.map((p) => (p + dt * l.speed) % (2 * len));
      for (const p of l.trains) { const [x, y] = where(l, p > len ? 2 * len - p : p); g.beginPath(); g.arc(x, y, (l.w * 0.5 + 1.9) * big, 0, 7); g.fillStyle = '#FFF3C4'; g.fill(); }
      if (hot === l.id) { // the line under construction has numbered stops, not names
        g.font = '650 15px "Overpass Variable", sans-serif'; g.lineWidth = 5; g.strokeStyle = '#18223A'; g.fillStyle = '#fff';
        ([[l.stops[0], l.ends[0]], [l.stops[l.stops.length - 1], l.ends[1]]] as const).forEach(([[x, y], name]) => { if (/^E \d+$/.test(name)) return; const right = x < c.clientWidth * 0.6; g.textAlign = right ? 'left' : 'right'; g.strokeText(name, x + (right ? 13 : -13), y + 5); g.fillText(name, x + (right ? 13 : -13), y + 5); });
      }
    }
    g.globalAlpha = 1;
  });
  function where(l: (typeof L)[number], km: number): [number, number] { let i = 1; while (i < l.km.length - 1 && l.km[i] < km) i++; const f = (km - l.km[i - 1]) / Math.max(1e-6, l.km[i] - l.km[i - 1]), [a, b] = l.xy[i - 1], [p, q] = l.xy[i]; return [a + (p - a) * f, b + (q - b) * f]; }
}
let kept = '';
const light = (id: string) => { hot = id; rows.forEach((r) => r.classList.toggle('lit', r.dataset.line === id)); };
rows.forEach((r) => { const id = r.dataset.line!; r.onpointerenter = (e) => { if (e.pointerType === 'mouse') light(id); }; r.onpointerleave = (e) => { if (e.pointerType === 'mouse') light(kept); }; r.onclick = () => { kept = kept === id ? '' : id; light(kept); if (kept && c.getBoundingClientRect().bottom < innerHeight * 0.3) c.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' }); rows.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.line === kept))); }; r.onfocus = () => { if (r.matches(':focus-visible')) light(id); }; r.onblur = () => light(kept); });
