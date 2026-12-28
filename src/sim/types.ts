/** Road classes, in the order used by `linkClass`. */
export const ROAD_CLASSES = ['expressway', 'primary', 'secondary', 'tertiary', 'minor', 'ramp'] as const;
export type RoadClass = (typeof ROAD_CLASSES)[number];

export const MODES = ['car', 'moto', 'taxi', 'bus', 'rail'] as const;
export type Mode = (typeof MODES)[number];

export interface NetworkMeta {
  nodes: number;
  links: number;
  names: string[];
}

/**
 * A link is one stretch of road between two junctions. It holds two directed edges:
 * `2*link` runs a→b along the geometry, `2*link+1` runs b→a. An edge with 0 lanes does not exist.
 */
export interface Network {
  meta: NetworkMeta;
  nodeLon: Float32Array;
  nodeLat: Float32Array;
  linkA: Uint32Array;
  linkB: Uint32Array;
  linkLen: Float32Array; // metres
  linkClass: Uint8Array;
  linkSpeed: Uint8Array; // free-flow km/h, signals included
  lanesF: Uint8Array;
  lanesB: Uint8Array;
  linkName: Uint16Array;
  shapeStart: Uint32Array; // index into shape (points), length links+1
  shape: Int32Array; // lon,lat pairs × 1e5, delta-encoded inside each link
}

export interface TransitLine {
  id: string;
  ref: string;
  name: string;
  mode: TransitMode;
  color: string;
  /** passengers per hour per direction with today's fleet */
  capacity: number;
  speed: number; // commercial km/h
  headway: number; // minutes
  stations: { name: string; lon: number; lat: number }[];
  path: [number, number][];
  /** cumulative km of each station along the path */
  km: number[];
  approx?: string[];
}
export type TransitMode = 'metro' | 'tram' | 'cable' | 'brt';

export interface DemandMeta {
  zones: number;
  zoneNames: string[];
  hours: {
    /** person trips starting in each hour, by EOD group */
    private: number[];
    public: number[];
    informal: number[];
  };
  /** share of trips heading out from home (vs. going back) per hour */
  outbound: number[];
  modeShare: { car: number; moto: number; taxi: number; bus: number; rail: number };
  /**
   * Freight, delivery, service and through traffic in car-equivalent trips per hour. The residents' survey misses it, but
   * street counts do not: they stay flat from 7:00 to 19:00 while survey trips halve by mid-morning. Fitted to the counts.
   */
  working: number[];
  /** mode constants that reproduce the survey, [hour][mode] */
  asc: number[][];
}
export interface Demand {
  meta: DemandMeta;
  zoneLon: Float32Array;
  zoneLat: Float32Array;
  zonePop: Float32Array;
  /** jobs, schools, shops and services, scaled to the same total as population */
  zoneAct: Float32Array;
  /** motorised person trips per day, home→activity direction, zones×zones */
  out: Float32Array;
  /** connectors: zone → network nodes */
  conStart: Uint32Array;
  conNode: Uint32Array;
  conMin: Float32Array;
}

/** Today's city, solved for every hour of a weekday (see scripts/calibrate.ts) */
export interface BaselineMeta {
  hours: { stats: import('./engine.ts').Stats; lines: import('./engine.ts').LineLoad[]; asc: number[]; crowd: Record<string, number[]> }[];
  working: number[];
}
export interface BaselinePack { meta: BaselineMeta; /** car-equivalents per hour, 24 × 2·links */ flow: Uint16Array }
