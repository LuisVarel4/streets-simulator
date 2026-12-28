import { cities, DEFAULT_CITY } from '../cities/index.ts';
import { fill, ui, type Lang } from '../i18n/ui.ts';
import { baselineResult, isToday, plateActive, type NewLine, type Result, type Scenario } from '../sim/engine.ts';
import { loadPack } from '../sim/pack.ts';
import type { BaselineMeta, Network, NetworkMeta, RoadClass, TransitLine, TransitMode } from '../sim/types.ts';
import type { FromWorker, ToWorker } from '../sim/worker.ts';
import { lengthKm, metres, streetIds, type LngLat } from './geometry.ts';
import { createMap, type CityMap } from './map.ts';
import { fresh, fromHash, History, load, sanitize, save, toHash } from './scenario.ts';
import { VehicleLayer } from './vehicles.ts';

const lang: Lang = document.documentElement.lang === 'es' ? 'es' : 'en', t = ui[lang], loc = lang === 'es' ? 'es-CO' : 'en-US';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const n0 = (v: number) => Math.round(v).toLocaleString(loc), n1 = (v: number) => v.toLocaleString(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const h24 = (h: number) => `${h}:00`;
/** el('p.note', 'text', child…) – text always goes in as text */
function el(spec: string, ...kids: (Node | string | null)[]): HTMLElement {
  const [tag, ...cls] = spec.split('.'), e = document.createElement(tag);
  if (cls.length) e.className = cls.join(' ');
  e.append(...kids.filter((k): k is Node | string => k !== null));
  return e;
}
const button = (label: string, on: () => void, cls = 'btn', aria?: string) => { const b = el(`button.${cls}`, label) as HTMLButtonElement; b.type = 'button'; b.onclick = on; if (aria) b.setAttribute('aria-label', aria), (b.title = aria); return b; };

type Tool = 'explore' | 'widen' | 'street' | 'line';
const city = cities[$('app').dataset.city ?? DEFAULT_CITY] ?? cities[DEFAULT_CITY], path = `/cities/${city.id}`;
const LINE: Record<Exclude<TransitMode, never>, { capacity: number; speed: number; headway: number; color: string }> = {
  metro: { capacity: 35000, speed: 36, headway: 3.5, color: '#F2384B' }, tram: { capacity: 8000, speed: 22, headway: 4, color: '#2C9A6C' },
  cable: { capacity: 3500, speed: 18, headway: 0.2, color: '#8A4FA3' }, brt: { capacity: 3300, speed: 17, headway: 2.8, color: '#1A74C4' },
};
const STREET: { cls: RoadClass; key: 'street' | 'avenue' | 'expressway'; lanes: number }[] = [{ cls: 'secondary', key: 'street', lanes: 1 }, { cls: 'primary', key: 'avenue', lanes: 2 }, { cls: 'expressway', key: 'expressway', lanes: 3 }];

let net: Network, base: { meta: BaselineMeta; flow: Uint16Array }, transit: TransitLine[], cm: CityMap, cars: VehicleLayer, worker: Worker;
let street: Int32Array;
let sc: Scenario, hist: History, shown: Result, today: Result;
let tool: Tool = 'explore', sel: number[] = [], picked = -1, whole = true, dir: 0 | 1 | 2 = 0, day = Math.min(4, (new Date().getDay() + 6) % 7);
let draft: { p: LngLat; node: number }[] = [], streetKind = 1, lineKind: TransitMode = 'metro', request = 0;

async function boot() {
  if (!document.createElement('canvas').getContext('webgl2')) return fail(t.noWebgl);
  try {
    worker = new Worker(new URL('../sim/worker.ts', import.meta.url), { type: 'module' });
    worker.postMessage({ type: 'init', path, center: city.center } satisfies ToWorker);
    worker.onmessage = onWorker;
    const [a, b, tr, local, land] = await Promise.all([
      loadPack<NetworkMeta, Omit<Network, 'meta'>>(`${path}/network.dat`), loadPack<BaselineMeta, { flow: Uint16Array }>(`${path}/baseline.dat`),
      fetch(`${path}/transit.json`).then((r) => r.json()), loadPack<{ names: string[] }, { shapeStart: Uint32Array; shape: Int32Array; name: Uint16Array }>(`${path}/local.dat`), fetch(`${path}/land.json`).then((r) => r.json()),
    ]);
    net = a; base = b; transit = tr; street = streetIds(net);
    sc = sanitize((await fromHash(location.hash)) ?? example() ?? load(city.id), net.meta.links, net.meta.nodes) ?? fresh();
    if (location.hash || location.search) history.replaceState(null, '', location.pathname);
    hist = new History(sc);
    today = shown = baselineResult(net, base, sc.hour, city.center);
    cm = await createMap($('map'), city, net, local, land);
  } catch (e) { console.error(e); return fail(t.loadError); }
  const small = matchMedia('(max-width: 820px)').matches;
  cars = new VehicleLayer(net, cm.shapes, small ? 2200 : 6000);
  cars.onScale = (n) => { $('dot').textContent = n < 1.3 ? t.dot1 : fill(t.dot, { n: n0(n) }); };
  cars.playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  buildTimeline(); wire(); apply(false);
  cm.map.addLayer(cars, 'street-names');
  playLabel();
  $('loading').remove();
  $('app').dataset.ready = 'true';
}
const fail = (m: string) => { $('loading').textContent = m; $('loading').classList.add('failed'); };

/** ?try=… links from the landing page */
function example(): unknown {
  const id = new URLSearchParams(location.search).get('try');
  const named = (re: RegExp) => Array.from({ length: net.meta.links }, (_, l) => l).filter((l) => re.test(net.meta.names[net.linkName[l]]));
  if (id === 'plates') return { hour: 7, plates: false };
  if (id === 'metro80') return { hour: 7, planned: ['E'] };
  if (id === 'fewerCars') return { hour: 7, carLevel: 0.8 };
  if (id === 'closeRegional') return { hour: 7, lanes: Object.fromEntries(named(/^Avenida Regional/).map((l) => [l, [0, 0]])) };
  if (id === 'lane80') return { hour: 7, lanes: Object.fromEntries(named(/^(Avenida|Carrera) 80$/).map((l) => [l, [net.lanesF[l] && net.lanesF[l] + 1, net.lanesB[l] && net.lanesB[l] + 1]])) };
  return null;
}

// ── State → screen ─────────────────────────────────────────────────────────────────────────────
const lines = (): NewLine[] => [...transit.filter((l) => !(l as any).planned || sc.planned.includes(l.id)), ...sc.lines];

/** Call after any change to the scenario */
function apply(record = true) {
  if (record) { hist.push(sc); save(city.id, sc); }
  if (today.hour !== sc.hour) today = baselineResult(net, base, sc.hour, city.center);
  cm.lanes(sc.lanes); cm.streets(sc.streets); cm.lines(lines());
  cars.setLines(lines().map((l) => ({ ...l, headway: l.headway / (sc.boost[l.id] ?? 1) })));
  request++;
  if (isToday(sc)) { busy(0); show(today); }
  else {
    busy(0.04);
    if (shown.hour !== sc.hour || shown.flow.length !== 2 * (net.meta.links + sc.streets.length)) show(grown(today)); // something sensible while the model runs
    worker.postMessage({ type: 'solve', id: request, scenario: sc } satisfies ToWorker);
  }
  controls();
}
/** today's traffic, sized for the scenario's extra streets */
function grown(r: Result): Result {
  const size = 2 * (net.meta.links + sc.streets.length), g = (a: Float32Array) => { const x = new Float32Array(size); x.set(a); return x; };
  return { ...r, flow: g(r.flow), ratio: g(r.ratio), speed: g(r.speed) };
}
let running = false;
function busy(f: number) { running = f > 0 && f < 1; $('progress').style.transform = `scaleX(${f >= 1 ? 0 : f})`; $('results').setAttribute('aria-busy', String(running)); }
function onWorker({ data }: MessageEvent<FromWorker>) {
  if (data.type === 'error') { console.error(data.message); if (cm) $('verdict').textContent = t.loadError; busy(0); return; }
  if (data.type !== 'result' || data.id !== request) return;
  busy(data.done ? 1 : data.step / data.of); show(data.result);
}
function show(r: Result) { shown = r; cm.paint(r, net.meta.links); cars.update(r, sc); results(); selection(); transitList(); }

function delta(now: number, was: number, goodWhenUp: boolean, digits = 1) {
  const d = (now / was - 1) * 100;
  if (!Number.isFinite(d) || Math.abs(d) < 0.5) return el('span.delta', t.same);
  const s = el(`span.delta.${d > 0 === goodWhenUp ? 'good' : 'bad'}`, `${d > 0 ? '▲' : '▼'} ${Math.abs(d).toLocaleString(loc, { maximumFractionDigits: digits })} %`);
  return s;
}
function results() {
  const a = shown.stats, b = today.stats, same = isToday(sc);
  $('verdict').textContent = running ? t.solving + '…' : fill(same ? t.today : t.vsToday, { h: h24(sc.hour) });
  const row = (label: string, value: string, unit: string, d: HTMLElement | null) => el('div.stat', el('dt', label), el('dd', el('b', value), unit ? el('small', unit) : null, d));
  $('stats').replaceChildren(
    row(t.speed, n1(a.speed), 'km/h', same ? null : delta(a.speed, b.speed, true)), row(t.delay, n0(a.delay), t.delayUnit, same ? null : delta(a.delay, b.delay, false)),
    row(t.onStreet, n0(a.vehicles), '', same ? null : delta(a.vehicles, b.vehicles, false)), row(t.riders, n0(a.trips.rail), t.ridersUnit, same ? null : delta(a.trips.rail, b.trips.rail, true)),
    row(t.jammed, `${n1(a.jammedKm * 100)} %`, '', same ? null : delta(a.jammedKm, b.jammedKm, false)));
  // corridors: long enough to matter, ranked by time lost
  const by = new Map<number, { l: number; km: number; min: number; top: number }>();
  for (let l = 0; l < net.meta.links; l++) {
    const n = street[l]; if (n < 0 || net.linkClass[l] > 3) continue;
    const c = by.get(n) ?? by.set(n, { l, km: 0, min: 0, top: 0 }).get(n)!;
    for (const e of [2 * l, 2 * l + 1]) if (shown.speed[e] > 0) { const km = (shown.flow[e] * net.linkLen[l]) / 1000; c.km += km; c.min += km / shown.speed[e]; if (km > c.top) (c.top = km), (c.l = l); }
  }
  const worst = [...by].filter(([, c]) => c.km > 2500).sort((x, y) => x[1].km / x[1].min - y[1].km / y[1].min).slice(0, 5);
  $('slowest').replaceChildren(...worst.map(([, c]) => { const b = button('', () => { setTool('widen'); pick(c.l, true); fly(sel.flatMap((l) => cm.shapes[l])); }, 'row'); b.append(el('span', net.meta.names[net.linkName[c.l]]), el('b', `${n1(c.km / c.min)} km/h`)); return el('li', b); }));
  changes();
}
function changes() {
  const items: HTMLElement[] = [], item = (label: string, detail: string, go: () => void, del: () => void) => {
    const b = button('', go, 'row'); b.append(el('span', label), el('small', detail)); b.title = t.find;
    items.push(el('li.change', b, button('×', () => { del(); apply(); }, 'x', `${t.remove}: ${label}`)));
  };
  sc.lines.forEach((l) => item(l.name, `${l.stations.length} ${t.stations}, ${n1(l.km[l.km.length - 1])} km`, () => fly(l.path), () => { sc.lines = sc.lines.filter((x) => x.id !== l.id); delete sc.boost[l.id]; }));
  sc.streets.forEach((s) => item(s.name, `${s.lanes} ${t.lanesEach}, ${n1(lengthKm(s.path))} km`, () => fly(s.path), () => { sc.streets = sc.streets.filter((x) => x.id !== s.id); }));
  const groups = new Map<string, number[]>();
  for (const k of Object.keys(sc.lanes)) { const l = +k, d = sc.lanes[l][0] + sc.lanes[l][1] - net.lanesF[l] - net.lanesB[l], key = `${street[l] < 0 ? 'l' + l : street[l]}|${sc.lanes[l][0] + sc.lanes[l][1] === 0 ? 'x' : Math.sign(d)}`; (groups.get(key) ?? groups.set(key, []).get(key)!).push(l); }
  for (const [k, ls] of groups) { const kind = k.split('|')[1], km = ls.reduce((s, l) => s + net.linkLen[l], 0) / 1000; item(net.meta.names[net.linkName[ls[0]]] || t.unnamed, `${kind === 'x' ? t.closed : kind === '-1' ? t.removeLane : t.addLane}, ${n1(km)} km`, () => { setTool('widen'); pick(ls[0], ls.length > 1); fly(sel.flatMap((l) => cm.shapes[l])); }, () => ls.forEach((l) => delete sc.lanes[l])); }
  $('changes').replaceChildren(...items); $('no-changes').hidden = items.length > 0;
}
/** room taken by whatever menus are showing */
const pad = (top = 0) => {
  const d = $('app').dataset, f = d.fold ?? '', clean = 'clean' in d;
  if (innerWidth <= 820) return clean ? { left: 16, right: 16, top: 70, bottom: 30 } : { left: 24, right: 24, top: 120, bottom: 200 };
  return { left: clean || f.includes('left') ? 70 : 360, right: clean || f.includes('right') ? 40 : 340, top: clean ? 40 : Math.max(90, top), bottom: clean || f.includes('time') ? 40 : 180 };
};
/** hides every menu, or brings them back */
function clean(on: boolean) {
  if (on) { setTool('explore'); $('app').dataset.clean = ''; } else delete $('app').dataset.clean;
  $('menus').hidden = !on; (on ? $('menus') : $('hide')).focus({ preventScroll: true });
}
const fly = (p: LngLat[]) => {
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  cm.map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: pad(tool === 'widen' ? 345 : 100), maxZoom: 14.6, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900 });
};

// ── Controls ───────────────────────────────────────────────────────────────────────────────────
function controls() {
  for (const [id, k] of [['cars', 'carLevel'], ['motos', 'motoLevel'], ['working', 'truckLevel']] as const) { ($(id) as HTMLInputElement).value = String(sc[k] * 100); $(id + '-out').textContent = `${Math.round(sc[k] * 100)} %`; }
  ($('plates') as HTMLInputElement).checked = sc.plates; $('plates-state').textContent = sc.plates ? t.platesOn : t.platesOff;
  const [a, b] = city.plates.days[day];
  $('plates-text').textContent = !sc.plates ? t.platesLifted : plateActive(sc.hour) ? fill(t.platesNow, { a, b }) : t.platesNight;
  $('plate-digits').replaceChildren(...[a, b].map((d) => el('span.plate', 'ABC 12', el('b', String(d)))));
  $('plate-digits').classList.toggle('off', !sc.plates || !plateActive(sc.hour));
  $('days').querySelectorAll('button').forEach((x, i) => x.setAttribute('aria-pressed', String(i === day)));
  ($('hour') as HTMLInputElement).value = String(sc.hour); $('hour').setAttribute('aria-valuetext', h24(sc.hour)); $('clock').textContent = h24(sc.hour);
  $('bars').childNodes.forEach((x, i) => (x as HTMLElement).classList.toggle('on', i === sc.hour));
  document.querySelectorAll<HTMLElement>('[data-hour]').forEach((x) => x.setAttribute('aria-pressed', String(+x.dataset.hour! === sc.hour)));
  ($('undo') as HTMLButtonElement).disabled = !hist.canUndo; ($('redo') as HTMLButtonElement).disabled = !hist.canRedo;
  ($('reset') as HTMLButtonElement).disabled = isToday(sc);
}
const STEPS = [0.5, 1, 1.5, 2, 3, 4];
function transitList() {
  const all = [...transit, ...sc.lines];
  $('lines').replaceChildren(...all.map((l) => {
    const off = (l as any).planned && !sc.planned.includes(l.id), k = sc.boost[l.id] ?? 1, load = shown.lines.find((x) => x.id === l.id);
    const badge = el('span.badge', l.ref); badge.style.background = l.color;
    const step = (d: number) => { const i = Math.min(STEPS.length - 1, Math.max(0, STEPS.indexOf(k) + d)); if (STEPS[i] === 1) delete sc.boost[l.id]; else sc.boost[l.id] = STEPS[i]; apply(); };
    const less = button('−', () => step(-1), 'step', `${t.trains} ${l.name} −`), more = button('+', () => step(1), 'step', `${t.trains} ${l.name} +`);
    less.disabled = k === STEPS[0]; more.disabled = k === STEPS[STEPS.length - 1];
    const planned = (l as any).planned ? button(off ? t.addPlanned : t.removePlanned, () => { sc.planned = off ? [...sc.planned, l.id] : sc.planned.filter((x) => x !== l.id); apply(); if (off) fly(l.path); }, 'btn.small') : null;
    return el('li.line', badge, el('div', el('span.line-name', l.name), el('small', off ? `${t.planned}, ${city.plannedLine?.opens ?? ''}` : load ? `${n0(load.ratio * 100)} % ${t.crowd}` : '')), planned && off ? planned : el('div.stepper', less, el('output', k === 1 ? t.normal : `${k.toLocaleString(loc)}×`), more), planned && !off ? planned : null);
  }));
}
function buildTimeline() {
  const v = base.meta.hours.map((h) => h.stats.vehicles), max = Math.max(...v);
  $('bars').replaceChildren(...v.map((x, h) => { const b = el('span'); b.style.height = `${Math.max(3, (x / max) * 100)}%`; b.title = `${h24(h)}, ${n0(x)}`; if (h >= city.plates.from && h < city.plates.to) b.classList.add('ruled'); return b; }));
}
function playLabel() { $('play').title = cars.playing ? t.pause : t.play; $('play').setAttribute('aria-label', $('play').title); $('play').setAttribute('aria-pressed', String(!cars.playing)); }

function wire() {
  const slide = (id: string, k: 'carLevel' | 'motoLevel' | 'truckLevel') => {
    const i = $(id) as HTMLInputElement;
    i.oninput = () => { $(id + '-out').textContent = `${i.value} %`; }; i.onchange = () => { sc[k] = +i.value / 100; apply(); };
  };
  slide('cars', 'carLevel'); slide('motos', 'motoLevel'); slide('working', 'truckLevel');
  ($('plates') as HTMLInputElement).onchange = (e) => { sc.plates = (e.target as HTMLInputElement).checked; apply(); };
  $('days').replaceChildren(...t.days.map((d, i) => button(d, () => { day = i; controls(); }, 'chip')));
  const hour = $('hour') as HTMLInputElement; let wait = 0;
  hour.oninput = () => { sc.hour = +hour.value; controls(); clearTimeout(wait); wait = window.setTimeout(() => apply(), 120); };
  document.querySelectorAll<HTMLElement>('[data-hour]').forEach((b) => (b.onclick = () => { sc.hour = +b.dataset.hour!; apply(); }));
  document.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool as Tool)));
  const travel = (s: Scenario | null) => { if (!s) return; sc = s; clearDraft(); sel = []; picked = -1; cm.select([]); save(city.id, sc); apply(false); };
  $('undo').onclick = () => travel(hist.undo()); $('redo').onclick = () => travel(hist.redo());
  $('reset').onclick = () => { sc = fresh(sc.hour); sel = []; picked = -1; cm.select([]); clearDraft(); apply(); };
  $('share').onclick = async () => {
    const url = location.origin + location.pathname + (await toHash(sc));
    try { await navigator.clipboard.writeText(url); toast(t.shared); } catch { history.replaceState(null, '', url); toast(url.slice(0, 60) + '…'); }
  };
  document.querySelectorAll<HTMLElement>('[data-for]').forEach((b) => (b.onclick = () => $(b.dataset.for!).click()));
  $('play').onclick = () => { cars.playing = !cars.playing; playLabel(); cm.map.triggerRepaint(); };
  $('hide').onclick = () => clean(true); $('menus').onclick = () => clean(false);
  $('whole').onclick = () => cm.map.fitBounds(city.extent, { padding: pad(), bearing: 0, pitch: 0, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900 });
  document.querySelectorAll<HTMLElement>('.fold').forEach((b) => (b.onclick = () => { const a = $('app'), s = new Set((a.dataset.fold ?? '').split(' ').filter(Boolean)), id = b.dataset.fold!; s.has(id) ? s.delete(id) : s.add(id); a.dataset.fold = [...s].join(' '); b.setAttribute('aria-expanded', String(!s.has(id))); }));
  $('zoom-in').onclick = () => cm.map.zoomIn(); $('zoom-out').onclick = () => cm.map.zoomOut();
  document.querySelectorAll<HTMLElement>('[data-sheet]').forEach((b) => (b.onclick = () => { const a = $('app'), s = b.dataset.sheet!; a.dataset.open = a.dataset.open === s ? '' : s; document.querySelectorAll('[data-sheet]').forEach((x) => x.setAttribute('aria-expanded', String((x as HTMLElement).dataset.sheet === a.dataset.open))); }));
  addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).matches('input[type=text]')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); travel(e.shiftKey ? hist.redo() : hist.undo()); }
    else if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey) clean(!('clean' in $('app').dataset));
    else if (e.key === 'Escape' && 'clean' in $('app').dataset) clean(false);
    else if (e.key === 'Escape') { if (draft.length) clearDraft(); else setTool('explore'); }
    else if (e.key === 'Enter' && draft.length > 1 && !(e.target as HTMLElement).matches('button')) finish();
    else if (e.key === 'Backspace' && draft.length && !(e.target as HTMLElement).matches('input[type=number]')) { draft.pop(); drawDraft(); selection(); }
  });
  cm.map.on('click', (e) => click([e.lngLat.lng, e.lngLat.lat], e.point));
  cm.map.on('mousemove', (e) => {
    const c = cm.map.getCanvas();
    if (tool === 'street' || tool === 'line') { c.style.cursor = 'crosshair'; if (draft.length) drawDraft([e.lngLat.lng, e.lngLat.lat]); }
    else c.style.cursor = hit(e.point) >= 0 ? 'pointer' : '';
  });
  setTool('explore');
}
let toastTimer = 0;
function toast(m: string) { const x = $('toast'); x.textContent = m; x.hidden = false; clearTimeout(toastTimer); toastTimer = window.setTimeout(() => (x.hidden = true), 4200); }

// ── Editing streets ────────────────────────────────────────────────────────────────────────────
function hit(p: { x: number; y: number }, layer = 'main'): number {
  const r = 7, f = cm.map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: [layer] });
  if (!f.length) return -1;
  f.sort((a, b) => (a.properties.c ?? 0) - (b.properties.c ?? 0));
  return Number(f[0].id ?? 0);
}
function setTool(x: Tool) {
  tool = x; clearDraft(false);
  document.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === x)));
  if (x === 'street' || x === 'line') { sel = []; picked = -1; cm.select([]); }
  cm.map.doubleClickZoom[x === 'street' || x === 'line' ? 'disable' : 'enable']();
  selection();
}
function pick(l: number, all = whole) { picked = l; whole = all; sel = all && street[l] >= 0 ? sameStreet(l) : [l]; cm.select(sel); selection(); }
const sameStreet = (l: number) => { const o: number[] = []; for (let i = 0; i < street.length; i++) if (street[i] === street[l]) o.push(i); return o; };
const lanesOf = (l: number): [number, number] => sc.lanes[l] ?? [net.lanesF[l], net.lanesB[l]];

function click(p: LngLat, px: { x: number; y: number }) {
  if (tool === 'street') return addPoint(p, px);
  if (tool === 'line') { draft.push({ p, node: -1 }); drawDraft(); return selection(); }
  if ('clean' in $('app').dataset) return; // just looking
  const l = hit(px);
  if (l >= 0) { if (tool === 'explore') setTool('widen'); return pick(l); }
  if (tool === 'widen' && cm.map.getZoom() > 12.5 && hit(px, 'local') >= 0) toast(t.hintLocal);
  sel = []; picked = -1; cm.select([]); selection();
}
function changeLanes(by: number) {
  for (const l of sel) {
    const w = lanesOf(l).slice() as [number, number], had = [net.lanesF[l], net.lanesB[l]];
    // a one-way street stays one-way unless this very stretch is edited in the other direction
    for (const s of [0, 1] as const) if ((dir === 0 ? had[s] > 0 : dir - 1 === s) && (had[s] > 0 || !whole)) w[s] = Math.min(8, Math.max(0, w[s] + by));
    if (w[0] === had[0] && w[1] === had[1]) delete sc.lanes[l]; else sc.lanes[l] = w;
  }
  apply();
}
function selection() {
  const box = $('context'); box.hidden = false;
  if (tool === 'street' || tool === 'line') return drawPanel(box);
  if (picked < 0) { box.hidden = tool !== 'widen'; box.replaceChildren(el('p', t.hintWiden)); return; }
  const l = picked, [f, b] = lanesOf(l), e = shown.flow[2 * l] >= shown.flow[2 * l + 1] ? 2 * l : 2 * l + 1, name = net.meta.names[net.linkName[l]] || t.unnamed;
  const seg = (label: string, items: [string, boolean, () => void][]) => { const g = el('div.seg', ...items.map(([s, on, go]) => { const x = button(s, go, 'chip'); x.setAttribute('aria-pressed', String(on)); return x; })); g.setAttribute('role', 'group'); g.setAttribute('aria-label', label); return g; };
  const edited = sel.some((x) => sc.lanes[x]), count = dir === 2 ? b : dir === 1 ? f : net.lanesB[l] ? `${f} + ${b}` : f;
  const less = button('−', () => changeLanes(-1), 'step.big', t.removeLane), more = button('+', () => changeLanes(1), 'step.big', t.addLane);
  box.replaceChildren(
    el('header', el('h2', name), button('×', () => { sel = []; picked = -1; cm.select([]); setTool('explore'); }, 'x', t.close)),
    el('p.muted', f + b === 0 ? t.closed : `${n1(shown.speed[e])} km/h, ${n0(shown.ratio[e] * 100)} % ${t.capacityUse}, ${n0(shown.flow[e])} ${t.volume}`),
    ...(net.linkName[l] ? [seg(t.kind, [[t.whole, whole, () => pick(l, true)], [t.stretch, !whole, () => pick(l, false)]])] : []),
    ...(net.lanesF[l] && net.lanesB[l] ? [seg(t.direction, [[t.both, dir === 0, () => { dir = 0; selection(); }], [t.forward, dir === 1, () => { dir = 1; selection(); }], [t.back, dir === 2, () => { dir = 2; selection(); }]])] : []),
    el('div.lanes', less, el('div', el('b', String(count)), el('small', t.lanesEach)), more),
    ...(edited ? [button(t.restore, () => { sel.forEach((x) => delete sc.lanes[x]); apply(); }, 'btn.small')] : []));
}

// ── Drawing ────────────────────────────────────────────────────────────────────────────────────
function junction(p: LngLat, maxPx: number): number {
  const q = cm.map.project(p); let best = -1, d = maxPx;
  for (let i = 0; i < net.meta.nodes; i++) {
    if (Math.abs(net.nodeLon[i] - p[0]) > 0.03 || Math.abs(net.nodeLat[i] - p[1]) > 0.03) continue;
    const r = cm.map.project([net.nodeLon[i], net.nodeLat[i]]), k = Math.hypot(r.x - q.x, r.y - q.y);
    if (k < d) (d = k), (best = i);
  }
  return best;
}
function addPoint(p: LngLat, _px: { x: number; y: number }) {
  const j = junction(p, 26);
  if (j < 0 && !draft.length) return toast(t.hintStreetFar);
  if (j >= 0 && draft.length && draft[draft.length - 1].node === j) return finish();
  draft.push(j >= 0 ? { p: [net.nodeLon[j], net.nodeLat[j]], node: j } : { p, node: -1 });
  drawDraft(); selection();
}
const draftColor = () => (tool === 'line' ? LINE[lineKind].color : '#12263A');
function drawDraft(cursor?: LngLat) { const p = draft.map((d) => d.p); cm.draft(cursor ? [...p, cursor] : p, p, draftColor()); }
function clearDraft(panel = true) { draft = []; if (cm) cm.draft([], [], '#12263A'); if (panel) selection(); }
function finish() {
  if (draft.length < 2) return;
  const id = Math.random().toString(36).slice(2, 8), p = draft.map((d) => d.p);
  if (tool === 'street') {
    const end = draft[draft.length - 1];
    if (end.node < 0 || end.node === draft[0].node) return toast(t.hintStreetFar);
    const k = STREET[streetKind];
    sc.streets.push({ id, name: `${t.customStreet} ${sc.streets.length + 1}`, path: p, a: draft[0].node, b: end.node, lanes: ($('new-lanes') as HTMLInputElement | null) ? +($('new-lanes') as HTMLInputElement).value : k.lanes, twoWay: true, cls: k.cls });
  } else {
    const k = LINE[lineKind], km = p.map(() => 0); for (let i = 1; i < p.length; i++) km[i] = km[i - 1] + metres(p[i - 1], p[i]) / 1000;
    const { color, ...spec } = k, n = sc.lines.length + 1;
    sc.lines.push({ id: 'n' + id, ref: `+${n}`, name: `${fill(t.customLine, { kind: t[lineKind] })} ${n}`, mode: lineKind, color, ...spec, path: p, km, stations: p.map((q, i) => ({ name: `${t.station} ${i + 1}`, lon: q[0], lat: q[1] })), custom: true });
  }
  clearDraft(false); apply(); selection();
}
function drawPanel(box: HTMLElement) {
  const isLine = tool === 'line', need = isLine ? 2 : 2;
  const kinds = isLine
    ? (Object.keys(LINE) as TransitMode[]).map((k) => { const b = button(t[k], () => { lineKind = k; drawDraft(); selection(); }, 'chip'); b.setAttribute('aria-pressed', String(k === lineKind)); return b; })
    : STREET.map((k, i) => { const b = button(t[k.key], () => { streetKind = i; selection(); }, 'chip'); b.setAttribute('aria-pressed', String(i === streetKind)); return b; });
  const prev = $('new-lanes') as HTMLInputElement | null, keep = prev && prev.dataset.k === String(streetKind) ? prev.value : String(STREET[streetKind].lanes);
  const input = el('input') as HTMLInputElement; Object.assign(input, { type: 'number', min: '1', max: '6', value: keep, id: 'new-lanes' }); input.dataset.k = String(streetKind);
  const lab = el('label.inline', t.lanes, input), done = button(t.finish, finish, 'btn.primary'), k = LINE[lineKind];
  done.disabled = draft.length < need;
  const len = lengthKm(draft.map((d) => d.p));
  box.replaceChildren(el('header', el('h2', isLine ? t.newLine : t.newStreet), button('×', () => setTool('explore'), 'x', t.close)), el('p', isLine ? t.hintLine : t.hintStreet), el('div.seg', ...kinds),
    isLine ? el('p.muted', `${n0(k.capacity)} pax/h, ${k.speed} km/h`) : lab,
    el('div.actions', done, button(t.cancel, () => clearDraft(), 'btn'), el('span.muted', draft.length ? `${isLine ? `${draft.length} ${t.stations}, ` : ''}${n1(len)} km` : '')));
}
boot();
