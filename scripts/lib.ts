import fs from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { decodePack, encodePack, type Packable } from '../src/sim/pack.ts';

export const readJSON = (p: string) => JSON.parse(fs.readFileSync(p, 'utf8'));
export function writePack(path: string, meta: unknown, arrays: Record<string, Packable>) {
  const gz = gzipSync(encodePack(meta, arrays), { level: 9 });
  fs.writeFileSync(path, gz);
  console.log(`${path}  ${(gz.length / 1024).toFixed(0)} KB`);
}
export function readPack<M, A>(path: string): { meta: M } & A {
  const b = gunzipSync(fs.readFileSync(path));
  return decodePack<M, A>(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
}

const R = 6371008.8;
const rad = Math.PI / 180;
export const dist = (aLon: number, aLat: number, bLon: number, bLat: number) => {
  const x = (bLon - aLon) * rad * Math.cos(((aLat + bLat) / 2) * rad);
  const y = (bLat - aLat) * rad;
  return Math.sqrt(x * x + y * y) * R;
};
export const lineLength = (p: number[][]) => {
  let s = 0;
  for (let i = 1; i < p.length; i++) s += dist(p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]);
  return s;
};

/** Douglas–Peucker, tolerance in metres */
export function simplify(pts: number[][], tol: number): number[][] {
  if (pts.length < 3) return pts;
  const k = Math.cos(pts[0][1] * rad) * rad * R, ky = rad * R;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = pts[a][0] * k, ay = pts[a][1] * ky;
    const dx = pts[b][0] * k - ax, dy = pts[b][1] * ky - ay;
    const L = dx * dx + dy * dy;
    let best = tol, at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] * k - ax, py = pts[i][1] * ky - ay;
      const t = L ? Math.max(0, Math.min(1, (px * dx + py * dy) / L)) : 0;
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > best) (best = d), (at = i);
    }
    if (at > 0) (keep[at] = 1), stack.push([a, at], [at, b]);
  }
  return pts.filter((_, i) => keep[i]);
}

export function inRings(lon: number, lat: number, rings: number[][][]) {
  let inside = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  return inside;
}

/** Join OSM multipolygon members into closed rings */
export function joinRings(ways: number[][][]): number[][][] {
  const rings: number[][][] = [];
  const left = ways.map((w) => w.slice());
  const key = (p: number[]) => p[0].toFixed(7) + ',' + p[1].toFixed(7);
  while (left.length) {
    const ring = left.pop()!;
    let grew = true;
    while (grew && key(ring[0]) !== key(ring[ring.length - 1])) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const w = left[i], end = key(ring[ring.length - 1]);
        if (key(w[0]) === end) ring.push(...w.slice(1));
        else if (key(w[w.length - 1]) === end) ring.push(...w.slice(0, -1).reverse());
        else continue;
        left.splice(i, 1);
        grew = true;
        break;
      }
    }
    rings.push(ring);
  }
  return rings;
}

/** Spatial hash for nearest-point queries */
export class Grid {
  cells = new Map<number, number[]>();
  lon: ArrayLike<number>; lat: ArrayLike<number>; size: number;
  constructor(lon: ArrayLike<number>, lat: ArrayLike<number>, size = 0.004) {
    this.lon = lon; this.lat = lat; this.size = size;
    for (let i = 0; i < lon.length; i++) {
      const k = this.key(Math.floor(lon[i] / size), Math.floor(lat[i] / size));
      const c = this.cells.get(k);
      c ? c.push(i) : this.cells.set(k, [i]);
    }
  }
  key(x: number, y: number) { return x * 1e6 + y; }
  nearest(lon: number, lat: number, n: number, ok: (i: number) => boolean = () => true, maxRing = 25) {
    const cx = Math.floor(lon / this.size), cy = Math.floor(lat / this.size);
    let found: [number, number][] = [];
    for (let r = 0; r <= maxRing; r++) {
      for (let x = cx - r; x <= cx + r; x++)
        for (let y = cy - r; y <= cy + r; y++) {
          if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== r) continue;
          for (const i of this.cells.get(this.key(x, y)) ?? [])
            if (ok(i)) found.push([dist(lon, lat, this.lon[i], this.lat[i]), i]);
        }
      if (found.length >= n && r > 0) break;
    }
    return found.sort((a, b) => a[0] - b[0]).slice(0, n);
  }
}
