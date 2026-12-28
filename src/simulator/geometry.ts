import type { Network } from '../sim/types.ts';

export type LngLat = [number, number];
/** Undo the delta encoding used for street shapes */
export function decodeShapes(shape: Int32Array, start: Uint32Array): Float64Array {
  const out = new Float64Array(shape.length);
  for (let l = 0; l + 1 < start.length; l++) {
    let x = 0, y = 0;
    for (let i = start[l]; i < start[l + 1]; i++) { x += shape[2 * i]; y += shape[2 * i + 1]; out[2 * i] = x / 1e5; out[2 * i + 1] = y / 1e5; }
  }
  return out;
}
export const slice = (pts: Float64Array, a: number, b: number): LngLat[] => {
  const o: LngLat[] = [];
  for (let i = a; i < b; i++) o.push([pts[2 * i], pts[2 * i + 1]]);
  return o;
};
export const metres = (a: LngLat, b: LngLat) => Math.hypot((b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180)), b[1] - a[1]) * 111195;
export const lengthKm = (p: LngLat[]) => p.reduce((s, q, i) => (i ? s + metres(p[i - 1], q) / 1000 : 0), 0);

/**
 * Groups links into streets: same name and connected, tolerating small gaps such as interchanges.
 * Names repeat across municipalities, so the name alone is not enough. Returns a street id per link (−1 if unnamed).
 */
export function streetIds(net: Network): Int32Array {
  const id = new Int32Array(net.meta.links).fill(-1), byName = new Map<number, number[]>();
  for (let l = 0; l < net.meta.links; l++) if (net.linkName[l]) (byName.get(net.linkName[l]) ?? byName.set(net.linkName[l], []).get(net.linkName[l])!).push(l);
  const near = (m: number, n: number) => m === n || (Math.abs(net.nodeLat[m] - net.nodeLat[n]) < 0.004 && metres([net.nodeLon[m], net.nodeLat[m]], [net.nodeLon[n], net.nodeLat[n]]) < 420);
  const touch = (a: number, b: number) => near(net.linkA[a], net.linkA[b]) || near(net.linkA[a], net.linkB[b]) || near(net.linkB[a], net.linkA[b]) || near(net.linkB[a], net.linkB[b]);
  let next = 0;
  for (const same of byName.values()) {
    const left = new Set(same);
    for (const seed of same) {
      if (!left.delete(seed)) continue;
      id[seed] = next;
      for (const queue = [seed]; queue.length; ) { const q = queue.pop()!; for (const l of left) if (touch(q, l)) left.delete(l), (id[l] = next), queue.push(l); }
      next++;
    }
  }
  return id;
}
