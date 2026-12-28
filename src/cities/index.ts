/**
 * Every city the simulator knows. To add one: put its settings in data/reference/<id>/city.json, run the
 * data scripts (see docs/adding-a-city.md) and register it here.
 */
export interface City {
  id: string;
  name: string;
  region: string;
  /** centre of the dense core; also where calibration speeds are measured */
  center: [number, number];
  zoom: number;
  bounds: [[number, number], [number, number]];
  /** the box around the streets themselves, for "see the whole valley" */
  extent: [[number, number], [number, number]];
  /** image corners: west, north, east, south */
  relief: [number, number, number, number];
  /** plate restriction */
  plates: { from: number; to: number; days: [number, number][]; carDigit: 'first' | 'last'; motoDigit: 'first' | 'last' };
  /** hours worth jumping to */
  presets: { id: 'morning' | 'midday' | 'evening' | 'night'; hour: number }[];
  plannedLine?: { id: string; opens: number };
}

export const cities: Record<string, City> = {
  medellin: {
    id: 'medellin',
    name: 'Medellín',
    region: 'Valle de Aburrá',
    center: [-75.5736, 6.2476],
    zoom: 12.1,
    bounds: [[-75.76, 5.97], [-75.15, 6.57]],
    extent: [[-75.707, 6.04], [-75.265, 6.485]],
    relief: [-75.761719, 6.577303, -75.146484, 5.965754],
    plates: { from: 5, to: 20, days: [[5, 8], [1, 4], [0, 2], [3, 6], [7, 9]], carDigit: 'last', motoDigit: 'first' },
    presets: [{ id: 'morning', hour: 7 }, { id: 'midday', hour: 12 }, { id: 'evening', hour: 17 }, { id: 'night', hour: 22 }],
    plannedLine: { id: 'E', opens: 2028 },
  },
};
export const DEFAULT_CITY = 'medellin';
