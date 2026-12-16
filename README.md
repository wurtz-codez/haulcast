# Haulcast · Weather-aware truck routing

A driver planning a trip needs to know what conditions to expect **when the truck reaches each stretch of road**. This React and Django project compares three routes using forecast weather, departure time, load weight and travel duration.

[Phase 14 verification](backend/docs/FINAL_AUDIT.md) covers how the application connects the React app to Django for live TomTom alternatives, ETA-specific Open-Meteo weather, cargo risk and route recommendations. The fixture demo includes the interactive 49-hour overlay. Live grid delivery is disabled pending TomTom permissions. See the [risk engine](backend/docs/RISK_ENGINE.md) and [API contract](FRONTEND.md).

## Driver workflow

1. Choose an origin and destination, confirm the departure date, time and time zone, enter cargo weight in pounds and select 10, 25 or 50 miles between weather samples.
2. Select **Plan route**. Compare available routes on one map. Each summary shows distance, duration, arrival time and miles by risk level.
3. Select a route to highlight it. Open a checkpoint to inspect the arrival forecast, the risk level and the rule that triggered it.
4. Scrub the corridor heatmap from departure to 48 hours later. The route colors stay tied to the truck’s arrival times.
5. Change the load or departure and recalculate to compare scenarios.

## System architecture

A React client calls one Django application. Django owns the calculations and external provider credentials. Separate requests let the map show route results while the corridor forecast loads.

```mermaid
flowchart TD
    UI[React trip form and map] --> API[Django REST Framework]
    API --> Search[Location search]
    Search --> Geo[Geocoding provider]
    API --> Plan[Trip planner]
    Plan --> Router[Routing provider]
    Plan --> Sample[Road sampling and ETAs]
    Sample --> Forecast[Forecast service]
    API --> Grid[Corridor grid]
    Grid --> Forecast
    Forecast <--> Cache[(Redis)]
    Forecast --> Weather[Weather provider]
    Forecast --> Risk[Weather and load rules]
    Risk --> Rank[Segment totals and ranking]
    Risk --> Frames[Hourly heatmap frames]
```

The diagram shows processing dependencies. Django returns routes in provider order with a recommendation and heatmap frames to React through the corresponding endpoints.

| Layer             | Proposed tools and responsibilities                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------- |
| Browser           | React, TypeScript, Vite and MapLibre GL JS for the form, route layers, checkpoints and forecast controls |
| Application       | Django, Django REST Framework and HTTPX for validation, provider calls and response assembly             |
| Spatial analysis  | PyProj and Shapely for distances, interpolation and corridor geometry                                    |
| Temporary state   | Redis for expiring trip snapshots and shared forecast data                                               |
| External services | Geoapify, TomTom, Open-Meteo and OpenFreeMap                                                             |

## How recommendations work

Each checkpoint receives the highest applicable wind, rain, snow or load risk. Each road segment inherits the higher of its endpoint risks. The server excludes routes with No Travel exposure or incomplete weather coverage from recommendations and keeps them visible with a reason.

Compare eligible routes in this order, using each next field only to break a tie.

1. Fewest Severe miles
2. Fewest High miles
3. Lowest distance-weighted average risk
4. Shortest travel time

For example, a route with zero Severe miles and 20 High miles ranks ahead of one with five Severe miles and zero High miles, even if the second route is faster. If none qualify, show why and offer to change the departure time.

## Proposed API

| Method and path                                      | Purpose                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| `GET /api/v1/locations/search/?q=...`                | Resolve place names to coordinates and time zones                               |
| `POST /api/v1/trips/plan/`                           | Return route geometry, checkpoints, segment risks, summaries and recommendation |
| `GET /api/v1/trips/{trip_id}/heatmap/?start=0&end=5` | Return a range of hourly frames for the selected trip                           |

## Development and verification

Run Django using the [backend setup](backend/README.md), then run `npm ci` and `npm run dev` at the repository root. By default the Vite development server forwards `/api/v1/` to Django on 127.0.0.1 port 8000. The backend provider settings select live or recorded data.

For a frontend-only demo, explicitly set `VITE_USE_MOCKS=true` in the active development environment and restart Vite. Select **Chicago, Illinois, US** and **Dallas, Texas, US** in either order to get three routes. Other fixture cities are searchable and return an empty route result. The basemap uses OpenFreeMap tiles over the internet.

The demo centerlines were captured from OSRM using OpenStreetMap road data and simplified for the fixture. Weather is synthetic. To reproduce API failure states, set `VITE_MOCK_SCENARIO` in `.env.local` to `missing-forecasts`, `unavailable-routes` or `server-error` and restart Vite. The mock API also rejects invalid requests with HTTP 400.

Use `VITE_API_BASE_URL` to override the default path for a separate Django host. Production requires an API host or a same-origin reverse proxy. Run `npm run lint`, `npm run typecheck`, `npm run test:run`, `npm run format:check` and `npm run build` to verify changes.

The Vite app lives at the repository root. See the [backend setup](backend/README.md) for Django and fixture API verification.

## Deployment and assessment

Live trips show precipitation and wind speed on the forecast timeline using [WeatherAPI.com map tiles](https://www.weatherapi.com/docs/weather-maps/). Both layers work with the corridor heatmap flag off and require no API key. They show regional weather at the selected hour. Route colors show truck risk at checkpoint arrival. Trips with an available corridor risk grid also offer **Corridor truck risk** in the layer menu.

Use the [deployment runbook](DEPLOYMENT.md) for the static build, Django service and Redis configuration. The [walkthrough outline](WALKTHROUGH.md) covers the trip, checkpoint and 49-hour fixture forecast demo. Hosted release and recording links are pending.

## Scope and limitations

Forecasts are estimates. Sample spacing can miss local hazards, and routing providers may return fewer than three distinct alternatives. Show coverage gaps explicitly. Confirm truck restrictions separately before claiming truck-specific routing. The assignment covers weather-based comparison and does not require live navigation, driver accounts or trip history.

Run `npx playwright install chromium` once, then `npm run test:e2e` for desktop and mobile trip journeys. The standard suite runs against MSW. Run `E2E_DJANGO=true npm run test:e2e` to start a separate local Django fixture server and exercise the same journeys through HTTP. Both use real MapLibre rendering with a local style. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to use an existing compatible Chromium binary.
