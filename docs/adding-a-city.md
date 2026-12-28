# Adding a city

The model, the map and the tools do not know about Medellín. A city is a settings file, a few data tables and one entry in a list.

## 1. Settings

Create `data/reference/<id>/city.json`, using Medellín's as the template.

| Field | Meaning |
|---|---|
| `municipalities` | Names of the municipalities to include, as OpenStreetMap spells them (`admin_level` 6 in `scripts/build-city.ts`; other countries use other levels) |
| `bbox` | West, south, east, north of the area |
| `center`, `towns`, `urbanRadius` | Where the dense cores are |
| `downloads` | Extra files to fetch: a WorldPop population grid and, if there is one, traffic counts |
| `roadDefaults` | Lanes and speeds to assume when OpenStreetMap has none |
| `activityWeights` | How many trips each kind of place draws |
| `outboundShare` | Share of each hour's trips that leave home rather than return |
| `workingTrips` | Starting guess for freight, delivery and service traffic, per hour. Calibration corrects it. |
| `transit` | Each line: colour, OpenStreetMap relation, stations, capacity per hour and direction, speed, minutes between trains |

## 2. Trips and counts

`scripts/build-city.ts` reads these from the same folder:

- `matriz_od_macrozonas.csv` and `eod2025_macrozonas.csv`: trips between survey zones, and the zones
- `eod2025_indicadores.json`: trips by hour and by mode

Another survey will have another layout, so expect to adapt the part of the script that reads them.

`counts.json` holds car-equivalents entering each counted junction by hour. `scripts/counts.ts` makes it from Medellín's format. Without counts, freight and delivery traffic stays at your starting guess.

## 3. Build

```sh
node scripts/fetch-city.ts <id>      # raw downloads into data/raw, not committed
node scripts/counts.ts <id>          # counts.json
node scripts/build-city.ts <id>      # streets, trips and lines
node scripts/build-relief.ts <id>    # the relief image
node scripts/calibrate.ts <id>       # solves today's 24 hours, about 90 seconds
node scripts/experiments.ts <id> plates   # one per example shown on the landing page
```

`calibrate.ts` prints speeds and count totals per hour. Compare them with a published source before trusting the city. The speeds and lane capacities are in `src/sim/engine.ts`, shared by all cities.

## 4. Register it

Add an entry to `src/cities/index.ts` with the map centre, the box around its streets (`extent`), plate restriction and preset hours. `relief` takes the image corners that `build-relief.ts` prints.

The pages currently show `DEFAULT_CITY`. With a second city, give each its own route and add a picker. The landing page text in `src/i18n/landing.ts` is written for Medellín.
