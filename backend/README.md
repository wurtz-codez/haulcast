# Haulcast backend

Django REST Framework serves the versioned API defined by [FRONTEND.md](../FRONTEND.md). The location, trip and weather apps provide request validation and OpenAPI response serializers. Services supply fixture data and create immutable trip snapshots. The common package handles cache access, validation, JSON errors and structured logging. SQLite supports Django's built-in migrations. Trip snapshots expire from the cache and have no database models.

## Local setup

Install uv and use Python 3.12. The repository pins the Python minor version and locks Python packages with uv.

```sh
cd backend
uv sync --locked
cp .env.example .env
uv run python manage.py migrate
uv run python manage.py runserver 127.0.0.1:8000
```

Development can start without copying the example. Run `VITE_USE_MOCKS=false VITE_API_BASE_URL=/api/v1 npm run dev:api` from the repository root to use the Vite proxy. The default `npm run dev` starts the frontend demo with browser fixtures.

For ASGI locally, use `DJANGO_SETTINGS_MODULE=config.settings.development uv run uvicorn config.asgi:application --host 127.0.0.1 --port 8000` from `backend/`. Both ASGI and WSGI default to production settings without an explicit settings module.

## Environment

Django reads `backend/.env` when present. Process variables take precedence.

| Variable                      | Behavior                                                                                                                                                    |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DJANGO_SETTINGS_MODULE`      | `config.settings.development` is the management command default. Use `config.settings.production` for production.                                           |
| `DJANGO_SECRET_KEY`           | Development fallback is local-only. Production requires a nonempty secret supplied by the environment.                                                      |
| `DJANGO_ALLOWED_HOSTS`        | Comma-separated hostnames. Production requires explicit entries.                                                                                            |
| `DJANGO_CORS_ALLOWED_ORIGINS` | Comma-separated origins including scheme and port. Development defaults to port 5173 on localhost and 127.0.0.1. Production defaults to an empty allowlist. |
| `REDIS_URL`                   | Redis URL for snapshots and required shared live weather limits. Leave empty for process-local memory. Tests always use isolated local memory.              |
| `TRIP_SNAPSHOT_TTL_SECONDS`   | Positive snapshot lifetime in seconds. Defaults to 1800.                                                                                                    |
| `HAULCAST_USE_FIXTURES`       | Defaults to true in development. Production rejects true. Unset providers inherit fixture mode or return 503 when disabled.                                 |

For multiple backend processes, configure Redis so all workers see the same trip IDs. Without Redis, snapshots are process-local and disappear on restart. A configured Redis connection error returns 503 so a failed write cannot produce a misleading trip ID.

## Live location search

From backend, run `uv sync --locked`. Set the following in the ignored backend/.env, filling in your own key from the Geoapify project dashboard. Keep provider secrets out of Vite.

```dotenv
HAULCAST_GEOCODING_PROVIDER=geoapify
HAULCAST_ROUTING_PROVIDER=fixture
HAULCAST_WEATHER_PROVIDER=fixture
GEOAPIFY_API_KEY=
GEOCODING_CACHE_TTL_SECONDS=3600
GEOCODING_LIMIT=8
GEOCODING_REQUESTS_PER_SECOND=4
GEOCODING_DAILY_LIMIT=2900
REDIS_URL=redis://127.0.0.1:6379/0
```

Process variables override .env. Each explicit provider overrides HAULCAST_USE_FIXTURES. Blank selections inherit fixture when that flag is true and disabled otherwise. All three support fixture and disabled. Geocoding supports geoapify and routing supports tomtom. Production rejects the fixture flag and every explicit fixture selection. The recorded trip includes weather, so both routing and weather must select fixture to plan it. The demo accepts the exact recorded and Phase 11A Geoapify Chicago and Dallas city centers in either direction. Other coordinates return no routes. Geometry remains the recorded demo road.

Start Redis and the development server as above. For single-process local use leave REDIS_URL empty for in-memory limits. Configure shared Redis for multiple workers. Restart Vite with `VITE_USE_MOCKS=false` and `VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1`. From the repository root run the following opt-in checks with the frontend and backend running.

```sh
node backend/tests/live_locations.mjs
node backend/tests/live_browser.mjs
```

Override HAULCAST_SMOKE_URL and HAULCAST_WEB_URL for alternative server origins. The browser needs Playwright Chromium or PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH. It blocks service workers, simulates one failed lookup and uses a local map style. The older smoke.mjs expects fully fixture-backed settings.

Worldwide autocomplete uses English results, 1–8 suggestions and encoded text. Use the provider zone after ZoneInfo validation, then a lazily reused offline timezonefinder. Drop unusable rows and return 503 if none of a nonempty response can be mapped. No fixture fallback on failure. Keep linked [Geoapify](https://www.geoapify.com/) and [OpenStreetMap](https://www.openstreetmap.org/copyright) attribution near live search.

Cache keys separate provider, language, global scope, limit and hashed normalized query. Cache successes for one hour by default, empty results up to 60 seconds and failures never. A shared ten-second lock coalesces misses. Budget each attempt including one possible transient retry against four starts per second, four concurrent calls and 2,900 requests per 24-hour counter by default. The free plan allows five per second and 3,000 credits/day. Account for separate benchmarks and other clients using the key. Connect/read limits are two/five seconds inside an eight-second provider deadline. Respect Retry-After and report 429 for throttling or 503 for unavailability.

## Live truck routing

Use the preceding setup with `HAULCAST_GEOCODING_PROVIDER=geoapify`, `HAULCAST_ROUTING_PROVIDER=tomtom` and `HAULCAST_WEATHER_PROVIDER=fixture` in development. Supply TOMTOM_API_KEY in backend/.env and restart Django. Missing keys produce sanitized 503 responses. Set routing back to fixture to use the recorded corridor. Production must disable fixtures including the weather setting.

One [Calculate Route v1](https://docs.tomtom.com/routing-api/documentation/tomtom-maps/v1/calculate-route) GET uses latitude,longitude pairs, truck mode, fastest routing, traffic, UTC departAt, maxAlternatives=2, encodedPolyline and repeated extendedRouteRepresentation for distance and travelTime. No cargo weight, dimensions, axle limits or gross weight are sent. These are generic truck routes. They cannot establish clearance or suitability for a particular vehicle. No turn instructions requested. Names default to Route A–C when road numbers are absent.

The adapter decodes signed latitude and longitude deltas at the declared precision (5 or 7), retains all road vertices and accepts original point arrays. It validates coordinates, contiguous legs, totals and sparse cumulative anchors. It removes consecutive duplicates, remaps progress indices, preserves provider order and drops identical paths. Convert meters using 1609.344 m/mi and add travel seconds in UTC. The sampler interpolates between sparse anchors. Provider no-route or map-matching responses give an empty result. Other provider failures return 503 or 429 without fixture substitution.

Without Open-Meteo, all sampled checkpoints remain Unknown. Live plans store only an empty forecast marker by default. Keep LIVE_HEATMAP_ENABLED=false until route display, attribution and temporary derived storage are authorized. Shared Redis is required for live weather. See the [risk engine](docs/RISK_ENGINE.md) and [verification](docs/INTEGRATION_REPORT.md).

Shared Django cache limits start rates to four per second, three concurrent operations and 19,500 attempts per UTC calendar month. Configure Redis across workers. Concurrent identical endpoint and departure requests receive 429. Each later submission receives a fresh route calculation. HTTPX pools connections with two-second connect, six-second read and eight-second caller deadline. A single transient retry may run within the budget. Retry-After pauses other requests. Logs contain timings, counts and sizes only.

With both development servers running and MSW disabled, run from the repository root:

```sh
node backend/tests/live_routes.mjs
HAULCAST_ROUTING_PROVIDER=tomtom node backend/tests/live_browser.mjs
```

These opt-in scripts use real quota. Prefix both commands with `HAULCAST_WEATHER_PROVIDER=openmeteo` when testing with live weather. The browser uses a controlled local MapLibre style and repeats a trip after editing. Use the browser command without the provider variable for fixture routing.

## Live checkpoint weather

For the non-commercial demonstration, start Redis on localhost and configure backend/.env alongside the existing Geoapify and TomTom keys. Restart Django. Keep MSW off.

```dotenv
HAULCAST_GEOCODING_PROVIDER=geoapify
HAULCAST_ROUTING_PROVIDER=tomtom
HAULCAST_WEATHER_PROVIDER=openmeteo
REDIS_URL=redis://127.0.0.1:6379/0
OPENMETEO_BASE_URL=https://api.open-meteo.com/v1
WEATHER_BATCH_SIZE=50
WEATHER_MAX_CONCURRENCY=3
WEATHER_CACHE_TTL_SECONDS=900
WEATHER_TIMEOUT_SECONDS=3
WEATHER_QUOTA_PER_MINUTE=540
WEATHER_QUOTA_PER_HOUR=4500
WEATHER_QUOTA_PER_DAY=9000
```

The free HTTPS endpoint is allowlisted. Positive integer maxima are 50 coordinates, 3 workers, 3600 seconds of caching, 8 seconds of weather time and 599/4999/9600 quota units. Use the same Redis database across workers. Local memory cannot enforce a shared limit, so live misses require Redis. Missing admission storage yields unavailable weather. If Redis itself is unavailable for mandatory routing admission or trip storage, those operations can still return 503.

From backend, run these opt-in probes. The first uses only temporary Redis keys, the second makes up to five successful cold batches (91 coordinates before retries). Use the shared quota database. The step timings are in [the provider report](docs/PROVIDER_FEASIBILITY.md).

```sh
uv run python manage.py shell -c 'from tests.redis_weather_check import check; check()'
uv run python weather_probe.py --live
```

For the browser check, run from the repository root with Django and Vite running:

```sh
HAULCAST_ROUTING_PROVIDER=tomtom HAULCAST_WEATHER_PROVIDER=openmeteo node backend/tests/live_browser.mjs
```

Choose a near-future departure. Inspect intermediate Weather checkpoints and compare routes. The live browser check uses Chicago–Milwaukee at all three intervals. Set all selectors to fixture for the recorded heatmap.

### Internal service

Call `services.weather.forecasts([(Coordinate(lat, lng), aware_eta), ...], aware_departure, deadline=absolute_monotonic_time, heatmap=False)`. Coordinate lives in services.forecast. Results include observations in request order (None for missing), series keyed by exact requested coordinate, and stats with misses, hits, request counts, quota, errors and timings. Each series retains returned grid coordinates, retrieval UTC and hourly samples. Use series.lookup for additional timestamps. Retain source and target times separately. Do not round or impute values before scoring.

Requests use UTC Unix time, wind_speed_10m in mph and rain, showers and snowfall in inches. Request explicit start_hour and end_hour spanning the departure, 48 hours and later arrivals, with 52 samples when possible. Check the actual returned hours within the 16-day horizon. Wind interpolates only between valid adjacent readings. Liquid rain adds rain and showers. Snowfall is new snow depth. Both precipitation values use the preceding hour ending at or immediately after arrival. See the provider report for units and attribution.

Deduplicate before batching. A versioned Redis key identifies the provider, best-match model, units, UTC retrieval day and full coordinate precision. Check actual coverage before reuse. Load, trip and route are excluded. Cache complete or partially usable series for 15 minutes, never provider failures. Per-coordinate locks expire in 12 seconds. HTTPX reuses connections across batches within a call. The weather deadline is capped by the remaining nine-second planning budget. Async cancellation stops outstanding transfers. Redis and serialization overhead can add time. Every attempt reserves quota, including a possible transient retry. Heatmaps set heatmap=True for the lower shared ceiling. Keep [Open-Meteo](https://open-meteo.com/) and [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) credit visible and describe modifications.

## Endpoints

| Method and path                                      | Response                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------ |
| `GET /api/v1/health/`                                | Process liveness as `{"status":"ok"}`                                    |
| `GET /api/v1/locations/search/?q=Chicago`            | Normalized Geoapify or fixture locations                                 |
| `POST /api/v1/trips/plan/`                           | Trip ID and available routes or an empty array for unreachable endpoints |
| `GET /api/v1/trips/{trip_id}/heatmap/?start=0&end=6` | Inclusive frame range and stable cell ordering                           |
| `GET /api/schema/`                                   | OpenAPI schema                                                           |
| `GET /api/docs/`                                     | Swagger UI, whose assets load from a CDN                                 |

The fixtures support Chicago–Dallas in either direction and each supported interval. Weather and risk represent a recorded 35,000 lb scenario. Dates shift to the requested departure and every request receives a unique trip ID. Load validates according to the contract, including zero, but it does not change the recorded scenario. Generate the compressed fixture from the existing MSW implementation with `node backend/services/fixtures/generate.mjs` from the repository root after `npm ci`.

## Verification

From `backend/`:

```sh
uv run python manage.py check
uv run python manage.py migrate
uv run ruff check .
uv run ruff format --check .
uv run pytest --cov=apps --cov=common --cov=config --cov=services --cov-report=term-missing
uv run python manage.py spectacular --validate --fail-on-warn --file /tmp/haulcast-openapi.yml
```

From the repository root, with the local development server running and npm dependencies installed:

```sh
node backend/tests/smoke.mjs
```

The HTTP smoke test validates real Django responses with the existing frontend Zod schemas. Set `HAULCAST_SMOKE_URL` to target another development port.

## Phase 11 integration

See [provider feasibility and benchmark commands](docs/PROVIDER_FEASIBILITY.md) for Phase 11A measurements, free-tier budgets and unresolved licensing questions.

Phase 11 is split into these implementation steps:

| Phase | Work                                                                                  | Complexity |
| ----- | ------------------------------------------------------------------------------------- | ---------- |
| 11A   | Research provider APIs, quotas, costs and feasibility against the existing contracts. | High       |
| 11B   | Add live Geoapify geocoding/autocomplete and offline timezonefinder resolution.       | Medium     |
| 11C   | Add TomTom routing and generate alternative routes.                                   | High       |
| 11D   | Add Open-Meteo forecasts with bulk retrieval.                                         | Very high  |
| 11E   | Optimize corridor grid generation, Redis caching, batching and request performance.   | Very high  |
| 11F   | Add provider integration tests, timeouts, retries and failure handling.               | High       |

Provider configuration

| Capability                 | Provider          | Key or service requirement        | Planning allowance             |
| -------------------------- | ----------------- | --------------------------------- | ------------------------------ |
| Geocoding and autocomplete | Geoapify          | API key required                  | 3,000 credits/day              |
| Routing                    | TomTom            | API key required                  | 20,000 routing requests/month  |
| Weather forecasts          | Open-Meteo        | No API key for non-commercial use | 10,000 calls/day               |
| Timezone lookup            | timezonefinder    | Offline Python package            | No API key                     |
| Shared cache               | Redis Open Source | Self-hosted Redis                 | No API key                     |
| Map tiles                  | OpenFreeMap       | Public tile service               | No API key; unlimited requests |

Confirm current account quotas, attribution and use terms before release. The live stack uses bounded HTTPX calls, shared Redis admission and batching within the ten-second frontend timeout. The production heatmap flag must remain off until the rights described in the integration report are confirmed.

Live comparisons include `runner_up_route_id` when at least two alternatives qualify. Live grids include latitude_spacing and longitude_spacing in degrees. The current API repeats the ordered centers for each batch.

## Corridor verification

Phase 11E builds a geographical corridor and 49 normalized hourly weather frames internally. Configure HEATMAP_CORRIDOR_RADIUS_MILES (20 by default, 1–100) and HEATMAP_MAX_CELLS (200 by default, 1–200). Run from backend:

```sh
uv run python corridor_probe.py
uv run python corridor_probe.py --live
```

The first command uses synthetic roads. The second uses live Chicago–Milwaukee routing and a grid capped at 16 cells with shared Redis quota. It runs separately from trip planning. Configure all three live providers and Redis as above. Use an isolated Redis instance for `uv run python -m tests.redis_corridor_check`, which checks multiple processes sharing one synthetic weather request. See the [integration report](docs/INTEGRATION_REPORT.md) for measurements, lifecycle and provider terms.

## Phase 14 release checks

Read the [licensing review](docs/LICENSING_AUDIT.md), [engineering evidence](docs/FINAL_AUDIT.md) and [assignment matrix](docs/ASSESSMENT_COMPLIANCE.md). Private testing used TomTom and a closed live heatmap gate. A trip with `routing_provider=tomtom` uses the new server-side `GET /api/v1/trips/{trip_id}/attribution/` endpoint. The same server key must have Copyright API access. Confirm the applicable agreement before showing results publicly. Leave `LIVE_HEATMAP_ENABLED=false`.

For production checks use a unique random secret, explicit hostnames and HTTPS origins, `HAULCAST_USE_FIXTURES=false` and a private shared Redis for live providers. Production forces HTTPS, secure cookies, frame denial and a one-hour HSTS policy. Enable `DJANGO_TRUST_HTTPS_PROXY=true` only if a trusted ingress overwrites X-Forwarded-Proto and clients cannot reach Django directly. Never log full search queries, provider URLs or trip request bodies at the proxy. Reassess domain-wide HSTS and preload after choosing the host.

Run `DJANGO_SETTINGS_MODULE=config.settings.production uv run python manage.py check --deploy` with representative variables. From the repository root run `npm run test:e2e` and `E2E_DJANGO=true npm run test:e2e` for independent MSW and Django fixtures. No production provider keys are needed for these suites.
