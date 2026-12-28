/** Runs the traffic model off the main thread. A new request makes the current one stop at its next iteration. */
import { Model, isToday, type Scenario, type Solved, type Warm } from './engine.ts';
import { loadPack } from './pack.ts';
import type { BaselineMeta, Demand, DemandMeta, Network, NetworkMeta, TransitLine } from './types.ts';

export type ToWorker = { type: 'init'; path: string; center: [number, number] } | { type: 'solve'; id: number; scenario: Scenario };
export type FromWorker = { type: 'ready' } | { type: 'error'; message: string } | { type: 'result'; id: number; step: number; of: number; done: boolean; result: Omit<Solved, 'asc' | 'crowd'> };

const ITERATIONS = 12;
let ready: Promise<{ model: Model; meta: BaselineMeta; flow: Uint16Array }>;
let latest = 0;
const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);
const breathe = () => new Promise((r) => setTimeout(r));

async function init(path: string, center: [number, number]) {
  const [net, dem, base, lines] = await Promise.all([
    loadPack<NetworkMeta, Omit<Network, 'meta'>>(`${path}/network.dat`), loadPack<DemandMeta, Omit<Demand, 'meta'>>(`${path}/demand.dat`),
    loadPack<BaselineMeta, { flow: Uint16Array }>(`${path}/baseline.dat`), fetch(`${path}/transit.json`).then((r) => r.json() as Promise<TransitLine[]>),
  ]);
  dem.meta.working = base.meta.working;
  return { model: new Model(net, dem, lines, center), meta: base.meta, flow: base.flow };
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'init') { ready = init(data.path, data.center); await ready; return post({ type: 'ready' }); }
    const { id, scenario } = data;
    latest = id;
    const { model, meta, flow } = await ready;
    await breathe(); // let a newer request overtake this one
    if (latest !== id || isToday(scenario)) return;
    const n = 2 * model.net.meta.links, h = meta.hours[scenario.hour];
    const warm: Warm = { flow: Float32Array.from(flow.subarray(scenario.hour * n, (scenario.hour + 1) * n)), crowd: h.crowd };
    const run = model.steps(scenario, { iterations: ITERATIONS, asc: h.asc, warm });
    for (let step = 1; ; step++) {
      const r = run.next();
      if (latest !== id) return;
      if (r.done || step % 3 === 1) {
        const { asc: _a, crowd: _c, ...result } = r.done ? r.value : r.value();
        post({ type: 'result', id, step: Math.min(step, ITERATIONS), of: ITERATIONS, done: !!r.done, result });
      }
      if (r.done) return;
      await breathe();
    }
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
