/**
 * Draws the still maps of the landing page (public/img/map-*.webp). For each example scenario: streets that empty in blue,
 * streets that fill up in pink, the street or line that was changed in yellow. Usage: node scripts/build-maps.ts medellin [scenario]
 */
import fs from 'node:fs';
import sharp from 'sharp';
import { cities } from '../src/cities/index.ts';
import type { TransitLine } from '../src/sim/types.ts';
import { decodeShapes } from '../src/simulator/geometry.ts';
import { linksNamed, run, widen } from '../tests/helpers.ts';
import { readJSON, readPack } from './lib.ts';

const [, , id = 'medellin', only] = process.argv, dir = `public/cities/${id}`, city = cities[id];
const net = readPack(`${dir}/network.dat`) as any, local = readPack(`${dir}/local.dat`) as any, transit = readJSON(`${dir}/transit.json`) as TransitLine[];
const main = decodeShapes(net.shape, net.shapeStart), side = decodeShapes(local.shape, local.shapeStart), L = net.meta.links as number;
const a80 = linksNamed(/^(Avenida|Carrera) 80$/), regional = linksNamed(/^Avenida Regional/);
const S: Record<string, { change: any; mark?: number[]; line?: string; cut?: boolean; view: [number, number, number] }> = {
  fewerCars: { change: { carLevel: 0.8 }, view: [-75.578, 6.235, 0.125] },
  metro80: { change: { planned: ['E'] }, line: 'E', view: [-75.592, 6.243, 0.1] },
  lane80: { change: { lanes: widen(a80, 1) }, mark: a80, view: [-75.592, 6.243, 0.1] },
  plates: { change: { plates: false }, view: [-75.578, 6.235, 0.125] },
  closeRegional: { change: { lanes: Object.fromEntries(regional.map((l) => [l, [0, 0]])) }, mark: regional, cut: true, view: [-75.578, 6.225, 0.125] },
};
const W = 720, H = 900, WIDTH = [5, 3.6, 2.9, 2.2, 1.5, 2], k = Math.cos((city.center[1] * Math.PI) / 180);
fs.mkdirSync('public/img', { recursive: true });
const save = async (svg: string, name: string) => { const i = await sharp(Buffer.from(svg)).webp({ quality: 80 }).toFile(`public/img/map-${name}.webp`); console.log(name, `${i.width}×${i.height}`, `${(i.size / 1024).toFixed(0)} KB`); };
for (const [name, s] of Object.entries(S)) {
  if (only && only !== name) continue;
  const [cx, cy, tall] = s.view, z = H / tall, at = (lon: number, lat: number) => [W / 2 + (lon - cx) * k * z, H / 2 - (lat - cy) * z];
  const trace = (p: Float64Array, st: Uint32Array, l: number) => { let d = '', seen = false; for (let i = st[l]; i < st[l + 1]; i++) { const [x, y] = at(p[2 * i], p[2 * i + 1]); if (x > -9 && x < W + 9 && y > -9 && y < H + 9) seen = true; d += `${i === st[l] ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`; } return seen ? d : ''; };
  const before = run({ hour: 7 }, 24), after = run({ hour: 7, ...s.change }, 24), groups = new Map<string, string>(); let quiet = '';
  for (let l = 0; l + 1 < local.shapeStart.length; l++) quiet += trace(side, local.shapeStart, l);
  for (let l = 0; l < L; l++) {
    // vehicles gained or lost, both directions together, as a share of what the street can carry
    const d = Math.max(after.ratio[2 * l], after.ratio[2 * l + 1]) - Math.max(before.ratio[2 * l], before.ratio[2 * l + 1]), size = Math.abs(d), tone = size < 0.03 ? 0 : (size < 0.08 ? 1 : size < 0.16 ? 2 : 3) * Math.sign(d);
    const key = `${tone}|${WIDTH[net.linkClass[l]]}`; groups.set(key, (groups.get(key) ?? '') + trace(main, net.shapeStart, l));
  }
  const TONE: Record<string, string> = { '-3': '#1A74C4', '-2': '#35A7FF', '-1': '#8CCBFF', '0': '#C3D5E6', '1': '#FFB1B6', '2': '#FF5964', '3': '#D92F45' };
  const order = [...groups].sort(([a], [b]) => Math.abs(+a.split('|')[0]) - Math.abs(+b.split('|')[0]));
  const marked = s.mark ? s.mark.map((l) => trace(main, net.shapeStart, l)).join('') : s.line ? transit.find((x) => x.id === s.line)!.path.map((p, i) => `${i ? 'L' : 'M'}${at(p[0], p[1]).map((v) => v.toFixed(1)).join(' ')}`).join('') : '';
  const top = marked && (s.cut ? `<path d="${marked}" stroke="#12263A" stroke-width="9"/><path d="${marked}" stroke="#FFE74C" stroke-width="5" stroke-dasharray="9 11"/>` : `<path d="${marked}" stroke="#12263A" stroke-width="13"/><path d="${marked}" stroke="#FFE74C" stroke-width="8"/>`);
  await save(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect width="${W}" height="${H}" fill="#EDF6FF"/><path d="${quiet}" stroke="#D6E4F1" stroke-width="1"/>${order.map(([key, d]) => { const [t, w] = key.split('|'); return `<path d="${d}" stroke="${TONE[t]}" stroke-width="${+w + (+t ? 1.2 : 0)}"/>`; }).join('')}${top}</svg>`, name);
}
