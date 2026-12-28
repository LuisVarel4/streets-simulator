import type * as GeoJSON from 'geojson';
import { AttributionControl, Map as MapGL, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { City } from '../cities/index.ts';
import type { NewLine, NewStreet, Result } from '../sim/engine.ts';
import { ROAD_CLASSES, type Network } from '../sim/types.ts';
import { decodeShapes, slice, type LngLat } from './geometry.ts';

setWorkerUrl(workerUrl);
/** volume/capacity → colour: quiet streets recede, jams darken, so it also reads without telling red from green */
export const RAMP: [number, string][] = [[0, '#B3CBE2'], [0.45, '#93B4D4'], [0.7, '#F7BE2D'], [0.9, '#FF8248'], [1.05, '#F2384B'], [1.4, '#8F1239']];
const FONT = ['Overpass Variable'];
const fc = (features: GeoJSON.Feature[] = []): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
const line = (coordinates: LngLat[], properties = {}, id?: number): GeoJSON.Feature => ({ type: 'Feature', id, properties, geometry: { type: 'LineString', coordinates } });
const point = (coordinates: LngLat, properties = {}): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } });

const lanes: ExpressionSpecification = ['coalesce', ['feature-state', 'n'], ['get', 'n']];
const width = (extra: number): ExpressionSpecification => ['interpolate', ['exponential', 1.7], ['zoom'],
  10, ['+', 0.35 + extra * 0.4, ['*', 0.28, lanes]], 13, ['+', 0.9 + extra, ['*', 0.75, lanes]], 16, ['+', 2 + extra * 1.6, ['*', 3.4, lanes]], 19, ['+', 6 + extra * 3, ['*', 22, lanes]]];
const heat: ExpressionSpecification = ['interpolate', ['linear'], ['coalesce', ['feature-state', 'r'], 0], ...RAMP.flat()] as unknown as ExpressionSpecification;

export interface CityMap { map: MapGL; shapes: LngLat[][]; paint(r: Result, links: number): void; lanes(sc: Record<number, [number, number]>): void; streets(s: NewStreet[]): void; lines(l: NewLine[]): void; select(links: number[]): void; draft(path: LngLat[], stops: LngLat[], color: string): void }

export async function createMap(el: HTMLElement, city: City, net: Network, local: { meta: { names: string[] }; shapeStart: Uint32Array; shape: Int32Array; name: Uint16Array }, land: GeoJSON.FeatureCollection): Promise<CityMap> {
  const pts = decodeShapes(net.shape, net.shapeStart), L = net.meta.links;
  const shapes = Array.from({ length: L }, (_, l) => slice(pts, net.shapeStart[l], net.shapeStart[l + 1]));
  const lp = decodeShapes(local.shape, local.shapeStart);
  const localF = Array.from({ length: local.name.length }, (_, l) => line(slice(lp, local.shapeStart[l], local.shapeStart[l + 1]), { name: local.meta.names[local.name[l]] }));
  const mainF = shapes.map((s, l) => line(s, { n: net.lanesF[l] + net.lanesB[l], c: net.linkClass[l], name: net.meta.names[net.linkName[l]] }, l));
  const [W, N, E, S] = city.relief;
  const kind = (k: string): ExpressionSpecification => ['==', ['get', 'kind'], k];
  const geo = (data: GeoJSON.GeoJSON, more = {}) => ({ type: 'geojson' as const, data, ...more });
  const cls = (c: (typeof ROAD_CLASSES)[number]) => ROAD_CLASSES.indexOf(c);
  const label = (size: number | ExpressionSpecification, color: string, halo = 1.6) => ({ paint: { 'text-color': color, 'text-halo-color': '#FFFFFF', 'text-halo-width': halo }, size });

  const style: StyleSpecification = {
    version: 8,
    sources: {
      relief: { type: 'image', url: `/cities/${city.id}/relief.webp`, coordinates: [[W, N], [E, N], [E, S], [W, S]] },
      land: geo(land), local: geo(fc(localF), { tolerance: 0.5, attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>' }),
      main: geo(fc(mainF), { tolerance: 0.3 }), extra: geo(fc()), transit: geo(fc()), stops: geo(fc()), selected: geo(fc()), draft: geo(fc()), draftStops: geo(fc()),
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': '#EAF3FB' } },
      { id: 'relief', type: 'raster', source: 'relief', paint: { 'raster-fade-duration': 0 } },
      { id: 'green', type: 'fill', source: 'land', filter: kind('green'), paint: { 'fill-color': '#CBE7D3', 'fill-opacity': 0.55 } },
      { id: 'water', type: 'fill', source: 'land', filter: kind('water'), paint: { 'fill-color': '#A6D3F7' } },
      { id: 'river', type: 'line', source: 'land', filter: kind('river'), layout: { 'line-cap': 'round' }, paint: { 'line-color': '#A6D3F7', 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 10, 1.2, 14, 5, 17, 30] } },
      { id: 'runway', type: 'line', source: 'land', filter: kind('runway'), paint: { 'line-color': '#D0DDEA', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 11, 2, 16, 40] } },
      { id: 'limits', type: 'line', source: 'land', filter: kind('municipality'), paint: { 'line-color': '#7193B8', 'line-opacity': 0.55, 'line-width': 1, 'line-dasharray': [4, 3] } },
      { id: 'local-case', type: 'line', source: 'local', minzoom: 14, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#C6D7E8', 'line-width': ['interpolate', ['exponential', 1.7], ['zoom'], 14, 2.4, 17, 11, 19, 38] } },
      { id: 'local', type: 'line', source: 'local', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['interpolate', ['linear'], ['zoom'], 11, '#C2D3E4', 14, '#FFFFFF'], 'line-width': ['interpolate', ['exponential', 1.7], ['zoom'], 10, 0.3, 13, 0.8, 14, 1.4, 17, 9, 19, 34] } },
      { id: 'main-case', type: 'line', source: 'main', minzoom: 12, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': width(1.2) } },
      { id: 'main', type: 'line', source: 'main', layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['-', 10, ['get', 'c']] }, paint: { 'line-color': heat, 'line-width': width(0), 'line-opacity': ['case', ['==', lanes, 0], 0.15, 1] } },
      { id: 'extra-case', type: 'line', source: 'extra', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#12263A', 'line-width': width(2.2) } },
      { id: 'extra', type: 'line', source: 'extra', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': heat, 'line-width': width(0) } },
      { id: 'selected', type: 'line', source: 'selected', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#12263A', 'line-gap-width': ['interpolate', ['exponential', 1.7], ['zoom'], 10, 3, 13, 6, 16, 18, 19, 90], 'line-width': 2.2 } },
      { id: 'transit-case', type: 'line', source: 'transit', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.8, 16, 7.5] } },
      { id: 'transit', type: 'line', source: 'transit', filter: ['!=', ['get', 'mode'], 'cable'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, ['match', ['get', 'mode'], 'brt', 0.8, 1.6], 16, ['match', ['get', 'mode'], 'brt', 2.4, 4]] } },
      { id: 'cables', type: 'line', source: 'transit', filter: ['==', ['get', 'mode'], 'cable'], paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.3, 16, 3] } },
      { id: 'street-names', type: 'symbol', source: 'main', minzoom: 12.6, filter: ['!=', ['get', 'name'], ''], layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': ['interpolate', ['linear'], ['zoom'], 12, 11, 17, 15], 'symbol-sort-key': ['get', 'c'], 'symbol-spacing': 340 }, paint: label(0, '#12263A').paint },
      { id: 'local-names', type: 'symbol', source: 'local', minzoom: 15.2, filter: ['!=', ['get', 'name'], ''], layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11.5 }, paint: label(0, '#4F657C').paint },
      { id: 'stops', type: 'circle', source: 'stops', minzoom: 11.3, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 1.8, 14, 4, 17, 8], 'circle-color': '#FFFFFF', 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 1.2, 16, 3] } },
      { id: 'stop-names', type: 'symbol', source: 'stops', minzoom: 13.4, layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12.5, 'text-anchor': 'left', 'text-offset': [0.8, 0], 'text-optional': true }, paint: label(0, '#38618C', 2).paint },
      { id: 'towns', type: 'symbol', source: 'land', maxzoom: 13.2, filter: kind('town'), layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': ['interpolate', ['linear'], ['zoom'], 9, 12, 12.5, 17], 'text-variable-anchor': ['center', 'top', 'bottom'] }, paint: label(0, '#12263A', 2.2).paint },
      { id: 'draft', type: 'line', source: 'draft', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 5, 'line-dasharray': [1, 1.6] } },
      { id: 'draft-stops', type: 'circle', source: 'draftStops', paint: { 'circle-radius': 6, 'circle-color': '#FFFFFF', 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 3 } },
    ],
  };
  await document.fonts.load('16px "Overpass Variable"', 'Medellín');
  const map = new MapGL({
    container: el, style, center: city.center, zoom: city.zoom, minZoom: 9.4, maxZoom: 18.5, maxPitch: 50, attributionControl: false, dragRotate: true,
    maxBounds: [[city.bounds[0][0] - 0.25, city.bounds[0][1] - 0.18], [city.bounds[1][0] + 0.25, city.bounds[1][1] + 0.18]],
  });
  map.addControl(new AttributionControl({ compact: true }), 'bottom-right');
  await new Promise<void>((ok, fail) => { map.once('load', () => ok()); map.once('error', (e) => fail(e.error)); });
  const set = (id: string, f: GeoJSON.Feature[]) => (map.getSource(id) as GeoJSONSource).setData(fc(f));
  let widened = new Set<number>(), extras = 0;
  return {
    map, shapes,
    paint(r) {
      for (let l = 0; l < L; l++) map.setFeatureState({ source: 'main', id: l }, { r: Math.max(r.ratio[2 * l], r.ratio[2 * l + 1]) });
      for (let i = 0; i < extras; i++) map.setFeatureState({ source: 'extra', id: i }, { r: Math.max(r.ratio[2 * (L + i)] || 0, r.ratio[2 * (L + i) + 1] || 0) });
    },
    lanes(edits) {
      for (const l of widened) if (!edits[l]) map.setFeatureState({ source: 'main', id: l }, { n: net.lanesF[l] + net.lanesB[l] });
      widened = new Set(Object.keys(edits).map(Number));
      for (const l of widened) map.setFeatureState({ source: 'main', id: l }, { n: edits[l][0] + edits[l][1] });
    },
    streets(s) { extras = s.length; set('extra', s.map((x, i) => line(x.path, { n: x.lanes * (x.twoWay ? 2 : 1), c: cls(x.cls) }, i))); },
    lines(ls) {
      set('transit', ls.map((l) => line(l.path, { color: l.color, mode: l.mode })));
      set('stops', ls.flatMap((l) => l.stations.map((s) => point([s.lon, s.lat], { name: s.name, color: l.color }))));
    },
    select(links) { set('selected', links.map((l) => line(shapes[l]))); },
    draft(path, stops, color) { set('draft', path.length > 1 ? [line(path, { color })] : []); set('draftStops', stops.map((p) => point(p, { color }))); },
  };
}
