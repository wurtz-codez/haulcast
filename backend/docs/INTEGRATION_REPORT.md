# Haulcast provider integration report

Verification date 2026-12-15 UTC. Phase 11E adds an internal corridor forecast. Phase 11F verifies provider calls, rendering, caching and failure handling.

## Phase 11E

The live stack is Geoapify, validated IANA zones with timezonefinder fallback, TomTom truck alternatives, and Open-Meteo through the shared Redis budget. At Phase 11, Django prepared endpoint observations within its existing deadline. Corridor work runs separately through the explicit probe.

The grid service validates WGS84 road positions, deduplicates identical paths including reversals, normalizes longitudes across the date line and densifies long edges geodesically. Overlapping road sections are buffered in local azimuthal equidistant projections in meters and unioned in WGS84. Original roads remain untouched. Grid cells are continuous regular latitude and longitude rectangles with independently calculated spacing. Candidate resolution starts near ten statute miles or coarser based on corridor area. Grid generation increases spacing until the entire corridor fits the configured cap. Cell intersection covers narrow routes without dropping remote sections. Edge rectangles may extend outside the corridor. A polar or otherwise unusable topology returns an explicit error. The grid ID hashes sorted lattice indices and spacing configuration. Grid selection can change between runs when the cache or quota changes. An assembled instance has immutable geometry and 49 ordered frames.

Before provider requests the service checks cached coverage and reads the rolling Redis quota. The preflight value is advisory. Each actual batch reserves global and heatmap headroom atomically. Heatmap requests may consume up to 40% of each shared allowance. If quota drops during retrieval, the frame retains successful data and marks gaps as unavailable. Quota depletion can keep cached forecasts visible with uncovered cells missing.

The internal interface is `services.corridor_weather.corridor_forecast(roads, departure, budget=..., deadline=...)`. It returns the grid, explicit cell spacing, timestamped frame tuples, nullable normalized measurements and statistics. Each frame instant equals UTC departure plus elapsed hour. Wind interpolation and the preceding-hour precipitation interval are inherited from the existing weather service. A consumer slices one frozen set of frames for consistent results across the seven ranges. Phase 12 adds weather scores.

### Storage and display

The [TomTom legal page](https://docs.tomtom.com/legal/terms-and-conditions) did not establish the account's rights to retain routes or derived grids, or display routes on a third-party basemap. The live probe keeps route, grid, frame and trip association only in its process. Redis caches independent Open-Meteo forecasts at standard lattice coordinates without route geometry, corridor boundaries, grid IDs, frame assemblies or trip associations. Forecast cache keys include provider, schema, model, units, UTC retrieval day and exact coordinate. Coverage is checked before reuse and records expire after 900 seconds. The default 30-minute trip marker only exposes the empty live forecast envelope. The implementation needs confirmed storage/display terms or an approved alternative data source before it can bind a live grid to later public heatmap requests.

The API and Zod schemas are unchanged. Fixture categorical heatmaps still work. Live weather attribution remains visible, including source and adaptations under [Open-Meteo's non-commercial API terms](https://open-meteo.com/en/terms). No live categorical heatmap or recommendation is displayed.

### Synthetic geography measurements

Inputs are representative synthetic road shapes, with a separate test for overlapping paths. The coverage tests compare the union of cell rectangles with the entire buffered footprint, exercise one through three normalized corridors across cases and check a 20-mile radius against WGS84 geodesics. The synthetic benchmark measures one shape per row. Counts and wall times are in the order 50 / 100 / 150 / 200 maximum cells. Memory is Python allocation peak across these four cases. Native GEOS and PROJ allocations are excluded.

| Shape                     | Cell counts         | Generation ms                | Largest Python peak bytes |
| ------------------------- | ------------------- | ---------------------------- | ------------------------- |
| Chicago–Dallas            | 49 / 86 / 113 / 143 | 24.6 / 44.6 / 68.0 / 92.3    | 29,861                    |
| New York–Washington DC    | 42 / 82 / 131 / 131 | 9.3 / 12.5 / 10.4 / 10.5     | 28,545                    |
| Los Angeles–San Francisco | 44 / 68 / 132 / 132 | 13.0 / 25.2 / 27.5 / 29.3    | 24,837                    |
| Short local route         | 22 / 22 / 22 / 22   | 1.3 / 1.3 / 1.3 / 1.3        | 9,748                     |
| Long continental route    | 36 / 73 / 102 / 186 | 90.6 / 174.1 / 268.9 / 326.7 | 33,041                    |

## Phase 11F

### Controlled live measurements

Chicago–Milwaukee used live Geoapify, three consecutive TomTom alternatives and Open-Meteo endpoints. Two sequential geocodes took 2,719 ms, routing 3,345 ms including normalization and endpoint weather 713 ms. The separate corridor request built a 15-cell grid under a 16-cell cap with 0.4604° latitude and 0.6239° longitude spacing. All 735 grid observations were available, and the warm run returned an equal grid and dataset. Both weather payloads used the same departure and endpoint ETA semantics already validated by Zod.

| Corridor measurement                      | Cold       | Warm     |
| ----------------------------------------- | ---------- | -------- |
| Total                                     | 1,019.3 ms | 262.7 ms |
| Frame assembly                            | 5.7 ms     | 1.8 ms   |
| HTTP requests / coordinate units          | 1 / 15     | 0 / 0    |
| Compressed Open-Meteo bytes               | 2,977      | 0        |
| Serialized in-process frame bytes         | 49,475     | 49,741   |
| Redis memory for independent weather keys | 55,633 B   | 55,633 B |

The cold corridor normalization took 6.88 ms and Redis write took 3.72 ms. The warm total includes geometry reconstruction for the independent probe. Within one process, repeated frame slicing reuses the assembled data directly. No live traffic was generated for the four larger grid budgets.

Chromium ran live Geoapify and TomTom for Chicago–Dallas and inspected actual endpoint weather with the controlled MapLibre style. Initial Django HTTP observed at the browser took 7.45 seconds and a repeat took 5.04 seconds. Routing provider time was 6.59 / 4.86 seconds and endpoint weather 672 / 0.5 ms. The Django payload was 1,568,540 bytes. Phase 11D's historical measurements were 6.52 / 4.59 seconds for combined processing, 892 ms for a cold 50-point weather batch and 6.45 ms for its warm lookup. The phases used different provider conditions and batch sizes. This does not establish a speedup. TomTom transfer dominated trip latency. Existing HTTP pooling, gzip negotiation and GeoJSON serialization were retained. The largest newly measured warm cost was regenerating the diagnostic corridor, which the frame object avoids during slicing. No production timeout changes.

The controlled command and browser used five Geoapify, three TomTom and three Open-Meteo HTTP requests in total. Open-Meteo consumption was estimated at 19 coordinate units (two Milwaukee endpoints, 15 grid points, two Dallas endpoints). Repeat submissions used fresh routing and cached weather. No full provider ledger was available. With no other traffic, the weather heatmap ceiling allows roughly 1 / 9 / 18 cold 200-cell grids per minute / hour / day, or 14 / 120 / 240 cold 15-cell grids. This arithmetic excludes retries, caching and reduced availability after checkpoints use the shared ledger. A 302-point checkpoint run can defer the overlay even if the number of daily trips stays within quota.

### Resilience and contract checks

The suite covers invalid credentials, 429 and Retry-After, provider timeouts, duplicate and partially malformed alternatives, missing progress, partial forecast batches, wrong weather units, missing hours, forecast cache expiry, lock cleanup after failures, and Redis unavailable. Weather failures leave valid routes visible and observations explicitly unavailable. Production rejects all fixture providers. Concurrent duplicate routing requests retain Phase 11C's admission lock. Seven concurrent live-mode public forecast slices agree on the available state and expired trips return 404. Since public live corridor assembly is gated, this does not exercise seven concurrent public corridor initializations. The independent Redis probe ran seven Django processes against shared Redis. They returned identical results for one cold coordinate after a single synthetic provider call. A separate Redis probe verified weighted reservations, concurrent cap enforcement, hour and day limits, heatmap priority and Retry-After cooldown.

Provider secrets remain server-side. Configured CORS origins, validation, existing per-provider quotas and request deadlines apply. Locks and quota tracking require shared Redis, while isolated tests use local memory. Requests for a new identity still consume provider capacity up to the shared limits. No per-account controls were added.

## Phase 12 verification, 2026-12-16 IST

See [risk engine](RISK_ENGINE.md) for sampling, scoring and snapshot behavior. Chromium used real Geoapify, TomTom and Open-Meteo with a blank map style to isolate API latency. The Chicago–Milwaukee plan at 35,000 lb and 25-mile spacing took 3,309 ms from click through completed HTTP response and 1,942 ms on repeat. This includes routing, sampling, weather, ranking, JSON and transmission. It excludes autocomplete, tile loading and final paint. Weather took 734.9 ms for 13 distinct positions and 2.6 ms for 13 Redis hits. The raw response was 315,230 bytes, including 153,289 bytes of full route geometry in addition to the segmented roads. Django gzip reduced transfer to 82,936 bytes without simplifying geometry.

All miles were Low on all three alternatives. A covered 92.94 miles in 6,844 seconds, B covered 89.07 in 7,422 and C covered 134.30 in 10,604. Each averaged 1. A won by 578 seconds over B. The browser inspected checkpoint weather, switched routes and replanned with 41,000 lb and a one-hour departure change. Counts in A/B/C order were 5/5/7 at 25 miles, 11/10/15 at 10 miles (3,249 ms) and 3/3/4 at 50 miles (2,596 ms).

The separate internal live probe classified 13 cells × 49 hours, all Low. Grid and observation assembly took 1,183.4 ms cold and 244.5 ms warm before classification. All 13 series were reused. Chicago–Milwaukee consumed 79 local weather quota units including retries, comprising 40 for browser plans, 26 for the probe checkpoints and 13 for its grid. These are admission counters, not provider billing records.

Two quota-guarded Chicago–Dallas attempts at 50-mile spacing exceeded the existing eight-second routing deadline. TomTom finished in 8,982.7 and 8,721.8 ms respectively, with responses around 1.74 MB. Both plans failed before weather retrieval and used zero additional weather units. No end-to-end Dallas timing or recommendation was verified. Investigate upstream latency before rollout.

### Delivery restrictions

The [TomTom terms page](https://docs.tomtom.com/legal/terms-and-conditions) did not expose the applicable account agreement during review. [Calculate Route v1](https://docs.tomtom.com/routing-api/documentation/tomtom-maps/v1/calculate-route) documents the technical service. The [Copyrights API](https://docs.tomtom.com/map-display-api/documentation/tomtom-maps/v2/copyrights/copyrights) describes Map Display credits. Neither established permission for OpenFreeMap display, sufficiency of the current TomTom notice, required logo or copyright API use in this combination, or retention of roads and derived grids for 30 minutes. Confirm those points and treatment of sampled coordinates before public use. Keep LIVE_HEATMAP_ENABLED false. No public live TomTom grid was stored or delivered in verification.

### Regression evidence

208 pytest tests passed at 93% coverage across apps, common, config and services. Both isolated Redis checks passed, including seven processes sharing one synthetic weather call and seven public batches sharing a single synthetic grid build. Synthetic tests exercised the cargo-dependent public endpoint, partial forecasts, ranking and frozen frames beyond raw series TTL. Django checks, uv verification, Ruff, OpenAPI validation, fixture HTTP/Zod smoke, ESLint, TypeScript, Prettier, 38 Vitest tests and seven desktop/mobile fixture journeys passed. Playwright used installed Chromium 1228 through the executable override. Vite retains the MapLibre chunk warning.

## Phase 13 integration, 2026-12-16 IST

The browser now defaults to Django. Vite proxies the versioned API in development and an explicit API root still works. The trip response advertises heatmap_available independently of forecast_updated_at. This lets the map keep its risk legend and checkpoint inspector during outages and skip disabled overlays. The client verifies geographic centers and spacing before reusing a grid. Django sends no-store on heatmap responses. Validation details and timeout messages reach the form.

Run `E2E_DJANGO=true npm run test:e2e` at the repository root after installing both applications. Playwright starts an isolated Django process on port 8197 and Vite on 5187, with recorded roads, fixture forecasts and no MSW. Seven viewport journeys passed through Django, including mobile route selection, inspection, timeline controls and replacement trips. Another seven passed with MSW. The browser tests substitute the map style and retain real WebGL rendering. Unit and integration checks passed with 216 pytest tests at 93% coverage and 41 Vitest tests. Django checks, OpenAPI generation and validation, Ruff, TypeScript, ESLint, Prettier and the production build passed. MapLibre remains a separate 1,126 kB minified chunk with a Vite size warning.

[TomTom Calculate Route v1](https://docs.tomtom.com/routing-api/documentation/tomtom-maps/v1/calculate-route) supports encodedPolyline with distance and travelTime progress. The adapter decodes the declared precision without road simplification. The first Chicago–Dallas probe measured 169,851 response bytes versus roughly 1.74 MB in Phase 12. TomTom still took 8,766.8 ms and exceeded the eight-second deadline. Transfer size alone does not explain the latency. The routing and browser deadlines remain unchanged.

The Vite proxy returned a healthy response from the existing server on port 8000. A separate Django instance on 8108 handled the live browser checks with LIVE_HEATMAP_ENABLED=false. Chicago–Milwaukee returned three routes in 3,048 ms initially and 1,944 ms on repeat. The 10- and 50-mile replans took 3,167 and 2,892 ms. Checkpoint counts in provider order were 11/10/15, 5/5/7 and 3/3/4 for 10, 25 and 50 miles. The 25-mile winner was A by 578 seconds. The live map used a local style and no public live grid was requested.

A second Chicago–Dallas probe through the Django HTTP endpoint with a next-day departure succeeded in 5.182 seconds at 50-mile spacing. It returned 21/21/23 checkpoints, zero Unknown miles and a recommendation for A by 1,094 seconds. The two Dallas probes used different departure times and processes. This confirms a successful long trip, with variable upstream latency still a release risk.

## Phase 14 · 16 December 2026

See the [stage timings and checks](FINAL_AUDIT.md) for fresh short and long trips, weather cache reuse across cargo changes, concurrent synthetic grids and browser checks. [Licensing approval](LICENSING_AUDIT.md) is outstanding. A working Copyright API caption does not authorize display, transformation or server retention.
