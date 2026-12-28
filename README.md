# Streets simulator

See Medellín's traffic from above, change the city, and watch what happens. Widen a street, draw a new one, add trains to a metro line or build a new cable, change how many vehicles are out, and suspend *pico y placa*. A traffic model runs in the browser and compares your city with today's.

Covers the ten municipalities of the Valle de Aburrá. Spanish at `/`, English at `/en/`.

## Run it

Needs Node 22.23.4 or newer.

```sh
npm install
npm run dev        # http://localhost:4330
```

| Command | What it does |
|---|---|
| `npm run build` | Builds the static site into `dist/`. |
| `npm run og` | Redraws the pictures shown when a link is shared (needs Chrome installed) |
| `npm run check` | Type checks |
| `npm test` | Runs the traffic model against known answers (about 20 seconds) |

## Publish it

Cloudflare Pages builds and publishes every push to `main`. [docs/deploy.md](docs/deploy.md) has the setup steps.

## How it is put together

| Folder | Contents |
|---|---|
| `src/sim/` | The traffic model. No DOM and no network access, so the browser, the tests and the data scripts share it. |
| `src/simulator/` | The map, drawing tools, moving vehicles, undo and share links |
| `src/site.ts` | Addresses, and the donate, contact, LinkedIn, project and email links |
| `src/cities/` | The list of cities. Medellín is the only one so far. |
| `src/components/`, `src/pages/`, `src/i18n/` | Pages and their text in both languages |
| `scripts/` | Downloads the raw data, builds the city files and calibrates the model |
| `data/reference/` | Survey tables, traffic counts and city settings used as inputs |
| `public/cities/` | The finished city files the browser loads (1.8 MB for Medellín) |

The site works as cloned. The scripts are only needed to refresh the data or [add a city](docs/adding-a-city.md).

## How far to trust it

Use it to compare scenarios, not to predict a junction. Speeds match published figures, and total traffic at 92 counted junctions matches the city's counts at 7:00. Individual junctions do not: the typical one is off by about half. [docs/research.md](docs/research.md) has the figures, sources, method and assumptions.

## Data and credits

- Streets and transit: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). The files in `public/cities/` derive from it and stay under that license.
- Trips: Encuesta Origen Destino 2025, Área Metropolitana del Valle de Aburrá. The tables come from the [MobiPredict](https://github.com/josezz199/mobipredict) repository, which declares no license. Check the reuse terms with the Área Metropolitana before relying on them commercially.
- Traffic counts: Secretaría de Movilidad de Medellín, [open data](https://www.datos.gov.co/d/b9s9-jw7c)
- Population: [WorldPop](https://www.worldpop.org/) 2020, CC BY 4.0
- Photos on the landing page (`public/img/`): from Wikimedia Commons, cropped and resized, CC BY 2.0 and CC BY-SA 4.0. Authors and links are in the page footer and in `src/i18n/landing.ts`
- Relief: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), Mapzen and AWS

Independent project, not affiliated with the city, the Área Metropolitana or Metro de Medellín.
