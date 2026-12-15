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

Development can start without copying the example. To point the frontend at this server, set `VITE_USE_MOCKS=false` and `VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1` in the root `.env.local` and restart Vite. The root app can still run with MSW enabled.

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
| `HAULCAST_USE_FIXTURES`       | Defaults to true in development. Production rejects true at startup and application endpoints return 503 until real providers are connected.                |

For multiple backend processes, configure Redis so all workers see the same trip IDs. Without Redis, snapshots are process-local and disappear on restart. A configured Redis connection error returns 503 so a failed write cannot produce a misleading trip ID.

## Endpoints

| Method and path                                      | Response                                                                                  |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `GET /api/v1/health/`                                | Process liveness as `{"status":"ok"}`                                                     |
| `GET /api/v1/locations/search/?q=Chicago`            | Matching fixture locations                                                                |
| `POST /api/v1/trips/plan/`                           | Unique trip snapshot and routes, including an empty route array for unsupported corridors |
| `GET /api/v1/trips/{trip_id}/heatmap/?start=0&end=6` | Inclusive frame range and stable cell ordering                                            |
| `GET /api/schema/`                                   | OpenAPI schema                                                                            |
| `GET /api/docs/`                                     | Swagger UI, whose assets load from a CDN                                                  |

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

Planned providers:

| Capability                 | Provider          | Key or service requirement        | Planning allowance             |
| -------------------------- | ----------------- | --------------------------------- | ------------------------------ |
| Geocoding and autocomplete | Geoapify          | API key required                  | 3,000 credits/day              |
| Routing                    | TomTom            | API key required                  | 20,000 routing requests/month  |
| Weather forecasts          | Open-Meteo        | No API key for non-commercial use | 10,000 calls/day               |
| Timezone lookup            | timezonefinder    | Offline Python package            | No API key                     |
| Shared cache               | Redis Open Source | Self-hosted Redis                 | No API key                     |
| Map tiles                  | OpenFreeMap       | Public tile service               | No API key; unlimited requests |

Allowance and service terms are planning inputs from the project brief. Confirm current quotas, attribution requirements and commercial-use terms in Phase 11A before integration. Replace the fixture adapter behind the existing views and planner. Use HTTPX with explicit provider timeouts, batched requests, bounded concurrency and shared forecast caching. Measure provider quotas and bulk forecast support before requesting forecasts for the current 1,637-cell demo corridor. The frontend has a 10-second request timeout. Deduplicate overlapping coordinates and cache provider forecast series so each seven-hour fetch can reuse work.

Consider optional `runner_up_route_id` for comparisons. Coordinate any grid changes with the frontend, including reusable metadata and explicit latitude and longitude cell spacing. Update FRONTEND.md before changing the wire format. The current API repeats the ordered centers for each batch.
