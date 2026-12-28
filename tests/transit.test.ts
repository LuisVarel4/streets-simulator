import test from 'node:test';
import assert from 'node:assert/strict';
import { pct, run, today } from './helpers.ts';

const t7 = today(7).stats;
test('opening the Metro de la 80 draws riders and eases the streets', (t) => {
  const r = run({ planned: ['E'] }), e = r.lines.find((l) => l.id === 'E')!;
  t.diagnostic(`E ${Math.round(e.boardings)}/h, peak ${Math.round(e.peakLoad)}; rail ${pct(r.stats.trips.rail, t7.trips.rail)} speed ${pct(r.stats.speed, t7.speed)} delay ${pct(r.stats.delay, t7.delay)}`);
  assert.ok(e.boardings > 1000 && r.stats.trips.rail > t7.trips.rail && r.stats.delay < t7.delay);
});
test('doubling trains on line A attracts riders', (t) => {
  const s = run({ boost: { A: 2 } }).stats;
  t.diagnostic(`rail ${pct(s.trips.rail, t7.trips.rail)} delay ${pct(s.delay, t7.delay)}`);
  assert.ok(s.trips.rail > t7.trips.rail);
});
