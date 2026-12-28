/** Compares the model with counted volumes and TomTom speeds. node scripts/evaluate.ts medellin 7,10,17 '{"alpha":1}' */
import { Model, TODAY, PARAMS, type Params, type Result } from '../src/sim/engine.ts';
import { readJSON, readPack, dist } from './lib.ts';
export type Count = { name: string; lon: number; lat: number; hour: number; pce: number };
export function load(city: string) {
  const D = `public/cities/${city}/`;
  return new Model(readPack(D + 'network.dat') as any, readPack(D + 'demand.dat') as any, readJSON(D + 'transit.json'), readJSON(`data/reference/${city}/city.json`).center);
}
/** modelled car-equivalents entering the junction at a count point */
export function entering(m: Model, r: Result, c: Count, radius = 70) {
  const { net } = m, inside = new Set<number>();
  for (let n = 0; n < net.meta.nodes; n++) if (Math.abs(net.nodeLat[n] - c.lat) < 0.001 && dist(net.nodeLon[n], net.nodeLat[n], c.lon, c.lat) < radius) inside.add(n);
  if (!inside.size) return -1;
  let v = 0;
  for (let l = 0; l < net.meta.links; l++) {
    const a = inside.has(net.linkA[l]), b = inside.has(net.linkB[l]);
    if (a !== b) v += r.flow[b ? 2 * l : 2 * l + 1];
  }
  return v;
}
export function compare(m: Model, r: Result, counts: Count[]) {
  const pairs = counts.filter((c) => c.hour === r.hour && c.pce > 300).map((c) => ({ ...c, mod: entering(m, r, c) })).filter((x) => x.mod >= 0);
  const n = pairs.length, sx = pairs.reduce((s, p) => s + p.pce, 0), sy = pairs.reduce((s, p) => s + p.mod, 0);
  let xy = 0, xx = 0, yy = 0; for (const p of pairs) { const x = p.pce - sx / n, y = p.mod - sy / n; xy += x * y; xx += x * x; yy += y * y; }
  const geh = pairs.map((p) => Math.sqrt((2 * (p.mod - p.pce) ** 2) / (p.mod + p.pce || 1)));
  const ratios = pairs.map((p) => p.mod / p.pce).sort((a, b) => a - b);
  return { n, median: ratios[n >> 1], total: sy / sx, r: xy / Math.sqrt(xx * yy), geh10: geh.filter((g) => g < 10).length / n, pairs };
}
if (process.argv[1]?.endsWith('evaluate.ts')) {
  const [, , city = 'medellin', hours = '7,17', over = '{}', its = '16'] = process.argv;
  const m = load(city), counts = readJSON(`data/reference/${city}/counts.json`) as Count[], o = JSON.parse(over);
  const params = { ...PARAMS, ...o, laneCapacity: { ...PARAMS.laneCapacity, ...o.laneCapacity } } as Params;
  if (o.speeds) for (let i = 0; i < m.net.linkSpeed.length; i++) m.net.linkSpeed[i] = o.speeds[m.net.linkClass[i]];
  if (o.speedScale) for (let i = 0; i < m.net.linkSpeed.length; i++) m.net.linkSpeed[i] = Math.round(m.net.linkSpeed[i] * o.speedScale);
  for (const hour of hours.split(',').map(Number)) {
    const r = m.solve({ ...TODAY, hour }, { iterations: +its, params }), c = compare(m, r, counts), s = r.stats;
    console.log(`${process.env.TAG ?? ''} ${String(hour).padStart(2)}h core ${s.coreSpeed.toFixed(1)} net ${s.speed.toFixed(1)} free ${s.freeSpeed.toFixed(1)} km/h | veh ${(s.vehicles / 1000).toFixed(0)}k | drive ${s.driveMinutes.toFixed(0)} rail ${s.railMinutes.toFixed(0)} min | counts n=${c.n} model/count ${c.total.toFixed(2)} median ${c.median.toFixed(2)} r=${c.r.toFixed(2)} GEH<10 ${(100 * c.geh10).toFixed(0)}% | gap ${r.gap.toFixed(4)}`);
    if (process.env.SHOW) for (const p of c.pairs.sort((a, b) => b.pce - a.pce).slice(0, 25)) console.log('   ', p.name.padEnd(34), p.pce, Math.round(p.mod));
  }
}
