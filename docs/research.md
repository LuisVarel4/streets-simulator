# Research notes: Medellín and the Valle de Aburrá

Collected in December 2026. The area is the ten municipalities of the valley: Barbosa, Girardota, Copacabana, Bello, Medellín, Envigado, Itagüí, Sabaneta, La Estrella and Caldas.

## Streets

From OpenStreetMap, after splitting streets at every junction:

| Class | Km | In the traffic model |
|---|---:|---|
| Expressway (motorway, trunk) | 258 | yes |
| Main avenue (primary) | 239 | yes |
| Avenue (secondary) | 388 | yes |
| Collector (tertiary) | 566 | yes |
| Minor road (unclassified) | 920 | yes |
| Ramps | 75 | yes |
| Neighbourhood streets | 2,536 | drawn only |
| **Total** | **4,981** | 2,445 km modelled |

That is 29,919 stretches of street. The modelled part has 9,357 links and 6,812 junctions. Divided roads count once per carriageway.

## Vehicles

**Registered.** Sources disagree, mostly because they count different things.

| Figure | Date | Source |
|---|---|---|
| 2,537,515 vehicles (1.30 million in 2020) | end of 2025 | national registry RUNT, quoted by [IFM Noticias](https://ifmnoticias.com/movilidad/especial-la-crisis-de-movilidad-en-el-valle-de-aburra-el-desafio-de-una-metropoli-al-borde-del-colapso-vehicular/) |
| 2,289,895 vehicles | 2024 | Área Metropolitana, quoted in the press |
| 1,089,413 motorcycles, 870,496 cars, about 31,000 taxis, at least 60,000 cars working for apps | April 2025 | [El Colombiano](https://www.elcolombiano.com/antioquia/carros-motos-aplicaciones-transporte-y-taxis-medellin-valle-de-aburra-HH27022063) |
| 120 motorcycles and 67 cars per 1,000 residents; motorcycles up 48% since 2017 | 2025 | travel survey, vehicles in households |

**On the street.** The city's [counts](https://www.datos.gov.co/d/b9s9-jw7c) cover 136 junctions between 2017 and 2019, in 74,900 records of 15 minutes. By vehicle: 53% cars, 41% motorcycles, 4% buses, 2% trucks. Volumes stay almost flat from 7:00 to 19:00; the city has no quiet midday.

The simulator uses trips made, not vehicles registered.

## Trips

[Encuesta Origen Destino 2025](https://www.metropol.gov.co/Paginas/Noticias/Encuesta%20origen%20destino%202025.aspx): 6,490,299 trips on a weekday, 5.9% more than in 2017.

| Walk | Metro system | Bus | Motorcycle | Car | Other | Taxi | Bicycle |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 32.7% | 16.4% | 14.9% | 14.6% | 11.7% | 6.3% | 2.5% | 0.9% |

The average trip takes 39 minutes; by public transport, 57.

The survey's own portal was unreachable. The origin–destination matrix (67 zones) and the hourly tables come from the [MobiPredict](https://github.com/josezz199/mobipredict) repository, which says it extracted them from the official service on 23 October 2026.

## Speed

[TomTom Traffic Index 2025](https://www.tomtom.com/traffic-index/city/medellin/): 20.7 km/h on average, 15.9 km/h at rush hour, 28 min 59 s to drive 10 km, 66.9% congestion. That congestion level implies about 34.5 km/h on empty streets.

## Pico y placa

[In force since 3 August 2026](https://www.medellin.gov.co/es/sala-de-prensa/noticias/la-nueva-rotacion-del-pico-y-placa-en-medellin-comenzara-a-regir-a-partir-del-lunes-3-de-agosto/), Monday to Friday, 5:00 to 20:00. Cars go by the last digit of the plate, motorcycles by the first.

| Monday | Tuesday | Wednesday | Thursday | Friday |
|---|---|---|---|---|
| 5, 8 | 1, 4 | 0, 2 | 3, 6 | 7, 9 |

- Taxis have a separate calendar.
- [Exempt roads in Medellín](https://www.elcolombiano.com/medellin/rotacion-pico-y-placa-medellin-segundo-semestre-2026-vias-sin-restriccion-ED39187571): Avenida Regional and Autopista Sur, Vía Las Palmas, the road to Occidente, Calle 33 between the Autopista Sur and Las Palmas, Calle 10 between the river and Terminal del Sur, and the rural districts. Sources contradict each other about the Itagüí stretch of the Autopista Sur.
- Electric, hybrid and gas vehicles are exempt.
- The rotation changes every half year. Update `plates` in `src/cities/index.ts` when it does.

## Metro system

310.2 million trips in 2025, [according to the company](https://www.metrodemedellin.gov.co/al-dia/noticias/asi-movio-el-metro-el-desarrollo-de-la-ciudad-region-en-2025).

| Line | Type | Stations | Passengers per hour, each way |
|---|---|---:|---:|
| A | Metro | 21 | 35,555 |
| B | Metro | 7 | 13,100 |
| T-A | Tram | 9 | 3,807 |
| K | Cable | 4 | 3,000 |
| J | Cable | 4 | 3,000 (assumed) |
| L | Cable | 2 | 1,200 |
| H | Cable | 3 | 1,800 |
| M | Cable | 3 | 2,500 |
| P | Cable | 4 | 4,000 |
| 1 | Bus lane | 20 | 3,270 |
| 2 | Bus lane | 20 | 1,417 |
| O | Bus lane | 14 | 800 |
| E, Metro de la 80 | Tram, planned for 2028 | 17 | 14,000 |

Capacities come mostly from [Wikipedia](https://es.wikipedia.org/wiki/Metro_de_Medell%C3%ADn). Other sources give line A 41,480 or 48,653, and line B 16,231. OpenStreetMap has no geometry for lines O and E, so their routes here follow Avenida 80 approximately; line E comes out at 14.7 km against an [official 13.25](https://es.wikipedia.org/wiki/Metro_de_la_80).

Line L shows no riders because it serves the Arví park, and the model has no leisure trips.

## How the model works

It solves one hour of a weekday at a time.

1. **Trips.** The survey matrix is split from 67 zones into 207 using population (WorldPop) and places that attract trips (OpenStreetMap).
2. **Mode.** Each trip is shared among car, motorcycle, taxi, bus and rail with a logit model driven by travel time. Constants are set so that today's shares match the survey.
3. **Route.** Drivers take the quickest path. Streets slow as they fill (BPR curve), and the solver repeats until nobody gains by switching (user equilibrium, conjugate Frank–Wolfe).
4. **Freight, delivery and service.** The survey only covers people's trips. This layer fills the gap and is sized hour by hour to match the city's counts.

Changing a street, a line or the number of vehicles re-solves all of it in the browser, starting from today's solution.

## Check against measurements

| Measure | Model | Measured |
|---|---:|---:|
| Rush-hour speed | 16.1 km/h | 15.9 km/h |
| Empty-street speed | 34.6 km/h | 34.5 km/h |
| 24-hour speed, weighted by traffic | 18.5 km/h | 20.7 km/h (a different kind of average) |
| Total volume at 92 junctions, 7:00 | 104% | 100% |

The first two and the total volume were used to tune the model, so they show it fits, not that it predicts. Nothing here has been checked against a real before-and-after case.

Junction by junction at 7:00 the match is weak: correlation 0.40, median error 51%, and 64% of junctions within a factor of two. Totals at other hours fall between 82% and 121% of the counts.

## Assumptions

These are judgement calls. They live in `src/sim/engine.ts` and `data/reference/medellin/city.json`.

- People per vehicle: car 1.5, motorcycle 1.2, taxi 1.4, bus 28
- Taxis drive 35% extra without passengers
- Plates restrict 20% of cars and motorcycles, and 70% of those trips really disappear
- A third of the trips that start in one hour are still on the road in the next
- How strongly travel time sways the choice of mode (0.045 per minute)
- Vehicles per lane and hour by class, from 1,750 on expressways to 300 on minor roads
- Lane counts and speeds, wherever OpenStreetMap has none
- Speed and capacity of the lines you draw

## Not modelled

Individual traffic lights, crashes, rain, parking, weekends, building costs, or people moving house because a road opened. Traffic from Rionegro and other places outside the valley is only part of the general estimate. The counts predate the pandemic, while the survey is from 2025.
