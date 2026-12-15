# Haulcast provider integration report

Verification date 2026-12-15 UTC. Phase 11E adds an internal corridor forecast. Phase 11F verifies provider calls, rendering, caching and failure handling.

## Phase 11E

The live stack is Geoapify, validated IANA zones with timezonefinder fallback, TomTom truck alternatives, and Open-Meteo through the shared Redis budget. Django trip planning still prepares endpoint observations within its existing deadline. Corridor work runs separately through the explicit probe.

The grid service validates WGS84 road positions, deduplicates identical paths including reversals, normalizes longitudes across the date line and densifies long edges geodesically. Overlapping road sections are buffered in local azimuthal equidistant projections in meters and unioned in WGS84. Original roads remain untouched. Grid cells are continuous regular latitude and longitude rectangles with independently calculated spacing. Candidate resolution starts near ten statute miles or coarser based on corridor area. Grid generation increases spacing until the entire corridor fits the configured cap. Cell intersection covers narrow routes without dropping remote sections. Edge rectangles may extend outside the corridor. A polar or otherwise unusable topology returns an explicit error. The grid ID hashes sorted lattice indices and spacing configuration. Grid selection can change between runs when the cache or quota changes. An assembled instance has immutable geometry and 49 ordered frames.

Before provider requests the service checks cached coverage and reads the rolling Redis quota. The preflight value is advisory. Each actual batch reserves global and heatmap headroom atomically. Heatmap requests may consume up to 40% of each shared allowance. If quota drops during retrieval, the frame retains successful data and marks gaps as unavailable. Quota depletion can keep cached forecasts visible with uncovered cells missing.

The internal interface is `services.corridor_weather.corridor_forecast(roads, departure, budget=..., deadline=...)`. It returns the grid, explicit cell spacing, timestamped frame tuples, nullable normalized measurements and statistics. Each frame instant equals UTC departure plus elapsed hour. Wind interpolation and the preceding-hour precipitation interval are inherited from the existing weather service. A consumer slices one frozen set of frames for consistent results across the seven ranges. Weather scores belong to Phase 12.

### Storage and display

The [TomTom legal page](https://docs.tomtom.com/legal/terms-and-conditions) did not establish the account's rights to retain routes or derived grids, or display routes on a third-party basemap. The live probe keeps route, grid, frame and trip association only in its process. Redis caches independent Open-Meteo forecasts at standard lattice coordinates without route geometry, corridor boundaries, grid IDs, frame assemblies or trip associations. Forecast cache keys include provider, schema, model, units, UTC retrieval day and exact coordinate. Coverage is checked before reuse and records expire after 900 seconds. The existing 30-minute trip marker only exposes the empty live forecast envelope. The implementation needs confirmed storage/display terms or an approved alternative data source before it can bind a live grid to later public heatmap requests.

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

## Phase 12 boundary

Intermediate checkpoint generation, classification of endpoint and corridor measurements, route ranking and categorical heatmap rendering remain planned work. The internal frame order, clock and missing-value rules are ready for classification. Public grid retention and map display need TomTom agreement confirmation. For public delivery also coordinate explicit cell dimensions across the serializer, Zod and renderer, and freeze a classified snapshot for its full lifetime.

## Verification summary

Django checks, Ruff lint and formatting, OpenAPI validation, ESLint, TypeScript, Prettier and the production build passed. Pytest passed 155 tests with 93% coverage, and Vitest passed 36 tests. Playwright passed all seven desktop and mobile fixture journeys plus the separate live Chromium journey. Both isolated Redis probes passed. The production build retains the existing MapLibre chunk size warning. A local scan found neither provider credential in repository files or production assets.
