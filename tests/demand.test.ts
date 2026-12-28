import test from 'node:test';
import assert from 'node:assert/strict';
import { base, model, pct, run, today } from './helpers.ts';

const t7 = today(7).stats;
test('today carries the trips the survey measured, by mode', () => {
  for (const h of [7, 12, 17]) {
    const want = model.hourModes(h), got = Object.values(today(h).stats.trips), k = got.reduce((a, b) => a + b) / want.reduce((a, b) => a + b);
    want.forEach((w, i) => assert.ok(Math.abs(got[i] / k / w - 1) < 0.08, `${h}h mode ${i}: ${got[i] / k} vs ${w}`));
  }
});
test('lifting pico y placa puts more cars out and slows the city', (t) => {
  const s = run({ plates: false }).stats;
  t.diagnostic(`cars ${pct(s.trips.car, t7.trips.car)} motos ${pct(s.trips.moto, t7.trips.moto)} rail ${pct(s.trips.rail, t7.trips.rail)} speed ${pct(s.speed, t7.speed)} delay ${pct(s.delay, t7.delay)}`);
  assert.ok(s.trips.car > t7.trips.car * 1.02 && s.speed < t7.speed);
});
test('30 % more cars slows the city, 40 % fewer frees it', (t) => {
  const up = run({ carLevel: 1.3 }).stats, down = run({ carLevel: 0.6 }).stats;
  t.diagnostic(`+30 %: speed ${pct(up.speed, t7.speed)}; −40 %: speed ${pct(down.speed, t7.speed)}`);
  assert.ok(up.speed < t7.speed && down.speed > t7.speed);
});
test('speeds stay near the published TomTom figures', () => {
  const rush = (base.meta.hours[7].stats.coreSpeed + base.meta.hours[17].stats.coreSpeed) / 2;
  assert.ok(Math.abs(rush - 15.9) < 1.5, `rush ${rush}`);
  assert.ok(Math.abs(base.meta.hours[12].stats.freeSpeed - 34.5) < 2);
});
