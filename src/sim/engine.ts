/**
 * Traffic model: who travels where, by which mode, along which streets, for one hour of a weekday.
 *
 *  1. Demand      – motorised trips between zones for the chosen hour (EOD 2025 survey).
 *  2. Mode choice – multinomial logit over car, moto, taxi, bus and rail, driven by travel time.
 *  3. Assignment  – user equilibrium: everyone takes the quickest route given everyone else's choice.
 *                   Street delay follows the BPR curve; solved with Frank–Wolfe steps.
 *
 * No DOM and no I/O here: the same code runs in the browser worker, in the build scripts and in tests.
 */
import type { Demand, Network, RoadClass, TransitLine } from './types.ts';
import { ROAD_CLASSES } from './types.ts';

export const PARAMS = {
  /** car-equivalents per lane per hour, by class. Below textbook values where signals and stops eat green time. */
  laneCapacity: { expressway: 1750, primary: 1000, secondary: 820, tertiary: 520, minor: 300, ramp: 1150 } as Record<RoadClass, number>,
  /** extra delay when volume reaches capacity, and how sharply it grows */
  alpha: 1,
  beta: 3.2,
  /** beyond this ratio the queue grows linearly instead of exploding */
  vcKnee: 1.7,
  /** scales survey vehicle trips to match counted volumes (delivery, freight and through traffic the survey misses) */
  volumeScale: 1,
  occupancy: { car: 1.5, moto: 1.2, taxi: 1.4, bus: 28 },
  /** car-equivalents per vehicle: the ones Medellín uses in its own counts */
  pce: { car: 1, moto: 0.5, taxi: 1, bus: 2 },
  /** taxis cruising empty between fares */
  taxiEmpty: 1.35,
  /** how far freight, delivery and service trips reach */
  workingDecayKm: 6,
  /** of those car-equivalents, how the vehicles split and what each one weighs */
  workingPce: 1.45,
  /** value of a minute in the mode choice */
  theta: 0.045,
  /** minutes added for getting to the vehicle and parking or waiting */
  overhead: { car: 6, moto: 3, taxi: 6, bus: 9 },
  /** buses stop; motorcycles filter through part of the delay */
  busFactor: 1.35, motoDelayShare: 0.6,
  walkKmh: 4.6, feederKmh: 13, walkMaxKm: 1.0, accessMaxKm: 5, transferMin: 3,
  /** trips average 39 minutes, so about a third of what starts in one hour is still on the road in the next */
  carryOver: 0.33,
  /** share of plates restricted × share of those trips that really disappear (exempt roads, exempt vehicles, second car, evasion) */
  plateShare: 0.2, plateEffect: 0.7,
};
export type Params = typeof PARAMS;

/** free-flow km/h including signals and stops; the network average lands on TomTom's 34.5 km/h */
export const FREE_SPEED: Record<RoadClass, number> = { expressway: 50, primary: 36, secondary: 31, tertiary: 24, minor: 17, ramp: 30 };

export const M = 5; // car, moto, taxi, bus, rail
export const plateActive = (hour: number) => hour >= 5 && hour < 20;

export interface NewStreet { id: string; path: [number, number][]; a: number; b: number; lanes: number; twoWay: boolean; cls: RoadClass; name: string }
export interface NewLine extends TransitLine { custom?: boolean }
export interface Scenario {
  hour: number;
  plates: boolean;
  carLevel: number;
  motoLevel: number;
  truckLevel: number;
  /** link → [lanes a→b, lanes b→a] */
  lanes: Record<number, [number, number]>;
  streets: NewStreet[];
  lines: NewLine[];
  /** line id → capacity multiplier (more trains, longer trains, a second track) */
  boost: Record<string, number>;
  /** ids of built-in planned lines that are switched on */
  planned: string[];
}
export const TODAY: Scenario = { hour: 6, plates: true, carLevel: 1, motoLevel: 1, truckLevel: 1, lanes: {}, streets: [], lines: [], boost: {}, planned: [] };

export interface LineLoad { id: string; boardings: number; peakLoad: number; ratio: number }
export interface Result {
  hour: number;
  /** car-equivalents per hour on each directed edge */
  flow: Float32Array;
  /** volume / capacity per directed edge */
  ratio: Float32Array;
  /** km/h per directed edge */
  speed: Float32Array;
  stats: Stats;
  lines: LineLoad[];
  gap: number;
}
export interface Stats {
  /** average speed over everything driven, km/h */
  speed: number;
  /** same, only inside the dense core used for calibration */
  coreSpeed: number;
  freeSpeed: number;
  /** vehicles on the street at one instant */
  vehicles: number;
  carsNow: number; motosNow: number; othersNow: number;
  /** vehicle-hours lost to congestion in this hour */
  delay: number;
  /** share of street length above 90 % of capacity */
  jammedKm: number;
  /** person trips in this hour by mode */
  trips: { car: number; moto: number; taxi: number; bus: number; rail: number };
  /** mean door-to-door minutes over all motorised trips */
  minutes: number;
  driveMinutes: number;
  railMinutes: number;
  /** car-equivalent trips and car-equivalent kilometres in the hour */
  pce: number;
  vkm: number;
}

const RAD = Math.PI / 180;
const km = (aLon: number, aLat: number, bLon: number, bLat: number) =>
  Math.hypot((bLon - aLon) * Math.cos(((aLat + bLat) / 2) * RAD), bLat - aLat) * 111.195;

export interface Solved extends Result { asc: number[]; crowd: Record<string, number[]> }

/** Directed graph in CSR form, rebuilt when the scenario changes the network */
export interface Graph {
  nodes: number;
  edges: number;
  from: Uint32Array; to: Uint32Array;
  t0: Float32Array; // free-flow minutes
  cap: Float32Array; // car-equivalents per hour, 0 = no such edge
  lenKm: Float32Array;
  core: Uint8Array;
  start: Uint32Array; list: Uint32Array;
}

export function buildGraph(net: Network, sc: Scenario, center: [number, number], P: Params = PARAMS): Graph {
  const L = net.meta.links, E = 2 * (L + sc.streets.length), N = net.meta.nodes;
  const from = new Uint32Array(E), to = new Uint32Array(E), t0 = new Float32Array(E), cap = new Float32Array(E), lenKm = new Float32Array(E), core = new Uint8Array(E);
  const put = (l: number, a: number, b: number, m: number, cls: number, speed: number, f: number, r: number) => {
    const isCore = km(net.nodeLon[a], net.nodeLat[a], center[0], center[1]) < 7 ? 1 : 0;
    const c = P.laneCapacity[ROAD_CLASSES[cls]];
    for (const [e, x, y, n] of [[2 * l, a, b, f], [2 * l + 1, b, a, r]]) {
      from[e] = x; to[e] = y; lenKm[e] = m / 1000; core[e] = isCore;
      t0[e] = (m / 1000 / speed) * 60;
      // each extra lane adds a little less: weaving, turns and side friction
      cap[e] = n ? c * n ** 0.95 : 0;
    }
  };
  for (let l = 0; l < L; l++) {
    const w = sc.lanes[l];
    put(l, net.linkA[l], net.linkB[l], net.linkLen[l], net.linkClass[l], net.linkSpeed[l], w ? w[0] : net.lanesF[l], w ? w[1] : net.lanesB[l]);
  }
  sc.streets.forEach((s, i) => {
    let m = 0;
    for (let k = 1; k < s.path.length; k++) m += km(...s.path[k - 1], ...s.path[k]) * 1000;
    const speed = FREE_SPEED[s.cls];
    put(L + i, s.a, s.b, Math.max(20, m), ROAD_CLASSES.indexOf(s.cls), speed, s.lanes, s.twoWay ? s.lanes : 0);
  });
  const start = new Uint32Array(N + 1);
  for (let e = 0; e < E; e++) if (cap[e]) start[from[e] + 1]++;
  for (let n = 0; n < N; n++) start[n + 1] += start[n];
  const fill = start.slice(), list = new Uint32Array(start[N]);
  for (let e = 0; e < E; e++) if (cap[e]) list[fill[from[e]]++] = e;
  return { nodes: N, edges: E, from, to, t0, cap, lenKm, core, start, list };
}

/** BPR delay with a linear tail past the knee */
export function edgeTime(t0: number, v: number, cap: number, P: Params = PARAMS) {
  const x = v / cap;
  if (x <= P.vcKnee) return t0 * (1 + P.alpha * x ** P.beta);
  const k = P.vcKnee, at = P.alpha * k ** P.beta, slope = P.alpha * P.beta * k ** (P.beta - 1);
  return t0 * (1 + at + slope * (x - k));
}

/** d(edgeTime)/dv, for the conjugate search direction */
function edgeSlope(t0: number, v: number, cap: number, P: Params) {
  return (t0 * P.alpha * P.beta * Math.min(v / cap, P.vcKnee) ** (P.beta - 1)) / cap;
}

/** Dijkstra on typed arrays with a lazy binary heap; everything is allocated once and reused */
class Router {
  dist: Float64Array; pred: Int32Array; order: Uint32Array; count = 0;
  private key: Float64Array; private val: Int32Array; private done: Uint8Array;
  private head: Uint32Array; private w: Float64Array; g: Graph;
  constructor(g: Graph) {
    this.g = g;
    const m = g.list.length;
    this.dist = new Float64Array(g.nodes); this.pred = new Int32Array(g.nodes); this.order = new Uint32Array(g.nodes);
    this.done = new Uint8Array(g.nodes); this.key = new Float64Array(m + 64); this.val = new Int32Array(m + 64);
    this.head = Uint32Array.from(g.list, (e) => g.to[e]); this.w = new Float64Array(m);
  }
  setTimes(time: Float32Array) { const { list } = this.g; for (let i = 0; i < list.length; i++) this.w[i] = time[list[i]]; }
  run(sources: ArrayLike<number>, offsets: ArrayLike<number>, from: number, to: number) {
    const { dist, pred, order, key, val, done, head, w } = this, { start, list } = this.g;
    dist.fill(Infinity); pred.fill(-1); done.fill(0);
    let n = 0, c = 0;
    for (let k = from; k < to; k++) {
      const s = sources[k], d = offsets[k];
      if (d >= dist[s]) continue;
      dist[s] = d;
      let i = n++;
      while (i > 0) { const p = (i - 1) >> 1; if (key[p] <= d) break; key[i] = key[p]; val[i] = val[p]; i = p; }
      key[i] = d; val[i] = s;
    }
    while (n > 0) {
      const u = val[0], du = key[0];
      if (--n > 0) {
        const kd = key[n], v = val[n]; let i = 0;
        for (;;) {
          let k = 2 * i + 1; if (k >= n) break;
          if (k + 1 < n && key[k + 1] < key[k]) k++;
          if (key[k] >= kd) break;
          key[i] = key[k]; val[i] = val[k]; i = k;
        }
        key[i] = kd; val[i] = v;
      }
      if (done[u]) continue;
      done[u] = 1; order[c++] = u;
      for (let x = start[u], end = start[u + 1]; x < end; x++) {
        const v = head[x], d = du + w[x];
        if (d < dist[v]) {
          dist[v] = d; pred[v] = list[x];
          let i = n++;
          while (i > 0) { const p = (i - 1) >> 1; if (key[p] <= d) break; key[i] = key[p]; val[i] = val[p]; i = p; }
          key[i] = d; val[i] = v;
        }
      }
    }
    this.count = c;
  }
}

// ── Transit ────────────────────────────────────────────────────────────────────────────────────

interface TransitNet {
  /** zone×zone minutes; Infinity when rail makes no sense */
  time: Float32Array;
  /** adds a passenger matrix to the lines and returns loads */
  load(pax: Float64Array): LineLoad[];
}

export function buildTransit(dem: Demand, lines: NewLine[], crowd: Map<string, Float32Array>, P: Params = PARAMS): TransitNet {
  const Z = dem.meta.zones;
  // one node per (line, station) and one per physical place, so boarding pays the wait once
  type S = { line: number; at: number; lon: number; lat: number; place: number };
  const st: S[] = [], places: { lon: number; lat: number }[] = [];
  lines.forEach((l, li) => l.stations.forEach((s, at) => {
    let place = places.findIndex((p) => km(p.lon, p.lat, s.lon, s.lat) < 0.3);
    if (place < 0) place = places.push({ lon: s.lon, lat: s.lat }) - 1;
    st.push({ line: li, at, lon: s.lon, lat: s.lat, place });
  }));
  const K = places.length, V = K + st.length;
  type A = { to: number; min: number; seg?: [number, number, 0 | 1] };
  const adj: A[][] = Array.from({ length: V }, () => []);
  st.forEach((s, i) => {
    const l = lines[s.line];
    adj[s.place].push({ to: K + i, min: Math.max(0.6, l.headway / 2) + P.transferMin / 2 });
    adj[K + i].push({ to: s.place, min: P.transferMin / 2 });
    if (s.at + 1 < l.stations.length) {
      const c = crowd.get(l.id), min = ((l.km[s.at + 1] - l.km[s.at]) / l.speed) * 60;
      adj[K + i].push({ to: K + i + 1, min: min * (1 + (c ? c[2 * s.at] : 0)), seg: [s.line, s.at, 0] });
      adj[K + i + 1].push({ to: K + i, min: min * (1 + (c ? c[2 * s.at + 1] : 0)), seg: [s.line, s.at, 1] });
    }
  });
  const access: [number, number][][] = Array.from({ length: Z }, (_, z) => {
    const a: [number, number][] = [];
    places.forEach((p, i) => {
      const d = km(dem.zoneLon[z], dem.zoneLat[z], p.lon, p.lat) * 1.25;
      if (d < P.accessMaxKm) a.push([i, d <= P.walkMaxKm ? (d / P.walkKmh) * 60 : (P.walkMaxKm / P.walkKmh) * 60 + ((d - P.walkMaxKm) / P.feederKmh) * 60 + 4]);
    });
    return a.sort((x, y) => x[1] - y[1]).slice(0, 8);
  });
  const time = new Float32Array(Z * Z).fill(Infinity);
  const exit = new Int16Array(Z * Z).fill(-1);
  const preds: Int16Array[] = [], segs: (A['seg'] | undefined)[][] = [];
  for (let z = 0; z < Z; z++) {
    const d = new Float64Array(V).fill(Infinity), pr = new Int16Array(V).fill(-1), sg: (A['seg'] | undefined)[] = Array(V), done = new Uint8Array(V);
    for (const [p, m] of access[z]) d[p] = m;
    for (;;) {
      let u = -1, b = Infinity;
      for (let i = 0; i < V; i++) if (!done[i] && d[i] < b) (b = d[i]), (u = i);
      if (u < 0) break;
      done[u] = 1;
      for (const a of adj[u]) if (b + a.min < d[a.to]) (d[a.to] = b + a.min), (pr[a.to] = u), (sg[a.to] = a.seg);
    }
    preds.push(pr); segs.push(sg);
    for (let j = 0; j < Z; j++) {
      if (j === z) continue;
      for (const [p, m] of access[j]) if (pr[p] >= 0 && d[p] + m < time[z * Z + j]) (time[z * Z + j] = d[p] + m), (exit[z * Z + j] = p);
    }
  }
  return {
    time,
    load(pax) {
      const seg = lines.map((l) => new Float64Array(2 * l.stations.length)), board = new Float64Array(lines.length);
      const at = new Float64Array(V);
      for (let i = 0; i < Z; i++) for (let j = 0; j < Z; j++) {
        const x = pax[i * Z + j]; if (!x || exit[i * Z + j] < 0) continue;
        for (let v = exit[i * Z + j]; preds[i][v] >= 0; v = preds[i][v]) {
          const s = segs[i][v];
          if (s) seg[s[0]][2 * s[1] + s[2]] += x;
          else if (v >= K) board[st[v - K].line] += x;
        }
      }
      at.fill(0);
      return lines.map((l, i) => {
        const peak = Math.max(0, ...seg[i]);
        crowd.set(l.id + ':load', Float32Array.from(seg[i]));
        return { id: l.id, boardings: board[i], peakLoad: peak, ratio: peak / l.capacity };
      });
    },
  };
}

// ── Model ──────────────────────────────────────────────────────────────────────────────────────

/** `crowd`: extra ride time per line segment, as a fraction */
export interface Warm { flow: Float32Array; crowd: Record<string, number[]> }
export interface Options {
  iterations?: number;
  asc?: number[];
  /** today's converged state for this hour: starting here keeps small changes from drowning in solver noise */
  warm?: Warm;
  minGap?: number;
  params?: Params;
}

export class Model {
  net: Network; dem: Demand; transit: TransitLine[]; center: [number, number];
  constructor(net: Network, dem: Demand, transit: TransitLine[], center: [number, number]) {
    this.net = net; this.dem = dem; this.transit = transit; this.center = center;
  }

  activeLines(sc: Scenario): NewLine[] {
    return [...this.transit.filter((l) => !(l as { planned?: boolean }).planned || sc.planned.includes(l.id)), ...sc.lines]
      .map((l) => { const b = sc.boost[l.id] ?? 1; return b === 1 ? l : { ...l, capacity: l.capacity * b, headway: l.headway / b }; });
  }

  /** survey series, shifted from when trips start to when they are on the road */
  private onRoad(series: number[], hour: number) { const c = PARAMS.carryOver; return (1 - c) * series[hour] + c * series[(hour + 23) % 24]; }

  /** person trips per hour, zones×zones, motorised */
  hourMatrix(hour: number): Float64Array {
    const { dem } = this, Z = dem.meta.zones, h = dem.meta.hours, o = dem.meta.outbound[hour];
    const total = this.onRoad(h.private, hour) + this.onRoad(h.public, hour) + this.onRoad(h.informal, hour);
    const T = new Float64Array(Z * Z); let s = 0;
    for (let i = 0; i < Z; i++) for (let j = 0; j < Z; j++) if (i !== j) s += T[i * Z + j] = o * dem.out[i * Z + j] + (1 - o) * dem.out[j * Z + i];
    // the survey matrix includes trips inside a zone; they are short and stay off the main network
    let inside = 0; for (let i = 0; i < Z; i++) inside += dem.out[i * Z + i];
    const k = (total * (s / (s + inside))) / s;
    for (let x = 0; x < T.length; x++) T[x] *= k;
    return T;
  }

  private todayDemand = new Map<number, Float64Array>();

  /** car-equivalent trips of working vehicles, shaped by where activity is; sums to 1 */
  private workShape?: Float64Array;
  workingMatrix(P: Params): Float64Array {
    if (this.workShape) return this.workShape;
    const { dem } = this, Z = dem.meta.zones, W = new Float64Array(Z * Z); let s = 0;
    for (let i = 0; i < Z; i++) for (let j = 0; j < Z; j++) {
      if (i === j) continue;
      const d = km(dem.zoneLon[i], dem.zoneLat[i], dem.zoneLon[j], dem.zoneLat[j]) * 1.3;
      const a = dem.zoneAct[i] + 0.3 * dem.zonePop[i], b = dem.zoneAct[j] + 0.3 * dem.zonePop[j];
      s += W[i * Z + j] = a * b * Math.exp(-d / P.workingDecayKm);
    }
    for (let k = 0; k < W.length; k++) W[k] /= s;
    return (this.workShape = W);
  }

  /** survey trips in this hour by mode: the targets the mode constants must hit */
  hourModes(hour: number): number[] {
    const { hours: h, modeShare: s } = this.dem.meta;
    const priv = this.onRoad(h.private, hour), pub = this.onRoad(h.public, hour), inf = this.onRoad(h.informal, hour), ps = s.taxi + s.bus + s.rail;
    return [(priv * s.car) / (s.car + s.moto), (priv * s.moto) / (s.car + s.moto), inf + (pub * s.taxi) / ps, (pub * s.bus) / ps, (pub * s.rail) / ps];
  }

  solve(sc: Scenario, opt: Options = {}): Solved {
    const it = this.steps(sc, opt);
    for (;;) { const r = it.next(); if (r.done) return r.value; }
  }

  /** One iteration per `next()`. Yields a function that reports the state so far, so callers can pause, draw or give up. */
  *steps(sc: Scenario, opt: Options = {}): Generator<() => Solved, Solved> {
    const P = opt.params ?? PARAMS, { dem, net } = this, Z = dem.meta.zones;
    const g = buildGraph(net, sc, this.center, P), E = g.edges;
    const T = this.hourMatrix(sc.hour), W = this.workingMatrix(P);
    const calibrate = !opt.asc;
    const asc = (opt.asc ?? dem.meta.asc[sc.hour] ?? [0, 0, 0, 0, 0]).slice();
    const target = this.hourModes(sc.hour), totT = T.reduce((a, b) => a + b, 0), totM = target.reduce((a, b) => a + b, 0);
    const lines = this.activeLines(sc), crowd = new Map<string, Float32Array>();
    for (const [id, c] of Object.entries(opt.warm?.crowd ?? {})) crowd.set(id, Float32Array.from(c));
    let transit = buildTransit(dem, lines, crowd, P), loads: LineLoad[] = [];

    const flow = new Float32Array(E);
    if (opt.warm) flow.set(opt.warm.flow.subarray(0, Math.min(E, 2 * net.meta.links)));
    const time = new Float32Array(E);
    const setTimes = () => { for (let e = 0; e < E; e++) time[e] = g.cap[e] ? edgeTime(g.t0[e], flow[e], g.cap[e], P) : Infinity; };

    const drive = new Float32Array(Z * Z), free = new Float32Array(Z * Z);
    let router = new Router(g);
    const nodeLoad = new Float64Array(g.nodes);
    const persons = Array.from({ length: M }, () => new Float64Array(Z * Z));
    let aim: Float64Array | null = null; // conjugate target flows
    let pce: Float64Array | null = null; // vehicle demand loaded so far, car-equivalents
    const roadAON = new Float64Array(E), roadDelta = new Float64Array(E), nodeDelta = new Float64Array(g.nodes);
    
    let modeTot = new Float64Array(M), minutes = 0, driveMin = 0, railMin = 0;

    const skims = (into: Float32Array, t: Float32Array, load?: { next: Float64Array; prev: Float64Array | null }) => {
      const { conStart, conNode, conMin } = dem;
      router.setTimes(t);
      for (let i = 0; i < Z; i++) {
        router.run(conNode, conMin, conStart[i], conStart[i + 1]);
        const { dist, pred, order } = router;
        if (load) (nodeLoad.fill(0), nodeDelta.fill(0));
        for (let j = 0; j < Z; j++) {
          if (i === j) continue;
          let b = Infinity;
          for (let k = conStart[j]; k < conStart[j + 1]; k++) b = Math.min(b, dist[conNode[k]] + conMin[k]);
          into[i * Z + j] = b;
          if (!load) continue;
          // split arrivals over the connectors that are nearly as good, so one corner is not swamped
          let s = 0;
          for (let k = conStart[j]; k < conStart[j + 1]; k++) s += Math.exp(-1.2 * (dist[conNode[k]] + conMin[k] - b));
          const x = load.next[i * Z + j], dx = load.prev ? x - load.prev[i * Z + j] : 0;
          for (let k = conStart[j]; k < conStart[j + 1]; k++) {
            const w = Math.exp(-1.2 * (dist[conNode[k]] + conMin[k] - b)) / s;
            nodeLoad[conNode[k]] += x * w; nodeDelta[conNode[k]] += dx * w;
          }
        }
        if (load) for (let c = router.count - 1; c >= 0; c--) {
          const n = order[c], e = pred[n];
          if (e < 0) continue;
          const u = g.from[e];
          roadAON[e] += nodeLoad[n]; nodeLoad[u] += nodeLoad[n];
          roadDelta[e] += nodeDelta[n]; nodeDelta[u] += nodeDelta[n];
        }
      }
    };

    const choose = (scn: Scenario): Float64Array => {
      const ph = plateActive(scn.hour) && scn.plates ? P.plateShare * P.plateEffect : 0;
      const D = new Float64Array(Z * Z);
      const u = new Float64Array(M);
      const carsPer = 1 / P.occupancy.car, th = P.theta;
      const rounds = calibrate ? 12 : 1;
      for (let r = 0; r < rounds; r++) {
        modeTot = new Float64Array(M); minutes = driveMin = railMin = 0;
        for (let i = 0; i < Z; i++) for (let j = 0; j < Z; j++) {
          const k = i * Z + j, trips = T[k];
          if (!trips) continue;
          const d = drive[k], f = free[k];
          const m0 = d + P.overhead.car, m1 = f + (d - f) * P.motoDelayShare + P.overhead.moto, m2 = d + P.overhead.taxi, m3 = d * P.busFactor + P.overhead.bus, m4 = transit.time[k];
          u[0] = Math.exp(asc[0] - th * m0); u[1] = Math.exp(asc[1] - th * m1); u[2] = Math.exp(asc[2] - th * m2);
          u[3] = Math.exp(asc[3] - th * m3); u[4] = m4 < 1e6 ? Math.exp(asc[4] - th * m4) : 0;
          const sum = u[0] + u[1] + u[2] + u[3] + u[4];
          // pico y placa: for the restricted share, the vehicle at home is not an option today
          const noCar = sum - u[0], noMoto = sum - u[1];
          const c = (u[0] / sum) * (1 - ph) , mo = (u[1] / sum) * (1 - ph);
          const lostC = (u[0] / sum) * ph, lostM = (u[1] / sum) * ph;
          const p0 = c + (lostM * u[0]) / noMoto, p1 = mo + (lostC * u[1]) / noCar;
          const p2 = u[2] / sum + (lostC * u[2]) / noCar + (lostM * u[2]) / noMoto;
          const p3 = u[3] / sum + (lostC * u[3]) / noCar + (lostM * u[3]) / noMoto;
          const p4 = 1 - p0 - p1 - p2 - p3;
          persons[0][k] = trips * p0; persons[1][k] = trips * p1; persons[2][k] = trips * p2; persons[3][k] = trips * p3; persons[4][k] = trips * p4;
          for (let m = 0; m < M; m++) modeTot[m] += persons[m][k];
          minutes += trips * (p0 * m0 + p1 * m1 + p2 * m2 + p3 * m3 + (m4 < 1e6 ? p4 * m4 : 0));
          driveMin += trips * p0 * m0; railMin += m4 < 1e6 ? trips * p4 * m4 : 0;
        }
        if (calibrate) for (let m = 0; m < M; m++) asc[m] += Math.log(((target[m] / totM) * totT) / Math.max(1, modeTot[m]));
      }
      const s = P.volumeScale, q = P.pce, oc = P.occupancy;
      const work = dem.meta.working[sc.hour] * scn.truckLevel;
      for (let k = 0; k < D.length; k++)
        D[k] = s * ((persons[0][k] / oc.car) * q.car * scn.carLevel + (persons[1][k] / oc.moto) * q.moto * scn.motoLevel + (persons[2][k] / oc.taxi) * q.taxi * P.taxiEmpty + (persons[3][k] / oc.bus) * q.bus) + W[k] * work;
      return D;
    };

    const freeTimes = (gr: Graph) => { for (let e = 0; e < gr.edges; e++) time[e] = gr.cap[e] ? gr.t0[e] : Infinity; };
    if (opt.warm) {
      // rebuild today's vehicle demand, so the first step only has to load what the scenario changes
      let base = this.todayDemand.get(sc.hour);
      if (!base) {
        const today: Scenario = { ...TODAY, hour: sc.hour }, g0 = buildGraph(net, today, this.center, P), keep = transit;
        router = new Router(g0);
        freeTimes(g0); skims(free, time);
        for (let e = 0; e < g0.edges; e++) time[e] = g0.cap[e] ? edgeTime(g0.t0[e], flow[e], g0.cap[e], P) : Infinity;
        skims(drive, time);
        transit = buildTransit(dem, this.activeLines(today), crowd, P);
        base = choose(today);
        transit = keep; router = new Router(g);
        this.todayDemand.set(sc.hour, base);
      }
      pce = base;
      // traffic on a direction that no longer exists takes the quickest way around it
      setTimes(); router.setTimes(time);
      for (let e = 0; e < E; e++) {
        if (g.cap[e] || !flow[e]) continue;
        router.run([g.from[e]], [0], 0, 1);
        if (router.dist[g.to[e]] < Infinity) for (let n = g.to[e]; router.pred[n] >= 0; n = g.from[router.pred[n]]) flow[router.pred[n]] += flow[e];
        flow[e] = 0;
      }
    }
    freeTimes(g); skims(free, time);

    const N = opt.iterations ?? 24;
    let gap = 1;
    const snapshot = (): Solved => ({ crowd: Object.fromEntries(lines.map((l) => [l.id, Array.from(crowd.get(l.id) ?? [], (x) => +x.toFixed(3))])), ...this.report(sc, g, flow, time, persons, modeTot, T, totT, minutes, driveMin, railMin, loads, gap, asc, P) });
    for (let step = 0; step < N; step++) {
      setTimes();
      if (step === 0) skims(drive, time);
      const next = choose(sc);
      // commuters do not all switch overnight: move demand half-way each round
      if (pce) for (let k = 0; k < next.length; k++) next[k] = 0.5 * (next[k] + pce[k]);
      roadAON.fill(0); roadDelta.fill(0);
      skims(drive, time, { next, prev: pce });
      if (!pce && !opt.warm) for (let e = 0; e < E; e++) flow[e] = roadAON[e];
      else {
        for (let e = 0; e < E; e++) flow[e] = Math.max(0, flow[e] + roadDelta[e]);
        // relative gap: how much time would be saved if everyone could switch to the quickest route now
        let tv = 0, ty = 0;
        for (let e = 0; e < E; e++) if (g.cap[e]) (tv += flow[e] * time[e]), (ty += roadAON[e] * time[e]);
        gap = Math.max(0, (tv - ty) / tv);
        // conjugate Frank–Wolfe: blend in the previous target so successive steps do not undo each other
        if (aim) {
          let num = 0, den = 0;
          for (let e = 0; e < E; e++) {
            if (!g.cap[e]) continue;
            aim[e] = Math.max(0, aim[e] + roadDelta[e]);
            const h = edgeSlope(g.t0[e], flow[e], g.cap[e], P), p = (aim[e] - flow[e]) * h;
            num += p * (roadAON[e] - flow[e]); den += p * (roadAON[e] - aim[e]);
          }
          const mix = den ? Math.min(0.95, Math.max(0, num / den)) : 0;
          for (let e = 0; e < E; e++) aim[e] = mix * aim[e] + (1 - mix) * roadAON[e];
        } else aim = roadAON.slice();
        const goal = aim;
        const slope = (x: number) => {
          let s = 0;
          for (let e = 0; e < E; e++) { if (!g.cap[e]) continue; const d = goal[e] - flow[e]; if (d) s += d * edgeTime(g.t0[e], flow[e] + x * d, g.cap[e], P); }
          return s;
        };
        let a = 0, b = 1;
        if (slope(1) > 0) for (let k = 0; k < 14; k++) { const m = (a + b) / 2; slope(m) > 0 ? (b = m) : (a = m); } else a = 1;
        for (let e = 0; e < E; e++) if (g.cap[e]) flow[e] += a * (goal[e] - flow[e]);
        if (a > 0.99) aim = null;
      }
      pce = next;
      if (step % 3 === 0 && step < N - 2) {
        // crowding slows boarding and makes rail less attractive
        loads = transit.load(persons[4]);
        for (const l of lines) {
          const seg = crowd.get(l.id + ':load')!, old = crowd.get(l.id);
          crowd.set(l.id, seg.map((x, i) => { const c = 0.4 * Math.min(3, x / l.capacity) ** 4; return old ? 0.5 * (old[i] + c) : c; }));
        }
        transit = buildTransit(dem, lines, crowd, P);
      }
      yield () => { setTimes(); return snapshot(); };
      if (opt.minGap && gap < opt.minGap && step > 5) break;
    }
    setTimes();
    loads = transit.load(persons[4]);
    return snapshot();
  }

  /** Same reporting for flows that were solved earlier (today's city, shipped with the site) */
  report(sc: Scenario, g: Graph, flow: Float32Array, time: Float32Array, persons: Float64Array[], modeTot: Float64Array, T: Float64Array, totT: number, minutes: number, driveMin: number, railMin: number, loads: LineLoad[], gap: number, asc: number[], P: Params) {
    const E = g.edges, ratio = new Float32Array(E), speed = new Float32Array(E);
    let vkm = 0, vmin = 0, fmin = 0, ckm = 0, cmin = 0, jam = 0, all = 0;
    for (let e = 0; e < E; e++) {
      if (!g.cap[e]) continue;
      ratio[e] = flow[e] / g.cap[e]; speed[e] = (g.lenKm[e] / time[e]) * 60;
      vkm += flow[e] * g.lenKm[e]; vmin += flow[e] * time[e]; fmin += flow[e] * g.t0[e];
      if (g.core[e]) (ckm += flow[e] * g.lenKm[e]), (cmin += flow[e] * time[e]);
      all += g.lenKm[e]; if (ratio[e] > 0.9) jam += g.lenKm[e];
    }
    const s = P.volumeScale, o = P.occupancy, q = P.pce;
    const veh = [(modeTot[0] / o.car) * sc.carLevel, (modeTot[1] / o.moto) * sc.motoLevel, (modeTot[2] / o.taxi) * P.taxiEmpty, modeTot[3] / o.bus].map((x) => x * s);
    const work = this.dem.meta.working[sc.hour] * sc.truckLevel, truck = work / P.workingPce;
    const pce = veh[0] * q.car + veh[1] * q.moto + veh[2] * q.taxi + veh[3] * q.bus + work;
    const perPce = vmin / 60 / pce; // hours on the road per car-equivalent
    const now = veh.map((x) => x * perPce);
    const nowTruck = truck * perPce, vehTot = veh[0] + veh[1] + veh[2] + veh[3] + truck;
    return {
      hour: sc.hour, flow: flow.slice(), ratio, speed, lines: loads, gap, asc,
      stats: {
        speed: vkm / (vmin / 60), coreSpeed: ckm / (cmin / 60), freeSpeed: vkm / (fmin / 60),
        vehicles: now[0] + now[1] + now[2] + now[3] + nowTruck, carsNow: now[0], motosNow: now[1], othersNow: now[2] + now[3] + nowTruck,
        delay: (((vmin - fmin) / 60) * vehTot) / pce, jammedKm: jam / all,
        trips: { car: modeTot[0] * sc.carLevel, moto: modeTot[1] * sc.motoLevel, taxi: modeTot[2], bus: modeTot[3], rail: modeTot[4] },
        minutes: minutes / totT, driveMinutes: driveMin / modeTot[0], railMinutes: railMin / modeTot[4], pce, vkm,
      },
    };
  }
}

/** Street-level picture of today's city from the flows shipped with the site; no solving needed */
export function baselineResult(net: Network, base: { meta: { hours: { stats: Stats; lines: LineLoad[] }[] }; flow: Uint16Array }, hour: number, center: [number, number]): Result {
  const n = 2 * net.meta.links, g = buildGraph(net, { ...TODAY, hour }, center);
  const flow = Float32Array.from(base.flow.subarray(hour * n, (hour + 1) * n)), ratio = new Float32Array(n), speed = new Float32Array(n);
  for (let e = 0; e < n; e++) if (g.cap[e]) (ratio[e] = flow[e] / g.cap[e]), (speed[e] = (g.lenKm[e] / edgeTime(g.t0[e], flow[e], g.cap[e])) * 60);
  return { hour, flow, ratio, speed, stats: base.meta.hours[hour].stats, lines: base.meta.hours[hour].lines, gap: 0 };
}

/** true when the scenario is just today's city at some hour */
export const isToday = (s: Scenario) =>
  s.plates && s.carLevel === 1 && s.motoLevel === 1 && s.truckLevel === 1 && !s.streets.length && !s.lines.length && !s.planned.length &&
  !Object.keys(s.lanes).length && !Object.values(s.boost).some((b) => b !== 1);
