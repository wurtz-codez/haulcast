# Haulcast engineering review · 16 December 2026

**Release decision — hold public launch.** Phase 15 can proceed with private preparation. [TomTom permission](LICENSING_AUDIT.md) remains unresolved for public display, derived processing and temporary storage. No deployment, publishing or provider change occurred. See the [requirement matrix](ASSESSMENT_COMPLIANCE.md).

## 14A · Attribution and heatmaps

- Live plan responses carry optional `routing_provider`. Django retrieves the Copyright API caption using a server credential and a valid trip ID. The response is no-store and restricted to the caption. The map displays credit with retry and links to Open-Meteo. Linked map and search credits include OpenFreeMap, OpenMapTiles, OpenStreetMap and Geoapify. Confirm logo and regional requirements before launch.
- The gated path needs road coordinates until the first forecast request and retains the classified result until trip expiry. Rights for those operations have not been established. With `LIVE_HEATMAP_ENABLED=false`, no road snapshot is written. An opaque trip marker supports expiration and credit requests. The UI keeps ETA risk and indicates overlay unavailability.
- **Controlled only.** Synthetic routing and weather HTTP responses passed through the Django services, Redis, risk engine, Zod, WebGL and timeline. Three paths produced 75 cells with a 100-cell test cap. Seven unique batches shared one grid across all 49 UTC hours, including 0 and 48. Separate tests cover overlapping roads, coverage, deterministic cell order, timestamp rollover and unknown or blocked cells. No real route went through an enabled heatmap gate.
- A failed grid builder previously left readers waiting for its lease. The owner now checks its token and deadline before publication, releases its lease on failure and lets waiting requests exit promptly. The 12-second expiry bounds abandoned locks. Tests simulate a replaced owner, a failed build, lost snapshots and reads past the raw forecast TTL. In isolated Redis, seven Django processes shared one synthetic grid build and one weather request. Threaded tests compare seven slices with the complete frozen result.
- The shared Redis Lua ledger admits 540/4,500/9,000 weighted units per minute/hour/day. Heatmap admission applies 40% ceilings against the same ledger, so heavy checkpoint traffic can defer grids. Maximum 50 locations per batch and three simultaneous provider requests. Retries reserve again. Redis errors fail closed. Normalized series last 900 seconds and exclude cargo from identity. Classified data is per trip and expires within the original 1,800 seconds. A synthetic 45 mph test reused one weather call across 0, 30,000, 30,001, 40,000 and 40,001 lb, switching from Severe to No Travel above 30,000.

## 14B · Measurements and reliability

### Local CPU baseline and change

Nine-run medians in milliseconds on this development machine. Same three synthetic paths of 22,001 vertices each, sparse timing and ten-mile spacing. Times are nested where indicated. The microbenchmark used populated segments and placeholder weather for serialization. It did not contact providers.

| Stage                                                     | Before | After |
| --------------------------------------------------------- | -----: | ----: |
| DRF validation                                            |  0.086 | 0.084 |
| Route normalization                                       |  15.09 | 15.17 |
| Geodesic distance and timing profile                      |  35.49 | 23.85 |
| Complete sampling including profile and ETA interpolation |  36.53 | 24.97 |
| Checkpoint classification                                 |   0.78 |  0.79 |
| Summaries and ranking                                     |  0.095 | 0.097 |
| DRF JSON rendering                                        |  52.35 | 52.33 |
| gzip level 6                                              |  67.30 | 67.12 |

Replacing per-edge Python calls with PyProj line_lengths retained the WGS84 ellipsoid, progress anchors, road vertices and interval count. Sampling fell by about 32%. Other differences are small. The 2,917,322-byte synthetic payload compressed to about 657 kB. Keep gzip. The wire format repeats vertices for the route and its segments. A future indexed representation would need a coordinated client contract change.

### Private live evaluation

Production React preview, Chromium with a controlled blank map style, same-machine Django development server and shared Redis. Playwright forwarded versioned API calls to the isolated server. All three live plans returned HTTP 200 and three distinct routes. The browser checked endpoint visibility, alternate selection, intermediate checkpoint weather, Escape, timestamp interval ends, mileage conservation, recommendation eligibility, disabled overlay and copyright. The configured OpenFreeMap style was checked separately. Timings use monotonic clocks, include instrumentation and are single observations. No production network or SLA is implied.

| Stage, ms unless stated                    |  Chicago–Milwaukee |   Milwaukee repeat |      Chicago–Dallas |
| ------------------------------------------ | -----------------: | -----------------: | ------------------: |
| Cargo lb / interval miles                  |        30,000 / 25 |        30,001 / 25 |         30,000 / 50 |
| Request validation                         |               0.18 |               0.18 |                0.78 |
| TomTom HTTP                                |              2,877 |              2,375 |               4,375 |
| TCP including resolution / TLS             |          237 / 180 |             pooled |           221 / 187 |
| Wait for headers / body                    |          2,455 / 1 |          2,372 / 1 |         3,610 / 353 |
| Provider JSON bytes                        |             41,399 |             41,399 |             162,684 |
| Route normalization                        |              12.83 |              14.04 |               65.09 |
| Geometry profile / total sampling with ETA |        6.60 / 6.95 |        7.13 / 7.47 |       16.27 / 16.93 |
| Weather service including cache            |              1,423 |                  3 |                 914 |
| Cache reads / writes                       |        0.95 / 4.69 |           2.52 / 0 |        0.94 / 10.60 |
| Weather normalization                      |               4.20 |                  0 |               22.32 |
| Weather calls / units / hits               |         1 / 13 / 0 |         0 / 0 / 13 |          2 / 60 / 1 |
| Risk / summaries / ranking                 | 0.10 / 0.06 / 0.02 | 0.07 / 0.03 / 0.02 |  0.18 / 0.06 / 0.01 |
| Django view                                |              4,328 |              2,404 |               5,383 |
| JSON render / gzip middleware              |            12 / 14 |            10 / 13 |             38 / 48 |
| Raw JSON / Django compressed bytes         |   315,292 / 83,277 |   315,292 / 83,246 | 1,597,149 / 445,253 |
| Browser click to response body             |              4,409 |              2,494 |               5,556 |
| Additional time to first card              |                 33 |                 15 |                 288 |
| Checkpoints by route                       |          5 / 5 / 7 |          5 / 5 / 7 |        21 / 21 / 23 |

Chicago, Milwaukee and Dallas autocomplete took 1,212, 1,982 and 2,454 ms upstream. Three Geoapify requests, three TomTom calculations, three Copyright API responses and 73 weather coordinate units in three HTTP requests were observed. These counts exclude other account use. No live grid quota was consumed. Zero Unknown miles in each plan. Different cargo reused all 13 normalized series while ranking ran again. The repeat also benefited from a pooled connection. Django byte counts come from server logs because Playwright interception re-encodes responses. Browser totals include local forwarding, scheduling and delivery.

[Earlier Dallas failures](INTEGRATION_REPORT.md) occurred while waiting on routing, before weather. Encoded geometry reduced transfer size but previously still took 8.77 s. The fresh Dallas request spent most of its upstream time waiting for headers. Historic traces cannot distinguish TomTom computation from network delay. HTTPX allows 2 s connect and 6 s read inactivity, with an 8 s routing caller budget, a 9 s planning budget, at most 3 s remaining-budget weather and a 10 s Axios timeout. No deployed reverse proxy was available to test. Running calls can outlive a timed-out future. Queued work is cancelled and active leases now remain bounded by their existing ten-second TTL. Concurrent duplicates receive 429. No deadline was lengthened.

Investigate p95 latency on the intended host before expanding access. If routing alone repeatedly consumes the budget, evaluate cancellable staged delivery with explicit pending weather and no provisional winner. Polling or jobs require agreed snapshot rights. Avoid repeat paid or quota-consuming calculations. Continue loading any permitted corridor separately.

### Browser and build

| Production asset, kB minified / gzip |            Before |             After |
| ------------------------------------ | ----------------: | ----------------: |
| Entry                                |    315.58 / 99.68 |    315.88 / 99.81 |
| Trip map                             |      23.38 / 8.53 |      24.29 / 8.88 |
| Form                                 |     77.55 / 25.96 |     77.55 / 25.96 |
| Trips                                |    167.12 / 52.58 |    167.18 / 52.61 |
| MapLibre                             | 1,126.44 / 308.56 | 1,126.44 / 308.56 |

The separate 524.26 kB worker and MapLibre remain large. Vite's warning is intact. The map is needed at startup. Keep the existing lazy form and trip layers, shared grid coordinates, memoized polygons and changed-feature updates. No evidence justified manual vendor splitting. Query cancellation, seven-batch prefetch, timer cleanup, route selection and camera behavior are regression tested. No extended heap soak was performed.

Mobile Lighthouse in headless Chromium with software WebGL and external tiles scored **64 → 67 performance, 100 → 100 accessibility**. Blocking time was 2,460 → 730 ms and LCP 0.9 → 3.5 s. One run each, variable network and rendering. The 90 performance goal remains unmet. Do not attribute this change to the backend optimization.

## 14C · Correctness, accessibility and release checks

- Classification uses the [assignment thresholds](RISK_ENGINE.md). Tests cover inclusive rain 1.00 and snow 3.0, wind 55, strict cargo boundaries, multiple hazards and partial No Travel. An omitted weather column now preserves known hazards from other columns. No missing measurement becomes zero. All-invalid sampled geometry returns 503 separately from a legitimate empty provider result.
- A 51.22-mile uniform No Travel route could average 5.000000000000001. Uniform levels now return their exact score. Mixed levels retain distance weighting. Tests guard fractional mileage, deterministic ties, actual runner-up and unrounded Severe, High, average and duration comparisons. No rule or recommendation priority changed.
- The first run exposed 14 px of map credit overlap on small screens. The footer now reserves room for expanded attribution and the imperial scale. TomTom credit stays within the fullscreen panel. Darker planner copy fixed a contrast finding. The live browser helper disambiguates the 50-mile choice from the scale.
- Final axe scans found zero violations on the planner and synthetic results at 1440×900 and 360×800. Both kept the same canvas and rendered 49 requested slider changes in 797 and 810 ms, respectively, paced by animation frames. These measure input updates, not GPU frame completion. Keyboard autocomplete, Tab order, popup Escape and restored focus, slider keys, reduced motion and style failure recovery were exercised.
- Django production settings force HTTPS, secure cookies, CSRF middleware and frame denial. Stateless JSON endpoints have no cookie authentication. Fixture selectors, wildcard hosts and live production providers without Redis fail configuration checks. Keep CORS origins explicit. Query strings are redacted in application request logs and autocomplete responses use no-store. Restrict upstream logs and database access. Coordinate keys and weather payloads remain sensitive. Django and shared provider budgets are not a per-user abuse control. Set ingress rate and body limits before launch.
- Only sanitized environment templates are tracked. Exact-value scans found neither configured provider secret in repository candidates or the production build. No MSW worker, fixture scenario markers or credential-bearing provider hosts were found in the build. This is a scoped check, not a historical secrets audit. Rotate previously shared keys before release.

### Regression evidence

Run backend commands inside `backend/` in the synced uv environment. Use a disposable empty Redis database for the process test. Run frontend commands from the repository root.

| Check                                                                                                                      | Outcome                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `uv lock --check`, `uv pip check`                                                                                          | 45 resolved, 43 installed packages compatible. [Django 5.2.20 LTS](https://www.djangoproject.com/download/)                          |
| `python manage.py check`, `makemigrations --check --dry-run`, `migrate --check`                                            | Clean and current                                                                                                                    |
| Production `python manage.py check --deploy`                                                                               | No errors. W005 and W021 for HSTS subdomains and preload. Keep host-only HSTS until domain ownership and HTTPS coverage are verified |
| `ruff check .`, `ruff format --check .`                                                                                    | Passed                                                                                                                               |
| `python -m pytest --cov=apps --cov=common --cov=config --cov=services --cov-report=term -q`                                | 227 passed, 93% statement coverage                                                                                                   |
| `python -m tests.redis_corridor_check`, `python manage.py shell -c 'from tests.redis_weather_check import check; check()'` | Multi-process sharing, concurrent admission, weighting, rolling windows and cooldown passed                                          |
| `python manage.py spectacular --validate --fail-on-warn --file /tmp/h14schema.yaml`, `node backend/tests/smoke.mjs`        | OpenAPI and fixture Zod checks passed including 400, 404 and 405                                                                     |
| `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run test:run`, `npm run build`                           | Passed, 41 tests across 8 files. Vite chunk warning remains                                                                          |
| `npm ls --depth=0`, `npm audit --omit=dev`                                                                                 | Dependency tree resolved, no runtime advisories reported. No exhaustive Python advisory scan                                         |
| `npm run test:e2e -- --workers=3` and repeat with `E2E_DJANGO=true`                                                        | 8 MSW and 8 Django fixture tests passed. Seven sizes and one offline-map retry per suite                                             |

Viewport coverage was 1920×1080, 1440×900, 1280×720, 1024×768, 768×1024, 390×844 and 360×800. Chromium used real WebGL with a local style for deterministic checks. Live external tiles returned HTTP 200 in Lighthouse. At a reduced 640×360 viewport the expanded sheet kept the focused Plan route button visible without horizontal overflow. Headless zoom shortcuts left the CSS viewport unchanged. Hardware browsers, actual browser zoom and manual assistive technology remain unverified.

### Before release

Obtain written scope and attribution clearance, confirm free-tier use, verify ingress and HSTS settings, protect Redis and restrict logs. Resolve long-route reliability and measure first-map performance on representative hardware. Recheck the live grid only if authorized. Complete hosted checks and the walkthrough listed in the [submission guide](../../IMPLEMENTATION.md).
