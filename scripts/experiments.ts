/** Runs the example scenarios quoted on the landing page. One process per scenario: node scripts/experiments.ts medellin plates */
import fs from 'node:fs';
import { linksNamed, run, today, widen } from '../tests/helpers.ts';
const S: Record<string, () => any> = {
  plates: () => ({ plates: false }),
  metro80: () => ({ planned: ['E'] }),
  lane80: () => ({ lanes: widen(linksNamed(/^(Avenida|Carrera) 80$/), 1) }),
  closeRegional: () => ({ lanes: Object.fromEntries(linksNamed(/^Avenida Regional/).map((l) => [l, [0, 0]])) }),
  fewerCars: () => ({ carLevel: 0.8 }),
};
const [, , city = 'medellin', id] = process.argv;
const a = today(7).stats, b = run({ hour: 7, ...S[id]() }, 24).stats, d = (x: number, y: number) => +((x / y - 1) * 100).toFixed(1);
fs.mkdirSync(`data/reference/${city}/experiments`, { recursive: true });
const out = { id, hour: 7, speed: d(b.speed, a.speed), delay: d(b.delay, a.delay), rail: d(b.trips.rail, a.trips.rail), car: d(b.trips.car, a.trips.car) };
fs.writeFileSync(`data/reference/${city}/experiments/${id}.json`, JSON.stringify(out));
console.log(out);
