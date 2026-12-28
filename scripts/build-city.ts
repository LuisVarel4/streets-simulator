/**
 * Turns raw OpenStreetMap, WorldPop and survey files into the compact packs the simulator loads.
 * Usage: node scripts/build-city.ts medellin   (run scripts/fetch-city.ts first)
 */
import fs from 'node:fs';
import { fromFile } from 'geotiff';
import { ROAD_CLASSES, type RoadClass, type TransitLine, type TransitMode } from '../src/sim/types.ts';
import { Grid, dist, inRings, joinRings, lineLength, readJSON, simplify, writePack } from './lib.ts';

const city = process.argv[2] ?? 'medellin';
const RAW = `data/raw/${city}`, REF = `data/reference/${city}`, OUT = `public/cities/${city}`;
const cfg = readJSON(`${REF}/city.json`);
type Pt = [number, number];
type Way = { id: number; nodes: number[]; geometry: { lon: number; lat: number }[]; tags: Record<string, string> };

// ── Region: the municipalities of the metropolitan area ────────────────────────────────────────
const other = readJSON(`${RAW}/other.json`).elements as any[];
const ringsOf = (rel: any): number[][][] =>
  joinRings(
    rel.members
      .filter((m: any) => m.type === 'way' && m.role !== 'inner' && m.geometry)
      .map((m: any) => m.geometry.map((g: any) => [g.lon, g.lat])),
  );
const admin = (name: string, level: string) =>
  other.find((e) => e.type === 'relation' && e.tags.admin_level === level && e.tags.name === name);
const municipalities = cfg.municipalities.map((name: string) => {
  const rel = admin(name, '6');
  if (!rel) throw new Error(`No boundary for ${name}`);
  const rings = ringsOf(rel), xs = rings.flat().map((p) => p[0]), ys = rings.flat().map((p) => p[1]);
  return { name, rings, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
});
const muniAt = (lon: number, lat: number): string | undefined =>
  municipalities.find((m: any) => lon >= m.box[0] && lon <= m.box[2] && lat >= m.box[1] && lat <= m.box[3] && inRings(lon, lat, m.rings))?.name;

// ── Roads ──────────────────────────────────────────────────────────────────────────────────────
const CLASS: Record<string, RoadClass> = {
  motorway: 'expressway', trunk: 'expressway', primary: 'primary', secondary: 'secondary', tertiary: 'tertiary',
  unclassified: 'minor', motorway_link: 'ramp', trunk_link: 'ramp', primary_link: 'ramp', secondary_link: 'ramp', tertiary_link: 'ramp',
};
const DEFAULTS: Record<RoadClass, { oneway: number; twoway: number; speed: number }> = cfg.roadDefaults;

const allWays = (readJSON(`${RAW}/roads.json`).elements as Way[]).filter((w) => {
  if (/^(no|private)$/.test(w.tags.access ?? '') || w.tags.area === 'yes') return false;
  const g = w.geometry[w.geometry.length >> 1];
  return muniAt(g.lon, g.lat) !== undefined;
});
const simWays = allWays.filter((w) => CLASS[w.tags.highway]);
const names: string[] = [''];
const nameIdx = new Map([['', 0]]);
const nameOf = (t: Record<string, string>) => {
  const n = t.name ?? t.ref ?? '';
  if (!nameIdx.has(n)) nameIdx.set(n, names.push(n) - 1);
  return nameIdx.get(n)!;
};

const use = new Map<number, number>();
for (const w of simWays) w.nodes.forEach((n, i) => use.set(n, (use.get(n) ?? 0) + (i === 0 || i === w.nodes.length - 1 ? 2 : 1)));

type Link = { a: number; b: number; pts: number[][]; cls: RoadClass; f: number; r: number; speed: number; name: number };
let links: Link[] = [];
for (const w of simWays) {
  const t = w.tags, cls = CLASS[t.highway], d = DEFAULTS[cls];
  const oneway = t.oneway === 'yes' || t.oneway === '-1' || t.junction === 'roundabout' || t.highway === 'motorway';
  const tagged = Number.parseInt(t.lanes ?? '', 10);
  let f: number, r: number;
  if (oneway) (f = Math.min(6, tagged || d.oneway)), (r = 0);
  else {
    f = Number.parseInt(t['lanes:forward'] ?? '', 10) || Math.max(1, Math.round((tagged || d.twoway * 2) / 2));
    r = Number.parseInt(t['lanes:backward'] ?? '', 10) || Math.max(1, Math.floor((tagged || d.twoway * 2) / 2));
  }
  const pts = w.geometry.map((g) => [g.lon, g.lat]);
  const nodes = w.nodes.slice();
  if (t.oneway === '-1') pts.reverse(), nodes.reverse();
  let from = 0;
  for (let i = 1; i < nodes.length; i++)
    if (i === nodes.length - 1 || use.get(nodes[i])! > 1) {
      links.push({ a: nodes[from], b: nodes[i], pts: pts.slice(from, i + 1), cls, f, r, speed: d.speed, name: nameOf(t) });
      from = i;
    }
}
console.log(`${allWays.length} streets, ${simWays.length} on the main network, ${links.length} raw links`);

// Keep the largest strongly connected component so every trip has a way there and back
function largestSCC(ls: Link[]) {
  const id = new Map<number, number>();
  const at = (n: number) => id.get(n) ?? (id.set(n, id.size), id.size - 1);
  const fw: number[][] = [], bw: number[][] = [];
  for (const l of ls) {
    const a = at(l.a), b = at(l.b);
    if (l.f) (fw[a] ??= []).push(b), (bw[b] ??= []).push(a);
    if (l.r) (fw[b] ??= []).push(a), (bw[a] ??= []).push(b);
  }
  const N = id.size, seen = new Uint8Array(N), order: number[] = [];
  for (let s = 0; s < N; s++) {
    if (seen[s]) continue;
    seen[s] = 1;
    const st: [number, number][] = [[s, 0]];
    while (st.length) {
      const top = st[st.length - 1], nb = fw[top[0]] ?? [];
      if (top[1] < nb.length) { const v = nb[top[1]++]; if (!seen[v]) (seen[v] = 1), st.push([v, 0]); }
      else order.push(top[0]), st.pop();
    }
  }
  const comp = new Int32Array(N).fill(-1);
  let best = -1, bestN = 0, c = 0;
  for (const s of order.reverse()) {
    if (comp[s] >= 0) continue;
    let n = 0; const st = [s]; comp[s] = c;
    while (st.length) { const u = st.pop()!; n++; for (const v of bw[u] ?? []) if (comp[v] < 0) (comp[v] = c), st.push(v); }
    if (n > bestN) (bestN = n), (best = c);
    c++;
  }
  return ls.filter((l) => comp[at(l.a)] === best && comp[at(l.b)] === best);
}
links = largestSCC(links);

// Merge chains through nodes that are not real junctions
{
  const inc = new Map<number, Set<Link>>();
  const add = (n: number, l: Link) => (inc.get(n) ?? inc.set(n, new Set()).get(n)!).add(l);
  const live = new Set(links);
  for (const l of links) add(l.a, l), add(l.b, l);
  const flip = (l: Link) => { [l.a, l.b] = [l.b, l.a]; [l.f, l.r] = [l.r, l.f]; l.pts.reverse(); };
  for (const [n, set] of inc) {
    if (set.size !== 2) continue;
    const [p, q] = [...set];
    if (p.a === p.b || q.a === q.b) continue;
    if (p.b !== n) flip(p);
    if (q.a !== n) flip(q);
    if (p.cls !== q.cls || p.name !== q.name || p.f !== q.f || p.r !== q.r || p.a === q.b) continue;
    p.pts = p.pts.concat(q.pts.slice(1));
    live.delete(q);
    inc.get(q.b)!.delete(q); inc.get(q.b)!.add(p);
    p.b = q.b; set.clear();
  }
  links = [...live];
  for (const l of links) if (!l.f) flip(l); // one-way links always run a→b
}

const nodeId = new Map<number, number>(), nodeLon: number[] = [], nodeLat: number[] = [];
const node = (osm: number, p: number[]) => {
  if (!nodeId.has(osm)) nodeId.set(osm, nodeLon.push(p[0]) - 1), nodeLat.push(p[1]);
  return nodeId.get(osm)!;
};
const Q = 1e5;
function packShapes(lines: number[][][], tol: number) {
  const start = new Uint32Array(lines.length + 1), out: number[] = [];
  lines.forEach((l, i) => {
    let px = 0, py = 0;
    for (const p of simplify(l, tol)) {
      const x = Math.round(p[0] * Q), y = Math.round(p[1] * Q);
      out.push(x - px, y - py); (px = x), (py = y);
    }
    start[i + 1] = out.length / 2;
  });
  return { start, shape: Int32Array.from(out) };
}
const L = links.length;
const linkA = new Uint32Array(L), linkB = new Uint32Array(L), linkLen = new Float32Array(L);
links.forEach((l, i) => {
  linkA[i] = node(l.a, l.pts[0]); linkB[i] = node(l.b, l.pts[l.pts.length - 1]);
  linkLen[i] = Math.max(8, lineLength(l.pts));
});
{
  const { start, shape } = packShapes(links.map((l) => l.pts), 3);
  writePack(`${OUT}/network.dat`, { nodes: nodeLon.length, links: L, names }, {
    nodeLon: Float32Array.from(nodeLon), nodeLat: Float32Array.from(nodeLat), linkA, linkB, linkLen,
    linkClass: Uint8Array.from(links, (l) => ROAD_CLASSES.indexOf(l.cls)),
    linkSpeed: Uint8Array.from(links, (l) => l.speed),
    lanesF: Uint8Array.from(links, (l) => l.f), lanesB: Uint8Array.from(links, (l) => l.r),
    linkName: Uint16Array.from(links, (l) => l.name), shapeStart: start, shape,
  });
}
const simKm = linkLen.reduce((s, x) => s + x, 0) / 1000;
console.log(`network: ${nodeLon.length} junctions, ${L} links, ${simKm.toFixed(0)} km`);

// Local streets: drawn, not simulated
const localWays = allWays.filter((w) => !CLASS[w.tags.highway] && w.tags.highway !== 'busway');
{
  const ln: string[] = [''], ix = new Map([['', 0]]);
  const { start, shape } = packShapes(localWays.map((w) => w.geometry.map((g) => [g.lon, g.lat])), 4);
  const name = Uint16Array.from(localWays, (w) => {
    const n = w.tags.name ?? '';
    if (!ix.has(n)) ix.set(n, ln.push(n) - 1);
    return ix.get(n)!;
  });
  writePack(`${OUT}/local.dat`, { names: ln }, { shapeStart: start, shape, name });
}
const localKm = localWays.reduce((s, w) => s + lineLength(w.geometry.map((g) => [g.lon, g.lat])), 0) / 1000;

// ── Zones: survey macrozones, subdivided around where people live and work ─────────────────────
const macro = fs.readFileSync(`${REF}/eod2025_macrozonas.csv`, 'utf8').trim().split(/\r?\n/).slice(1)
  .map((r) => r.split(',')).filter((r) => r[4])
  .map(([id, muni, name, kind, lat, lon]) => ({ id: +id, muni, name, kind, lat: +lat, lon: +lon }));
const urban = { Medellín: ringsOf(admin('Perímetro Urbano Medellín', '7')) } as Record<string, number[][][]>;
const rural = macro.filter((m) => m.name.startsWith('Corregimiento')).map((m) => ({ id: m.id, rings: ringsOf(admin(m.name.replace('Corregimiento ', ''), '7')) }));
const macroAt = (lon: number, lat: number) => {
  const muni = muniAt(lon, lat);
  if (!muni) return 0;
  const inUrban = macro.filter((m) => m.muni === muni && m.kind === 'Urbano').map((m) => ({ m, d: dist(lon, lat, m.lon, m.lat) })).sort((a, b) => a.d - b.d);
  if (urban[muni]) {
    if (inRings(lon, lat, urban[muni])) return inUrban[0].m.id;
    const c = rural.find((r) => inRings(lon, lat, r.rings));
    if (c) return c.id;
  } else {
    const near = macro.filter((m) => m.muni === muni && m.kind === 'Rural').sort((a, b) => dist(lon, lat, a.lon, a.lat) - dist(lon, lat, b.lon, b.lat));
    if (near.length && inUrban[0].d > cfg.urbanRadius) return near[0].id;
  }
  return inUrban[0].m.id;
};

// People: WorldPop 1 km counts spread over the street corners inside each cell
const img = await (await fromFile(`${RAW}/col.tif`)).getImage();
const [ox, oy] = img.getOrigin(), [rx, ry] = img.getResolution();
const [W, S, E, N] = cfg.bbox;
const x0 = Math.floor((W - ox) / rx), y0 = Math.floor((N - oy) / ry), x1 = Math.ceil((E - ox) / rx), y1 = Math.ceil((S - oy) / ry);
const ras = (await img.readRasters({ window: [x0, y0, x1, y1] }))[0] as Float32Array;
type P = { lon: number; lat: number; pop: number; act: number; m: number };
const pts: P[] = [], cell = new Map<number, P[]>();
const seenNode = new Set<number>();
for (const w of allWays)
  for (const i of [0, w.nodes.length - 1]) {
    if (seenNode.has(w.nodes[i])) continue;
    seenNode.add(w.nodes[i]);
    const { lon, lat } = w.geometry[i], m = macroAt(lon, lat);
    if (!m) continue;
    const p = { lon, lat, pop: 0, act: 0, m };
    pts.push(p);
    const k = Math.floor((lat - oy) / ry - y0) * (x1 - x0) + Math.floor((lon - ox) / rx - x0);
    (cell.get(k) ?? cell.set(k, []).get(k)!).push(p);
  }
for (const [k, ps] of cell) for (const p of ps) p.pop += Math.max(0, ras[k] || 0) / ps.length;
const totalPop = pts.reduce((s, p) => s + p.pop, 0);

// Activities: shops, offices, schools, hospitals… weighted by how many trips each kind draws
const grid = new Grid(pts.map((p) => p.lon), pts.map((p) => p.lat));
const W8: Record<string, number> = cfg.activityWeights;
for (const e of readJSON(`${RAW}/poi.json`).elements) {
  const lon = e.lon ?? e.center?.lon, lat = e.lat ?? e.center?.lat, t = e.tags ?? {};
  const near = lon && grid.nearest(lon, lat, 1, undefined, 4)[0];
  if (!near) continue;
  pts[near[1]].act += W8[t.amenity] ?? (t.office ? W8.office : t.shop === 'mall' ? W8.mall : t.shop ? W8.shop : t.landuse ? W8.landuse : t.building ? W8.building : 1);
}
const totalAct = pts.reduce((s, p) => s + p.act, 0);
for (const p of pts) p.act *= totalPop / totalAct;

const od = fs.readFileSync(`${REF}/matriz_od_macrozonas.csv`, 'utf8').trim().split(/\r?\n/).slice(1).map((r) => r.split(',').map(Number));
const macroTrips = new Map<number, number>();
for (const [i, , t] of od) macroTrips.set(i, (macroTrips.get(i) ?? 0) + t);

type Z = { lon: number; lat: number; pop: number; act: number; m: number };
const zones: Z[] = [];
for (const m of macro) {
  const ps = pts.filter((p) => p.m === m.id), w = (p: P) => p.pop * 0.6 + p.act * 0.4 + 0.01;
  if (!ps.length) { zones.push({ lon: m.lon, lat: m.lat, pop: 1, act: 1, m: m.id }); continue; }
  const k = Math.max(1, Math.min(9, Math.round((macroTrips.get(m.id) ?? 0) / cfg.tripsPerZone)));
  // k-means, seeded deterministically by farthest point
  let c = [[m.lon, m.lat]];
  if (k > 1) {
    c = [[ps.reduce((a, b) => (w(a) > w(b) ? a : b)).lon, ps.reduce((a, b) => (w(a) > w(b) ? a : b)).lat]];
    while (c.length < k) {
      const far = ps.map((p) => ({ p, d: Math.min(...c.map((q) => dist(p.lon, p.lat, q[0], q[1]))) * Math.sqrt(w(p)) })).reduce((a, b) => (a.d > b.d ? a : b)).p;
      c.push([far.lon, far.lat]);
    }
  }
  let own: number[] = [];
  for (let it = 0; it < 25; it++) {
    own = ps.map((p) => c.reduce((b, q, i) => { const d = dist(p.lon, p.lat, q[0], q[1]); return d < b[0] ? [d, i] : b; }, [Infinity, 0])[1]);
    c = c.map((q, i) => {
      let sx = 0, sy = 0, s = 0;
      ps.forEach((p, j) => { if (own[j] === i) (sx += p.lon * w(p)), (sy += p.lat * w(p)), (s += w(p)); });
      return s ? [sx / s, sy / s] : q;
    });
  }
  c.forEach((q, i) => {
    const mine = ps.filter((_, j) => own[j] === i);
    if (mine.length) zones.push({ lon: q[0], lat: q[1], pop: mine.reduce((s, p) => s + p.pop, 0) + 1, act: mine.reduce((s, p) => s + p.act, 0) + 1, m: m.id });
  });
}
const Zn = zones.length;

// Survey matrix → zones. Within a pair of macrozones, trips follow people × activities and fade with distance.
const byMacro = new Map<number, number[]>();
zones.forEach((z, i) => (byMacro.get(z.m) ?? byMacro.set(z.m, []).get(z.m)!).push(i));
const all = new Float64Array(Zn * Zn), D = new Float32Array(Zn * Zn);
for (let i = 0; i < Zn; i++) for (let j = 0; j < Zn; j++)
  D[i * Zn + j] = i === j ? 450 : Math.max(450, dist(zones[i].lon, zones[i].lat, zones[j].lon, zones[j].lat) * 1.3);
let unplaced = 0;
const out = new Float64Array(Zn * Zn);
for (const [I, J, t] of od) {
  const zi = byMacro.get(I), zj = byMacro.get(J);
  if (!zi || !zj) { unplaced += t; continue; }
  let s = 0;
  const each = (fn: (k: number, w: number, share: number, rev: number) => void) => {
    for (const i of zi) for (const j of zj) {
      const o = zones[i].pop * zones[j].act, r = zones[j].pop * zones[i].act;
      fn(i * Zn + j, (o + r) * Math.exp(-D[i * Zn + j] / cfg.tripDecay), o / (o + r), j * Zn + i);
    }
  };
  each((_, w) => (s += w));
  each((k, w, share, rev) => { const v = (t * w) / s; all[k] += v; out[k] += (v * share) / 2; out[rev] += (v * (1 - share)) / 2; });
}
// Walking and cycling: 33.6 % of trips, concentrated in the short ones
const walkShare = cfg.nonMotorisedShare;
let lo = 50, hi = 20000;
for (let it = 0; it < 50; it++) {
  const s = (lo + hi) / 2; let walk = 0, tot = 0;
  for (let k = 0; k < all.length; k++) (walk += all[k] * Math.exp(-((D[k] / s) ** 1.5))), (tot += all[k]);
  walk / tot > walkShare ? (hi = s) : (lo = s);
}
let motorised = 0;
const outM = new Float32Array(Zn * Zn);
for (let k = 0; k < out.length; k++) (outM[k] = out[k] * 2 * (1 - Math.exp(-((D[k] / lo) ** 1.5)))), (motorised += outM[k]);
console.log(`${Zn} zones, population ${Math.round(totalPop)}, ${Math.round(motorised)} motorised trips/day, walking scale ${lo.toFixed(0)} m, ${Math.round(unplaced)} trips without a zone`);

// Connectors: the nearest junctions, preferring ordinary streets over expressways and ramps
const expressOnly = new Uint8Array(nodeLon.length).fill(1);
links.forEach((l, i) => { if (l.cls !== 'expressway' && l.cls !== 'ramp') expressOnly[linkA[i]] = expressOnly[linkB[i]] = 0; });
const ngrid = new Grid(nodeLon, nodeLat);
const conStart = new Uint32Array(Zn + 1), conNode: number[] = [], conMin: number[] = [];
zones.forEach((z, i) => {
  const near = ngrid.nearest(z.lon, z.lat, 24, (n) => !expressOnly[n], 60), pick: [number, number][] = [];
  for (const c of near) // spread them out so traffic does not pile onto one corner
    if (pick.length < 5 && pick.every((p) => dist(nodeLon[p[1]], nodeLat[p[1]], nodeLon[c[1]], nodeLat[c[1]]) > 120)) pick.push(c);
  for (const [d, n] of pick) conNode.push(n), conMin.push(((d * 1.3) / 1000 / 15) * 60);
  conStart[i + 1] = conNode.length;
});

const ind = readJSON(`${REF}/eod2025_indicadores.json`).indicadores;
const hourly = (id: number) => { const a = Array(24).fill(0); for (const g of ind[id].grupos) a[+g.criterio] = Math.round(g.valor); return a; };
const byMode = Object.fromEntries(ind[27].grupos.map((g: any) => [g.criterio, g.valor]));
writePack(`${OUT}/demand.dat`, {
  zones: Zn,
  zoneNames: zones.map((z) => { const m = macro.find((x) => x.id === z.m)!; return m.muni === 'Medellín' ? m.name.replace('Corregimiento ', '') : /^(Urbana|Rural) \D/.test(m.name) ? m.muni : `${m.muni}, ${m.name}`; }),
  hours: { private: hourly(17), public: hourly(18), informal: hourly(16) },
  outbound: cfg.outboundShare,
  modeShare: { car: byMode['Automóvil'], moto: byMode['Motocicleta'], taxi: byMode['Taxi'], bus: byMode['TPC'], rail: byMode['Masivo'] },
  working: cfg.workingTrips,
  asc: [],
}, {
  zoneLon: Float32Array.from(zones, (z) => z.lon), zoneLat: Float32Array.from(zones, (z) => z.lat),
  zonePop: Float32Array.from(zones, (z) => z.pop), zoneAct: Float32Array.from(zones, (z) => z.act), out: outM, conStart, conNode: Uint32Array.from(conNode), conMin: Float32Array.from(conMin),
});

// ── Transit ────────────────────────────────────────────────────────────────────────────────────
const stationEls = [...readJSON(`${RAW}/l80.json`).elements, ...other].filter((e) => e.tags?.name && !e.tags.route && (e.bounds || e.lon) && (e.tags.railway || e.tags.aerialway || e.tags.public_transport));
const stationNames = stationEls.map((e) => ({ name: e.tags.name.replace(/^(Estación( de)?( del)? (Metro|Metrocable)( de)?( la)?) /, ''), lon: e.lon ?? (e.bounds.minlon + e.bounds.maxlon) / 2, lat: e.lat ?? (e.bounds.minlat + e.bounds.maxlat) / 2 }));
function project(path: Pt[], lon: number, lat: number) {
  let best = { d: Infinity, km: 0, lon, lat }, run = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1], [bx, by] = path[i], k = Math.cos((ay * Math.PI) / 180);
    const dx = (bx - ax) * k, dy = by - ay, L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((lon - ax) * k * dx + (lat - ay) * dy) / L2)) : 0;
    const x = ax + (bx - ax) * t, y = ay + (by - ay) * t, d = dist(lon, lat, x, y), seg = dist(ax, ay, bx, by);
    if (d < best.d) best = { d, km: (run + seg * t) / 1000, lon: x, lat: y };
    run += seg;
  }
  return best;
}
function chain(ways: Pt[][]): Pt[] {
  const left = ways.filter((w) => w.length > 1).map((w) => w.slice());
  let cur = left.shift()!;
  while (left.length) {
    let b = { d: Infinity, i: 0, end: true, flip: false };
    left.forEach((w, i) => {
      for (const [p, q, end, flip] of [[cur[cur.length - 1], w[0], true, false], [cur[cur.length - 1], w[w.length - 1], true, true], [cur[0], w[w.length - 1], false, false], [cur[0], w[0], false, true]] as [Pt, Pt, boolean, boolean][]) {
        const d = dist(p[0], p[1], q[0], q[1]);
        if (d < b.d) b = { d, i, end, flip };
      }
    });
    const [w] = left.splice(b.i, 1);
    if (b.d > 400) continue;
    if (b.flip) w.reverse();
    cur = b.end ? cur.concat(w) : w.concat(cur);
  }
  return cur;
}
/** Shortest path on the road network, favouring a named avenue; used where OSM has no transit geometry */
function followRoad(way: Pt[], prefer: RegExp): Pt[] {
  const adj: [number, number, number][][] = [];
  links.forEach((l, i) => {
    const w = linkLen[i] * (prefer.test(names[l.name]) ? 0.25 : l.cls === 'expressway' ? 3 : 1);
    (adj[linkA[i]] ??= []).push([linkB[i], w, i]); (adj[linkB[i]] ??= []).push([linkA[i], w, i]);
  });
  const res: Pt[] = [];
  for (let s = 1; s < way.length; s++) {
    const a = ngrid.nearest(...way[s - 1], 1)[0][1], b = ngrid.nearest(...way[s], 1)[0][1];
    const d = new Map([[a, 0]]), prev = new Map<number, [number, number]>(), open = new Set([a]);
    while (open.size) {
      let u = -1, bd = Infinity;
      for (const n of open) if (d.get(n)! < bd) (bd = d.get(n)!), (u = n);
      open.delete(u);
      if (u === b) break;
      for (const [v, w, i] of adj[u] ?? []) if (bd + w < (d.get(v) ?? Infinity)) d.set(v, bd + w), prev.set(v, [u, i]), open.add(v);
    }
    const seg: Pt[][] = [];
    for (let v = b; v !== a; ) { const [u, i] = prev.get(v)!; const p = links[i].pts as Pt[]; seg.unshift(linkA[i] === u ? p : p.slice().reverse()); v = u; }
    for (const p of seg) res.push(...p.slice(res.length ? 1 : 0));
  }
  return res;
}
const lines: TransitLine[] = cfg.transit.map((c: any) => {
  let path: Pt[], stations: { name: string; lon: number; lat: number }[];
  if (c.relation) {
    const rel = other.find((e) => e.id === c.relation);
    path = chain(rel.members.filter((m: any) => m.type === 'way' && m.role === '' && m.geometry).map((m: any) => m.geometry.map((g: any) => [g.lon, g.lat])));
    stations = c.stations.map((name: string) => {
      const s = stationNames.filter((x) => x.name === name || x.name === `Parque de ${name.replace('Parque ', '')}`)
        .map((x) => ({ ...x, name, d: project(path, x.lon, x.lat).d })).sort((a, b) => a.d - b.d)[0];
      const fix = c.positions?.[name];
      if (fix) return { name, lon: fix[0], lat: fix[1] };
      if (!s || s.d > 300) throw new Error(`Line ${c.ref}: station ${name} not found (${s?.d})`);
      return s;
    });
  } else {
    path = followRoad(c.via, new RegExp(c.prefer));
    const L = lineLength(path) / 1000, n = c.stationCount;
    stations = Array.from({ length: n }, (_, i) => {
      let want = (L * i) / (n - 1), at = path[0];
      for (let k = 1; k < path.length; k++) { const s = dist(...path[k - 1], ...path[k]) / 1000; if (want <= s + 1e-9) { const t = s ? want / s : 0; at = [path[k - 1][0] + (path[k][0] - path[k - 1][0]) * t, path[k - 1][1] + (path[k][1] - path[k - 1][1]) * t]; break; } want -= s; }
      return { name: c.stationNames?.[i] ?? `${c.ref} ${i + 1}`, lon: at[0], lat: at[1] };
    });
  }
  let s = stations.map((x) => ({ ...x, ...project(path, x.lon, x.lat), name: x.name }));
  if (s[0].km > s[s.length - 1].km) { path.reverse(); s = stations.map((x) => ({ ...x, ...project(path, x.lon, x.lat), name: x.name })); }
  s.forEach((x, i) => { if (i && x.km <= s[i - 1].km) throw new Error(`Line ${c.ref}: ${x.name} out of order`); });
  const simple = simplify(path, 4).map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)] as [number, number]);
  console.log(`line ${c.ref}: ${s.length} stations, ${(lineLength(path) / 1000).toFixed(2)} km`);
  return {
    id: c.ref, ref: c.ref, name: c.name, mode: c.mode as TransitMode, color: c.color, capacity: c.capacity, speed: c.speed, headway: c.headway,
    stations: s.map((x) => ({ name: x.name, lon: +x.lon.toFixed(5), lat: +x.lat.toFixed(5) })), path: simple, km: s.map((x) => +x.km.toFixed(3)),
    ...(c.approx ? { approx: c.approx } : {}), ...(c.planned ? { planned: true } : {}),
  };
});
fs.writeFileSync(`${OUT}/transit.json`, JSON.stringify(lines));

// ── Land: parks, water, municipal limits ───────────────────────────────────────────────────────
const feat = (kind: string, geometry: any, props = {}) => ({ type: 'Feature', properties: { kind, ...props }, geometry });
const round = (r: number[][]) => r.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]);
const land: any[] = [];
for (const m of municipalities) land.push(feat('municipality', { type: 'MultiLineString', coordinates: m.rings.map((r: number[][]) => round(simplify(r, 25))) }, { name: m.name }));
for (const m of municipalities) {
  const c = macro.find((x) => x.muni === m.name && x.name.startsWith('Urbana')) ?? cfg.towns[m.name];
  land.push(feat('town', { type: 'Point', coordinates: Array.isArray(c) ? c : [c.lon, c.lat] }, { name: m.name }));
}
for (const e of other.filter((e) => e.type === 'way')) {
  const t = e.tags ?? {}, g = e.geometry?.map((p: any) => [p.lon, p.lat]);
  if (!g || !muniAt(g[0][0], g[0][1])) continue;
  if (t.waterway) land.push(feat('river', { type: 'LineString', coordinates: round(simplify(g, 8)) }, { name: t.name ?? '' }));
  else if (t.natural === 'water' || t.leisure || t.landuse) {
    const closed = g[0][0] === g[g.length - 1][0]; if (!closed) continue;
    const xs = g.map((p: number[]) => p[0]), ys = g.map((p: number[]) => p[1]);
    if (dist(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)) < 90) continue;
    const s = simplify(g, 6); if (s.length >= 4) land.push(feat(t.natural === 'water' ? 'water' : 'green', { type: 'Polygon', coordinates: [round(s)] }));
  } else if (t.aeroway) land.push(feat('runway', { type: 'LineString', coordinates: round(g) }));
}
fs.writeFileSync(`${OUT}/land.json`, JSON.stringify({ type: 'FeatureCollection', features: land }));

const byClass = Object.fromEntries(ROAD_CLASSES.map((c) => [c, +(links.reduce((s, l, i) => s + (l.cls === c ? linkLen[i] : 0), 0) / 1000).toFixed(0)]));
fs.writeFileSync(`${OUT}/facts.json`, JSON.stringify({ streets: allWays.length, named: new Set(allWays.map((w) => w.tags.name).filter(Boolean)).size, simulatedKm: Math.round(simKm), localKm: Math.round(localKm), junctions: nodeLon.length, links: L, zones: Zn, population: Math.round(totalPop), kmByClass: byClass }, null, 1));
console.log(fs.readFileSync(`${OUT}/facts.json`, 'utf8'));
