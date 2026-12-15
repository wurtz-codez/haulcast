# Spotter · Weather-aware truck routing

A driver planning a trip needs to know what conditions to expect **when the truck reaches each stretch of road**. This React and Django project will compare three routes using forecast weather, departure time, load weight and travel duration.

**Status — frontend demo.** You can search for cities and plan a trip using mock routes and forecasts. The workflow below describes the intended full app. See [FRONTEND.md](./FRONTEND.md) for the frontend API contract.

## Driver workflow

1. Choose an origin and destination, confirm the departure date, time and time zone, enter cargo weight in pounds and select 10, 25 or 50 miles between weather samples.
2. Select **Find safest route**. Compare the three routes on one map. Each summary shows distance, duration, arrival time and miles by risk level.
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

The diagram shows processing dependencies. Django returns ranked routes and heatmap frames to React through the corresponding endpoints.

| Layer             | Proposed tools and responsibilities                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------- |
| Browser           | React, TypeScript, Vite and MapLibre GL JS for the form, route layers, checkpoints and forecast controls |
| Application       | Django, Django REST Framework and HTTPX for validation, provider calls and response assembly             |
| Spatial analysis  | PyProj and Shapely for distances, interpolation and corridor geometry                                    |
| Temporary state   | Redis for expiring trip snapshots and shared forecast data                                               |
| External services | Geocoding, alternative routing, weather forecasts and map tiles. Provider selection is pending           |

## How recommendations work

Each checkpoint receives the highest applicable wind, rain, snow or load risk. Each road segment inherits the higher of its endpoint risks. The planned policy excludes routes with No Travel exposure or incomplete weather coverage from recommendations and keeps them visible with a reason.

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

Install dependencies with `npm ci` and start the frontend with `npm run dev`. Mock mode is on by default in development. Select **Chicago, Illinois, US** and **Dallas, Texas, US** in either order to get three routes. Other fixture cities are searchable and return an empty route result. The basemap uses OpenFreeMap tiles over the internet.

The demo centerlines were captured from OSRM using OpenStreetMap road data and simplified for the fixture. Weather is synthetic. To reproduce API failure states, set `VITE_MOCK_SCENARIO` in `.env.local` to `missing-forecasts`, `unavailable-routes` or `server-error` and restart Vite. The mock API also rejects invalid requests with HTTP 400.

Set `VITE_USE_MOCKS=false` and point `VITE_API_BASE_URL` at the Django API root ending in `/api/v1` when that service is available. Run `npm run lint`, `npm run typecheck`, `npm run test:run`, `npm run format:check` and `npm run build` to verify changes.

Keep the two Markdown files together at the repository root. Plan for a `frontend/` Vite app and a `backend/` Django project with provider adapters, calculation services and tests.

- Prepare Node.js and npm for the client, Python and a virtual environment for Django, and Redis for the proposed cache.
- Document selected providers, locked dependency versions and environment variables in the repository. Keep private keys in backend environment variables. Provide a sanitized `.env.example`.
- Before release, verify installation, migrations, startup, tests and production build from a fresh clone. Add the exact commands here with the demo and video links.
- Test risk thresholds, time zones, partial segments, route ranking and missing forecasts with fixed fixtures. Verify map interactions and slider responsiveness in a browser.

## Scope and limitations

Forecasts are estimates. Sample spacing can miss local hazards, and routing providers may return fewer than three distinct alternatives. Show coverage gaps explicitly. Confirm truck restrictions separately before claiming truck-specific routing. The assignment covers weather-based comparison and does not require live navigation, driver accounts or trip history.

Run `npx playwright install chromium` once, then `npm run test:e2e` for desktop and mobile trip journeys. The suite uses a local map style with real MapLibre rendering and mock trip data. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to use an existing compatible Chromium binary.
