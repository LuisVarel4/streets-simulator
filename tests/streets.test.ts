import test from 'node:test';
import assert from 'node:assert/strict';
import { linksNamed, model, pct, run, today, widen } from './helpers.ts';

const t7 = today(7).stats;
test('changing nothing changes (almost) nothing', (t) => {
  const s = run({}).stats;
  t.diagnostic(`speed ${pct(s.speed, t7.speed)} delay ${pct(s.delay, t7.delay)}`);
  assert.ok(Math.abs(s.speed / t7.speed - 1) < 0.01);
});
test('one more lane on Avenida 80 helps, modestly', (t) => {
  const ls = linksNamed(/^(Avenida|Carrera) 80$/), s = run({ lanes: widen(ls, 1) }).stats;
  t.diagnostic(`${ls.length} links; speed ${pct(s.speed, t7.speed)} delay ${pct(s.delay, t7.delay)}`);
  assert.ok(ls.length > 20);
  assert.ok(s.delay < t7.delay);
  assert.ok(s.delay > t7.delay * 0.8);
});
test('closing Avenida Regional hurts and leaves no traffic on it', (t) => {
  const ls = linksNamed(/^Avenida Regional/), r = run({ lanes: Object.fromEntries(ls.map((l) => [l, [0, 0] as [number, number]])) });
  t.diagnostic(`${ls.length} links; speed ${pct(r.stats.speed, t7.speed)} delay ${pct(r.stats.delay, t7.delay)}`);
  assert.ok(ls.length > 10 && r.stats.delay > t7.delay * 1.02);
  for (const l of ls) assert.equal(r.flow[2 * l], 0);
});
test('a new street carries traffic', (t) => {
  const { nodeLon, nodeLat } = model.net, near = (lon: number, lat: number) => { let b = 0, d = 9; for (let i = 0; i < nodeLon.length; i++) { const x = Math.hypot(nodeLon[i] - lon, nodeLat[i] - lat); if (x < d) (d = x), (b = i); } return b; };
  const a = near(-75.6013, 6.2312), b = near(-75.5757, 6.2297);
  const r = run({ streets: [{ id: 'x', name: '', a, b, path: [[nodeLon[a], nodeLat[a]], [nodeLon[b], nodeLat[b]]], lanes: 2, twoWay: true, cls: 'expressway' }] });
  const e = 2 * model.net.meta.links;
  t.diagnostic(`flow ${Math.round(r.flow[e])}/${Math.round(r.flow[e + 1])}; delay ${pct(r.stats.delay, t7.delay)}`);
  assert.ok(r.flow[e] + r.flow[e + 1] > 500 && r.stats.delay < t7.delay);
});
