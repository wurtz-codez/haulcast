# Haulcast · Weather-aware truck routing

Haulcast compares truck routes using forecast weather at each checkpoint's estimated arrival time. Plan a trip, compare up to three routes by risk and travel time, and explore the corridor forecast from departure through hour 48.

## Run locally

Use Node.js 26 and npm. From the repository root:

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite, normally `http://localhost:5173`. The default development mode uses the browser fixture API and includes the full **Corridor truck risk** heatmap. Django, Redis, and provider keys are optional for this mode. OpenFreeMap supplies the basemap over the internet.

1. Select **Chicago, Illinois, US** as the origin and **Dallas, Texas, US** as the destination.
2. Choose an upcoming departure, enter **35,000 lb**, and select **25 mi** for checkpoint spacing. The demo also supports 10 and 50 miles.
3. Click **Plan route**. Select an alternative on the map or in the sidebar. Select a checkpoint to see its ETA, weather, and risk explanation.
4. Use the **Weather** control at the bottom of the map. Drag **Forecast hour** from **0 to 48**, try playback, or adjust **Opacity**. Hour 0 is departure. The route colors and recommendation stay tied to the truck's checkpoint arrival times.

The demo also supports Dallas → Chicago. Other fixture cities appear in autocomplete, but only this corridor has route results. The demo uses recorded road geometry from OpenStreetMap via OSRM and synthetic weather. The fixture risk scenario uses a fixed 35,000 lb load.

The preset is in `.env.demo`. If your shell exports `VITE_USE_MOCKS=false` or a remote `VITE_API_BASE_URL`, start with:

```sh
VITE_USE_MOCKS=true VITE_API_BASE_URL=/api/v1 npm run dev
```

### Run the same demo through Django

Use Python 3.12 and uv. To force fixtures even when you already have live provider settings in `backend/.env`, open a terminal at the repository root and run:

```sh
cd backend
uv sync --locked
DJANGO_SETTINGS_MODULE=config.settings.development uv run python manage.py migrate
DJANGO_SETTINGS_MODULE=config.settings.development \
  HAULCAST_USE_FIXTURES=true \
  HAULCAST_GEOCODING_PROVIDER=fixture \
  HAULCAST_ROUTING_PROVIDER=fixture \
  HAULCAST_WEATHER_PROVIDER=fixture \
  REDIS_URL='' uv run python manage.py runserver 127.0.0.1:8000
```

In a second terminal, from the repository root:

```sh
VITE_USE_MOCKS=false VITE_API_BASE_URL=/api/v1 npm run dev:api
```

Vite proxies `/api/v1/` to Django on port 8000. Use the same Chicago–Dallas workflow. Django serves fixture trips and the 49 heatmap frames with an in-memory cache in this mode. The fixture heatmap needs no live corridor flag. [Backend configuration](backend/README.md)

## Architecture

```mermaid
flowchart LR
    UI[React and MapLibre] --> Client[Axios and TanStack Query]
    Client -->|Default local demo| Mock[MSW fixture API]
    Client -->|Full stack| API[Django REST Framework]
    API --> Fixtures[Django fixture provider]
    API --> Providers[Geoapify, TomTom and Open-Meteo]
    API --> Planner[Checkpoints, ETA, risk and ranking]
    API --> Corridor[Corridor grid and hourly frames]
    API --> Cache[(Django cache / Redis)]
```

| Area                    | Responsibility                                                                                                  |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| `src/features/trips`    | Autocomplete, timezone-aware departure, cargo weight, and checkpoint spacing                                    |
| `src/features/routes`   | Route comparison, recommendation, risk-colored road segments, and checkpoint details                            |
| `src/features/forecast` | Heatmap rendering, forecast timeline, playback, and opacity                                                     |
| `src/services/api`      | Axios client, TanStack Query caching, TypeScript contracts, and Zod response validation                         |
| `src/mocks`             | Local fixture data and MSW handlers for the same API used by the frontend                                       |
| `backend/apps`          | Django REST Framework endpoints and request/response serializers                                                |
| `backend/services`      | Provider adapters, road sampling, ETA interpolation, weather normalization, corridor generation, and risk logic |
| `backend/config`        | Environment settings, logging, and Django/Redis cache configuration                                             |

MapLibre renders the selected route's risk-colored segments and checkpoints. Zustand keeps route selection separate from the forecast controls. The heatmap requests hourly frames in batches, reuses the same grid across the slider, and loads independently of trip planning. Redis supports shared forecast data, provider quotas, and expiring trip snapshots when configured.

### Risk and recommendations

In the live calculation, Django samples actual road geometry at the requested interval and estimates the arrival time at each checkpoint. It classifies wind, rain, and snow using the cargo rules and uses the higher endpoint risk for each road segment. Missing observations remain Unknown. Routes with No Travel exposure or incomplete coverage are excluded from recommendations.

Eligible routes rank by fewest Severe miles, then fewest High miles, then lowest distance-weighted average risk, then shortest travel time. [Risk rules and thresholds](backend/docs/RISK_ENGINE.md)

### API

| Request                                              | Response                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------ |
| `GET /api/v1/locations/search/?q=Chicago`            | Locations with coordinates and IANA timezones                            |
| `POST /api/v1/trips/plan/`                           | Trip ID, route geometry, checkpoints, risk summaries, and recommendation |
| `GET /api/v1/trips/{trip_id}/heatmap/?start=0&end=6` | A stable grid and the requested inclusive forecast hours                 |
| `GET /api/docs/`                                     | Swagger UI when Django is running                                        |

See [FRONTEND.md](FRONTEND.md) for field names, units, schemas, and errors.

## Live providers

Use `npm run dev:api` with Django for Geoapify location search, TomTom truck routing, and Open-Meteo checkpoint weather. Keep credentials in `backend/.env`. Trips with a corridor grid open the risk heatmap by default. Trips without one can show WeatherAPI.com precipitation and wind tiles as regional forecasts. Live delivery of the TomTom-derived corridor grid remains gated pending provider permissions. [Backend provider setup](backend/README.md) · [Licensing audit](backend/docs/LICENSING_AUDIT.md)

## Verification

```sh
npm run lint
npm run typecheck
npm run format:check
npm run test:run
npm run build
npx playwright install chromium
npm run test:e2e
E2E_DJANGO=true npm run test:e2e
```

The default Playwright suite uses the same browser fixture mode as `npm run dev`. The Django run also exercises the application through the fixture API. Both render MapLibre with a controlled local style. Backend tests run with `uv run pytest` from `backend/`. [Engineering verification](backend/docs/FINAL_AUDIT.md)
