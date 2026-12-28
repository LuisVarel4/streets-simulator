/** Paints the valley's relief as one map-aligned image, from public elevation tiles (Mapzen/AWS Terrain Tiles). */
import fs from 'node:fs';
import sharp from 'sharp';
import { readJSON } from './lib.ts';
const city = process.argv[2] ?? 'medellin', [W, S, E, N] = readJSON(`data/reference/${city}/city.json`).bbox, z = 12, n = 2 ** z;
const tx = (l: number) => Math.floor(((l + 180) / 360) * n), ty = (a: number) => Math.floor(((1 - Math.asinh(Math.tan((a * Math.PI) / 180)) / Math.PI) / 2) * n);
const x0 = tx(W), x1 = tx(E), y0 = ty(N), y1 = ty(S), cols = x1 - x0 + 1, rows = y1 - y0 + 1, w = cols * 256, h = rows * 256, H = new Float32Array(w * h);
await Promise.all(Array.from({ length: cols * rows }, async (_, k) => {
  const i = k % cols, j = (k / cols) | 0;
  const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x0 + i}/${y0 + j}.png`);
  if (!res.ok) throw new Error(`tile ${i},${j}: ${res.status}`);
  const { data, info } = await sharp(Buffer.from(await res.arrayBuffer())).raw().toBuffer({ resolveWithObject: true });
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const p = (y * 256 + x) * info.channels; H[(j * 256 + y) * w + i * 256 + x] = data[p] * 256 + data[p + 1] + data[p + 2] / 256 - 32768; }
}));
const out = Buffer.alloc(w * h * 4), m = 38; // metres per pixel at this latitude
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * Math.max(0, Math.min(1, t)));
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const at = (dx: number, dy: number) => H[Math.min(h - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx))];
  const gx = (at(1, 0) - at(-1, 0)) / (2 * m), gy = (at(0, 1) - at(0, -1)) / (2 * m), len = Math.hypot(gx * 1.4, gy * 1.4, 1);
  const light = (gx * 1.4 * 0.5 + gy * 1.4 * 0.5 + 0.707) / len; // sun in the north-west
  const alt = at(0, 0);
  // warm valley floor, faint green mountains: the palette's cream, sand and sage
  const base = mix([255, 250, 238], [226, 226, 204], (alt - 1600) / 1100);
  const c = light < 0.707 ? mix(base, [150, 140, 118], (0.707 - light) * 0.75) : mix(base, [255, 255, 250], (light - 0.707) * 1.6);
  const i = (y * w + x) * 4, edge = Math.min(1, Math.min(x, y, w - 1 - x, h - 1 - y) / (0.12 * w)); // melts into the page instead of ending in a hard border
  c.forEach((v, j) => (out[i + j] = v)); out[i + 3] = 255 * edge * edge * (3 - 2 * edge);
}
await sharp(out, { raw: { width: w, height: h, channels: 4 } }).blur(0.6).webp({ quality: 62 }).toFile(`public/cities/${city}/relief.webp`);
const lon = (x: number) => (x / n) * 360 - 180, lat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
console.log((fs.statSync(`public/cities/${city}/relief.webp`).size / 1024).toFixed(0) + ' KB', 'corners', [lon(x0), lat(y0), lon(x1 + 1), lat(y1 + 1)].map((v) => +v.toFixed(6)));
