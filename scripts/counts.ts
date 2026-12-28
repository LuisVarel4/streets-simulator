/** Condenses the city's 75,000 turning-count records (2017–2019) into car-equivalents entering each junction per hour. */
import fs from 'node:fs';
const city = process.argv[2] ?? 'medellin';
const rows = fs.readFileSync(`data/raw/${city}/aforos.csv`, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
const split = (l: string) => { const o: string[] = []; let c = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) (o.push(c), (c = '')); else c += ch; } o.push(c); return o; };
const H = split(rows[0]), col = (n: string) => H.indexOf(n);
const I = { node: col('NODO'), date: col('FECHA'), per: col('PERIODO'), eq: col('EQUIV_X_15_MIN'), lon: col('COORDENADAX'), lat: col('COORDENADAY'), name: col('INTERSECCIÓN'), mov: col('MOVIMIENTO'), acc: col('ACCESO'), type: col('TIPO_DE_DIA'), a: col('AUTOS'), b: col('BUSES'), c: col('CAMIONES'), m: col('MOTOS') };
type C = { name: string; lon: number; lat: number; q: Map<string, Map<string, number[]>> };
const nodes = new Map<string, C>();
for (const r of rows.slice(1)) {
  const f = split(r), n = (i: number) => Number((f[i] || '0').replace(',', '.')) || 0;
  if (f[I.type] !== 'Típico' || !f[I.per]) continue;
  const p = n(I.per); if (p < 500) continue;
  // node numbers are reused across junctions in the source, so the junction name is the key
  const id = f[I.name].trim(), c = nodes.get(id) ?? nodes.set(id, { name: id, lon: n(I.lon), lat: n(I.lat), q: new Map() }).get(id)!;
  const k = `${f[I.date]}|${Math.floor(p / 100)}|${p % 100}`, moves = c.q.get(k) ?? c.q.set(k, new Map()).get(k)!;
  const v = [n(I.a) + 2 * n(I.b) + 2.5 * n(I.c) + 0.5 * n(I.m), n(I.a), n(I.b), n(I.c), n(I.m)], mk = f[I.mov] + '|' + f[I.acc];
  if (!moves.has(mk) || moves.get(mk)![0] < v[0]) moves.set(mk, v); // repeated records count once
}
/** Roundabouts list arrivals (ENTRADA), departures (SALIDA) and turns; only arrivals are vehicles entering. */
const enter = (moves: Map<string, number[]>) => {
  const e = [...moves].filter(([k]) => k.includes('ENTRADA'));
  return (e.length ? e : [...moves]).map(([, v]) => v).reduce((a, b) => a.map((x, i) => x + b[i]));
};
const out: { name: string; lon: number; lat: number; hour: number; pce: number; cars: number; buses: number; trucks: number; motos: number }[] = [];
for (const c of nodes.values()) {
  const byHour = new Map<number, Map<string, number[][]>>();
  for (const [k, mv] of c.q) { const v = enter(mv); const [d, h] = k.split('|'); const m = byHour.get(+h) ?? byHour.set(+h, new Map()).get(+h)!; (m.get(d) ?? m.set(d, []).get(d)!).push(v); }
  for (const [h, days] of byHour) {
    const full = [...days.values()].filter((d) => d.length === 4).map((d) => d.reduce((a, b) => a.map((x, i) => x + b[i])));
    if (!full.length) continue;
    const s = full.reduce((a, b) => a.map((x, i) => x + b[i])).map((x) => Math.round(x / full.length));
    out.push({ name: c.name, lon: c.lon, lat: c.lat, hour: h, pce: s[0], cars: s[1], buses: s[2], trucks: s[3], motos: s[4] });
  }
}
fs.writeFileSync(`data/reference/${city}/counts.json`, '[\n' + out.map((o) => JSON.stringify(o)).join(',\n') + '\n]\n');
const by = Array(24).fill(0).map(() => ({ n: 0, pce: 0 }));
// hourly profile from junctions counted most of the day
const long = [...nodes.values()].filter((c) => out.filter((o) => o.name === c.name).length >= 12);
for (const o of out) if (long.some((c) => c.name === o.name)) (by[o.hour].n++, (by[o.hour].pce += o.pce));
console.log(out.length, 'junction-hours at', new Set(out.map((o) => o.name)).size, 'junctions;', long.length, 'counted ≥12 h');
console.log(by.map((b, h) => `${h}:${b.n ? Math.round(b.pce / b.n) : '-'}(${b.n})`).join(' '));
const T = out.reduce((s, o) => ({ c: s.c + o.cars, m: s.m + o.motos, b: s.b + o.buses, t: s.t + o.trucks }), { c: 0, m: 0, b: 0, t: 0 }); console.log('mix', T);
