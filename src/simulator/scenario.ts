import { TODAY, type Scenario } from '../sim/engine.ts';

const KEY = (city: string) => `streets:${city}`;
const clone = <T>(x: T): T => structuredClone(x);
export const fresh = (hour = 7): Scenario => ({ ...clone(TODAY), hour });

/** Accept only what a scenario can hold: links are typed by strangers */
export function sanitize(raw: unknown, links: number, nodes: number): Scenario | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, any>, s = fresh(), num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const pt = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && Math.abs(v) <= 180);
  const text = (t: unknown) => String(t ?? '').slice(0, 60);
  s.hour = Math.round(num(r.hour, 0, 23, 7)); s.plates = r.plates !== false;
  for (const k of ['carLevel', 'motoLevel', 'truckLevel'] as const) s[k] = num(r[k], 0, 2, 1);
  for (const [k, v] of Object.entries(r.lanes ?? {})) if (+k >= 0 && +k < links && Number.isInteger(+k) && Array.isArray(v)) s.lanes[+k] = [Math.round(num(v[0], 0, 8, 0)), Math.round(num(v[1], 0, 8, 0))];
  for (const x of (Array.isArray(r.streets) ? r.streets : []).slice(0, 60)) if (Array.isArray(x.path) && x.path.length > 1 && x.path.every(pt) && [x.a, x.b].every((n) => Number.isInteger(n) && n >= 0 && n < nodes))
    s.streets.push({ id: text(x.id), name: text(x.name), a: x.a, b: x.b, path: x.path.slice(0, 200), lanes: Math.round(num(x.lanes, 1, 6, 1)), twoWay: x.twoWay !== false, cls: ['expressway', 'primary', 'secondary', 'tertiary'].includes(x.cls) ? x.cls : 'secondary' });
  for (const x of (Array.isArray(r.lines) ? r.lines : []).slice(0, 20)) if (Array.isArray(x.path) && x.path.length > 1 && x.path.every(pt) && x.path.length === x.stations?.length && x.km?.length === x.path.length)
    s.lines.push({ id: text(x.id), ref: text(x.ref), name: text(x.name), mode: ['metro', 'tram', 'cable', 'brt'].includes(x.mode) ? x.mode : 'metro', color: /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : '#F2384B', capacity: num(x.capacity, 100, 60000, 3000), speed: num(x.speed, 5, 80, 20), headway: num(x.headway, 0.1, 30, 4), path: x.path, stations: x.stations.map((p: any, i: number) => ({ name: text(p?.name), lon: x.path[i][0], lat: x.path[i][1] })), km: x.km.map((k: unknown) => num(k, 0, 300, 0)), custom: true });
  for (const [k, v] of Object.entries(r.boost ?? {}).slice(0, 40)) s.boost[text(k)] = num(v, 0.5, 4, 1);
  s.planned = (Array.isArray(r.planned) ? r.planned : []).slice(0, 5).map(text);
  return s;
}

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const squeeze = async (b: BlobPart, s: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer());
export const toHash = async (s: Scenario) => '#s=' + b64(await squeeze(JSON.stringify(s), new CompressionStream('deflate-raw')));
export async function fromHash(hash: string): Promise<unknown> {
  const m = /[#&]s=([\w-]+)/.exec(hash);
  if (!m) return null;
  try {
    const bin = Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(await squeeze(bin, new DecompressionStream('deflate-raw'))));
  } catch { return null; }
}
export const load = (city: string): unknown => { try { return JSON.parse(localStorage.getItem(KEY(city)) ?? 'null'); } catch { return null; } };
export const save = (city: string, s: Scenario) => { try { localStorage.setItem(KEY(city), JSON.stringify(s)); } catch { /* private mode: nothing to keep */ } };

export class History {
  private past: string[] = []; private future: string[] = []; private now: string;
  constructor(s: Scenario) { this.now = JSON.stringify(s); }
  push(s: Scenario) { const j = JSON.stringify(s); if (j === this.now) return; this.past.push(this.now); if (this.past.length > 80) this.past.shift(); this.now = j; this.future = []; }
  undo(): Scenario | null { const p = this.past.pop(); if (!p) return null; this.future.push(this.now); this.now = p; return JSON.parse(p); }
  redo(): Scenario | null { const f = this.future.pop(); if (!f) return null; this.past.push(this.now); this.now = f; return JSON.parse(f); }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
}
