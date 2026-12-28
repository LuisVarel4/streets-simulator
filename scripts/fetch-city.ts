/** Downloads the raw inputs for a city into data/raw/<city>. Nothing here is committed. */
import fs from 'node:fs';
import { readJSON } from './lib.ts';
const city = process.argv[2] ?? 'medellin', cfg = readJSON(`data/reference/${city}/city.json`), [W, S, E, N] = cfg.bbox, RAW = `data/raw/${city}`;
const box = `[out:json][timeout:300][bbox:${S},${W},${N},${E}];`;
const Q: Record<string, string> = {
  roads: `${box}way[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|busway)$"];out geom qt;`,
  other: `${box}(relation[route~"^(subway|light_rail|tram|train)$"];relation[route=aerialway];relation[route=bus][network~"etropl|SITVA|Metro",i];way[railway~"^(subway|light_rail|tram)$"];way[waterway=river];way[leisure=park];way[landuse~"^(forest|grass|recreation_ground|cemetery)$"];way[natural=water];way[aeroway=runway];relation[boundary=administrative][admin_level~"^(6|7)$"];);out geom qt;`,
  l80: `${box}(node[railway~"^(station|tram_stop|stop)$"];nwr[aerialway=station];nwr[public_transport~"^(station|stop_area)$"];);out tags geom;`,
  poi: `${box}(nwr[shop];nwr[office];nwr[amenity~"^(university|college|school|hospital|clinic|bank|restaurant|cafe|fast_food|marketplace|townhall|courthouse|theatre|cinema|bus_station|pharmacy)$"];way[landuse~"^(industrial|commercial|retail)$"];way[building~"^(office|commercial|industrial|retail|warehouse)$"];);out center tags qt;`,
};
fs.mkdirSync(RAW, { recursive: true });
const save = async (name: string, res: Response) => {
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const b = Buffer.from(await res.arrayBuffer()); fs.writeFileSync(`${RAW}/${name}`, b); console.log(name, (b.length / 1e6).toFixed(1), 'MB');
};
// Overpass allows two slots per client: keep its queries in order, fetch the other files alongside
await Promise.all([
  (async () => { for (const [k, q] of Object.entries(Q)) await save(`${k}.json`, await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'streets-simulator/0.1' }, body: new URLSearchParams({ data: q }) })); })(),
  ...Object.entries(cfg.downloads as Record<string, string>).map(async ([name, url]) => save(name, await fetch(url))),
]);
