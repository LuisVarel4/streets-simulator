import { Model, TODAY, type Scenario, type Warm } from '../src/sim/engine.ts';
import type { BaselinePack } from '../src/sim/types.ts';
import { readJSON, readPack } from '../scripts/lib.ts';

const D = 'public/cities/medellin/';
export const model = new Model(readPack(D + 'network.dat') as any, readPack(D + 'demand.dat') as any, readJSON(D + 'transit.json'), readJSON('data/reference/medellin/city.json').center);
export const base = readPack(D + 'baseline.dat') as unknown as BaselinePack;
model.dem.meta.working = base.meta.working;
export const today = (hour: number) => base.meta.hours[hour];
export function run(change: Partial<Scenario>, iterations = 12) {
  const sc = { ...TODAY, hour: 7, ...change }, h = today(sc.hour), n = 2 * model.net.meta.links;
  const warm: Warm = { flow: Float32Array.from(base.flow.subarray(sc.hour * n, (sc.hour + 1) * n)), crowd: h.crowd };
  return model.solve(sc, { iterations, asc: h.asc, warm });
}
export const linksNamed = (re: RegExp) => Array.from({ length: model.net.meta.links }, (_, l) => l).filter((l) => re.test(model.net.meta.names[model.net.linkName[l]]));
export const widen = (ls: number[], by: number) => Object.fromEntries(ls.map((l) => [l, [model.net.lanesF[l] && model.net.lanesF[l] + by, model.net.lanesB[l] && model.net.lanesB[l] + by] as [number, number]]));
export const pct = (a: number, b: number) => ((a / b - 1) * 100).toFixed(2) + '%';
