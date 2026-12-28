/**
 * Solves today's city for each hour of a weekday and ships the result with the site.
 *  - the working-traffic layer is scaled until total modelled volume matches the city's own counts for that hour
 *  - the mode constants are set so every mode carries the trips the survey measured
 * Usage: node scripts/calibrate.ts medellin
 */
import fs from 'node:fs';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { TODAY, type Warm } from '../src/sim/engine.ts';
import { compare, load, type Count } from './evaluate.ts';
import { readJSON, writePack } from './lib.ts';

if (!isMainThread) {
  const { city, anchor } = workerData, m = load(city), counts = readJSON(`data/reference/${city}/counts.json`) as Count[];
  // different junctions were counted at different hours; only those counted all day can say how hours compare
  const hoursAt = new Map<string, number>();
  for (const c of counts) hoursAt.set(c.name, (hoursAt.get(c.name) ?? 0) + 1);
  const allDay = counts.filter((c) => hoursAt.get(c.name)! >= 12);
  parentPort!.on('message', (hour: number) => {
    const day = { ...TODAY, hour }, w = m.dem.meta.working;
    let r = m.solve(day, { iterations: 10 }), c = compare(m, r, allDay);
    if (hour >= 7 && hour <= 21) {
      w[hour] = Math.max(4000, Math.round((w[hour] + r.stats.pce * (anchor / c.total - 1)) / 500) * 500);
    }
    r = m.solve(day, { iterations: 26, minGap: 0.004 });
    const warm: Warm = { flow: r.flow, crowd: r.crowd };
    r = m.solve(day, { iterations: 8, asc: r.asc, warm });
    const long = compare(m, r, allDay).total;
    c = compare(m, r, counts);
    parentPort!.postMessage({ hour, working: w[hour], flow: Uint16Array.from(r.flow, (x) => Math.min(65535, Math.round(x))), stats: r.stats, lines: r.lines, asc: r.asc, crowd: r.crowd, gap: r.gap, fit: { long, n: c.n, total: c.total, median: c.median, r: c.r, geh10: c.geh10 }, pairs: c.pairs });
  });
} else {
  const city = process.argv[2] ?? 'medellin', t0 = performance.now();
  // busiest hours first so the pool drains evenly
  const queue = [7, 6, 17, 16, 8, 12, 15, 14, 13, 18, 11, 10, 9, 19, 5, 20, 21, 4, 22, 23, 0, 1, 2, 3], res: any[] = [];
  await Promise.all(Array.from({ length: Math.min(7, os.cpus().length - 1) }, () => new Promise<void>((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { city, anchor: Number(process.argv[3] ?? 0.85) } });
    const next = () => { const h = queue.shift(); h === undefined ? (w.terminate(), done()) : w.postMessage(h); };
    w.on('message', (r) => { res[r.hour] = r; next(); }); w.on('error', fail); next();
  })));
  const L = res[0].flow.length, flow = new Uint16Array(24 * L);
  res.forEach((r, h) => flow.set(r.flow, h * L));
  const n3 = (o: any): any => typeof o === 'number' ? +o.toPrecision(5) : Array.isArray(o) ? o.map(n3) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, n3(v)])) : o;
  writePack(`public/cities/${city}/baseline.dat`, { working: res.map((r) => r.working), hours: res.map((r) => n3({ stats: r.stats, lines: r.lines, asc: r.asc, crowd: r.crowd })) }, { flow });
  for (const r of res) console.log(`${String(r.hour).padStart(2)}h core ${r.stats.coreSpeed.toFixed(1)} net ${r.stats.speed.toFixed(1)} km/h | ${(r.stats.vehicles / 1000).toFixed(0)}k veh | working ${r.working} | all-day ${r.fit.long.toFixed(2)} n=${r.fit.n} total ${r.fit.total.toFixed(2)} median ${r.fit.median?.toFixed(2)} r=${r.fit.r.toFixed(2)} GEH<10 ${(r.fit.geh10 * 100).toFixed(0)}% | gap ${r.gap.toFixed(4)} | A ${Math.round(r.lines[0].peakLoad)}`);
  const vkm = res.reduce((s, r) => s + r.stats.vkm, 0), vh = res.reduce((s, r) => s + r.stats.vkm / r.stats.coreSpeed, 0);
  const pairs = res.flatMap((r) => r.pairs.map((p: any) => ({ name: p.name, hour: r.hour, counted: p.pce, model: Math.round(p.mod) })));
  const summary = { daySpeed: +(vkm / vh).toFixed(1), rushSpeed: +((res[7].stats.coreSpeed + res[17].stats.coreSpeed) / 2).toFixed(1), freeSpeed: +(res.reduce((s, r) => s + r.stats.freeSpeed, 0) / 24).toFixed(1), hours: res.map((r) => n3({ hour: r.hour, speed: r.stats.coreSpeed, vehicles: r.stats.vehicles, ...r.fit, lines: Object.fromEntries(r.lines.map((l: any) => [l.id, l.ratio])) })), pairs };
  fs.writeFileSync(`data/reference/${city}/validation.json`, JSON.stringify(summary, null, 1));
  console.log('24 h speed', summary.daySpeed, 'rush', summary.rushSpeed, 'free', summary.freeSpeed, `${((performance.now() - t0) / 1000).toFixed(0)} s`);
}
