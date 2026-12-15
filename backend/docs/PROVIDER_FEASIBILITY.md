# Phase 11A provider feasibility

Reviewed and measured 2026-12-15 UTC. This is a non-commercial assignment. [FRONTEND.md](../../FRONTEND.md) defines the wire format. The probes do not change the Django fixture adapter.

## Decisions and primary sources

| Provider                                                                                                      | Decision for this assignment | Access, limits and reuse                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Geoapify autocomplete](https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/)                    | APPROVED                     | GET /v1/geocode/autocomplete with apiKey, 1–100 results. [Free plan](https://www.geoapify.com/pricing/) allows commercial use, 3,000 credits/day and 5 requests/s. [One credit per query and caching permitted](https://www.geoapify.com/address-autocomplete-api-how-to-choose-seven-tests/). Show linked Powered by Geoapify and applicable source credits near results.                                                                                                                                                                              |
| [TomTom Calculate Route v1](https://docs.tomtom.com/routing-api/documentation/tomtom-maps/v1/calculate-route) | CONDITIONALLY APPROVED       | GET /routing/1/calculateRoute/{lat,lon:lat,lon}/json with key. [20,000 monthly routing requests](https://docs.tomtom.com/pricing), [5 requests/s by default](https://docs.tomtom.com/platform/documentation/api-best-practices/qps-limits). Confirm account plan. [Legal page](https://docs.tomtom.com/legal/terms-and-conditions) exposed no usable agreement text in this review. Confirm commercial rights, required notices, display on OpenFreeMap and snapshot retention before live rollout. Keep no reusable route cache pending clarification. |
| [Open-Meteo](https://open-meteo.com/en/docs)                                                                  | CONDITIONALLY APPROVED       | GET /v1/forecast, no key. [Terms](https://open-meteo.com/en/terms) restrict free access to non-commercial usage below 600/min, 5,000/hour and 10,000/day. [Pricing](https://open-meteo.com/en/pricing) also lists 300,000/month. Attribute Open-Meteo, link CC BY 4.0 and disclose conversion and aggregation. Cache with provenance. Full cold grid exceeds the minute budget.                                                                                                                                                                         |
| [timezonefinder](https://timezonefinder.readthedocs.io/en/latest/3_about.html)                                | APPROVED                     | Offline timezone_at, one WGS84 pair, no key or service quota. MIT code and ODbL boundary data. Preserve notices, credit boundary sources and review share-alike obligations when redistributing derived databases.                                                                                                                                                                                                                                                                                                                                      |
| [Redis Open Source](https://redis.io/legal/licenses/)                                                         | APPROVED                     | Self-hosted via REDIS_URL. No metered requests. Use private authenticated access outside isolated development. Redis 8 offers AGPLv3, RSALv2 or SSPLv1. Follow the chosen license for commercial use and distribution. Retention follows upstream data rights and our TTLs.                                                                                                                                                                                                                                                                             |
| [OpenFreeMap](https://openfreemap.org/)                                                                       | APPROVED                     | Public styles and tiles, no key or published request count cap, commercial use allowed. Keep MapLibre attribution visible including OpenFreeMap, OpenMapTiles and OpenStreetMap, including video. Honor HTTP caching headers. No bulk mirroring permission assumed.                                                                                                                                                                                                                                                                                     |

No separate URL byte ceilings verified for the HTTP providers. Use two routing endpoints per path, 2–100 character search terms and at most 50 weather points per batch here. No specific retention duration found for Geoapify or Open-Meteo. No paid service enabled. A self-hosted open weather dataset would require separate storage and compute feasibility work if the free endpoint proves insufficient.

## Reproduction

Run from backend with uv sync --locked. Put GEOAPIFY_API_KEY and TOMTOM_API_KEY in ignored backend/.env. Only the corresponding live probe needs each key. Configure REDIS_URL for the weather and cache probes. Use the same Redis database as all other weather workers. Check remaining account and shared IP budgets first.

```sh
uv run python benchmark.py zones
REDIS_URL=redis://127.0.0.1:6379/0 uv run python benchmark.py cache
uv run python benchmark.py geo --live
uv run python benchmark.py routes --live
uv run python benchmark.py weather --live
uv run python benchmark.py maps --live
```

Single sequential HTTPX run per provider, connection reuse within a process, no retries. Wall time includes transfer and decompression, excludes JSON parsing. Sizes are decoded and compressed body bytes excluding headers. First request can include connection setup. These observations do not establish percentiles or uptime. Credits are estimates without account counters. No raw provider bodies saved.

## Location and timezone observations

All eight requests returned 200, estimated eight credits. US city filter, five results maximum.

| Input                   | ms   | JSON / gzip bytes | First result or observation |
| ----------------------- | ---- | ----------------- | --------------------------- |
| Chicago, Illinois       | 1647 | 8939 / 3615       | 41.87556, -87.62442         |
| Dallas, Texas           | 3991 | 3563 / 1947       | 32.77627, -96.79686         |
| New York, New York      | 660  | 10514 / 4830      | 40.71273, -74.00602         |
| Los Angeles, California | 2866 | 6740 / 3394       | 34.05369, -118.24277        |
| Springfield             | 830  | 6613 / 2857       | IL, MO, MA, OH, OR          |
| Qzxvnnnnqq              | 1228 | 101 / 112         | Empty                       |
| Chic                    | 523  | 7669 / 3580       | Chicago first               |
| Chicago repeat          | 522  | 8939 / 3524       | Same five IDs               |

Map place_id to id, lat/lon to lat/lng, uppercase country_code to country, state to region, timezone.name to zone. Compose label from city, state and country. Add district or coordinates for collisions such as Los Angeles and partial Chicago. Deduplicate by ID. Repeat stability does not establish permanent identifiers. Debounce, discard stale queries and cache normalized US queries briefly.

All returned zones parsed with ZoneInfo. Prefer validated Geoapify zones. Use offline lookup for absent or invalid zones, never a fixed UTC offset. timezonefinder 9.2.0 and data 4.2026.6 used about 0.5 and 33 MiB installed respectively plus dependencies. Import and construction took 1044 ms initially and 61 ms on rerun. Median warm lookup was 0.54 microseconds across 600 calls. Reuse one instance per worker. Chicago and Dallas resolved to America/Chicago, New York to America/New_York, Los Angeles to America/Los_Angeles. At 39.47° N, 87.6° W gave America/Chicago and 87.4° W America/Indiana/Indianapolis. All passed Django validation. Check boundary exceptions when updating datasets.

## Truck routing

Three HTTP 200 responses, estimated three requests. Each used travelMode=truck, maxAlternatives=2, polyline geometry, departAt two hours ahead, traffic=true, computeTravelTimeFor=all and extendedRouteRepresentation=travelTime. No cargo or gross weight sent. Cargo alone cannot establish truck dimensions, axle limits or gross weight.

| Corridor                  | HTTP / parse ms | JSON / gzip bytes | Distances m               | Durations s         | Vertices            | Progress samples |
| ------------------------- | --------------- | ----------------- | ------------------------- | ------------------- | ------------------- | ---------------- |
| Chicago–Dallas            | 4744 / 20.2     | 1658506 / 224526  | 1558009, 1528747, 1736314 | 49547, 50817, 53627 | 10781, 13294, 13423 | 81, 133, 83      |
| New York–Washington DC    | 2491 / 13.1     | 710023 / 96671    | 373150, 395676, 477553    | 16007, 17819, 19221 | 4526, 5238, 6010    | 117, 128, 116    |
| Los Angeles–San Francisco | 3284 / 14.4     | 969704 / 129475   | 614472, 655845, 711773    | 25218, 26687, 28837 | 4719, 7560, 9083    | 49, 85, 92       |

Three different ordered point sequences per corridor. Shared road portions are possible. Convert to [longitude, latitude], divide meters by 1609.344 and retain duration seconds. All nine final cumulative times matched the summary. Interpolate between progress pointIndex anchors by cumulative geodesic distance. Preserve all vertices. Validate monotonicity and endpoints. Label total-only proportional ETAs approximate. Chicago primary had 48348 seconds without traffic, 49560 historical and 49547 live. Freeze the selected timing series per trip and convert offsets to UTC.

The API accepts 0–5 alternatives beyond the primary. Long routes can time out especially with motorway avoidance beyond roughly 500 km or shortest routing. No universal distance guarantee established. Prefer fastest, discard invalid or duplicate paths, return actual count with warnings and allow empty results. Confirm highway naming separately in 11C.

OpenFreeMap Positron and Liberty style GETs at https://tiles.openfreemap.org/styles/ returned 200 with 55 and 111 layers, 1413 and 172 ms, 25202 / 3583 and 43311 / 5412 bytes respectively. Individual tiles and rendering were outside this probe.

## Open-Meteo bulk results

Five sequential GETs with comma-separated coordinates sampled from the fixture corridor. The batches reuse a prefix, so 91 coordinate submissions cover 50 distinct points. No full-grid request. Each included four hourly variables, GMT, mph wind, metric precipitation and forecast_hours=52 starting at the current UTC hour. The single result object becomes an array for multiple points.

| Coordinates / estimated calls | HTTP ms | JSON bytes | gzip bytes | Parse ms | Complete series |
| ----------------------------- | ------- | ---------- | ---------- | -------- | --------------- |
| 1                             | 1449.30 | 2322       | 518        | 0.101    | 1               |
| 5                             | 203.50  | 11721      | 1290       | 0.458    | 5               |
| 10                            | 221.77  | 23483      | 2139       | 0.635    | 10              |
| 25                            | 194.56  | 58851      | 4709       | 1.383    | 25              |
| 50                            | 251.16  | 117831     | 8993       | 2.234    | 50              |

Zero HTTP failures in five requests. All 91 series had every expected hour, zero UTC offset and no missing measurements. The window covers all 49 frames for the tested near-term departure and the longest measured route (under 15 hours). This checks temporal coverage only. No live join to actual truck positions was attempted. For other departures request the UTC floor of departure through the ceiling of the later of final ETA and departure +48h. Check each series against this range. Default seven days, up to 16 depending on model and field. Future trips can exceed available coverage.

### Measurement rules

- Use instantaneous wind_speed_10m in mph (returned mp/h) as wind_mph. Interpolate between valid surrounding samples for fractional ETAs.
- Rain is large-scale liquid precipitation. Showers are separate convective precipitation. Use (rain + showers) / 25.4 for rain_in_hr from hourly millimeters. Total precipitation also includes frozen water equivalent and would misstate rain.
- Snowfall is depth in centimeters. Divide by 2.54 for snow_in_hr. Avoid liquid equivalent conversions. Open-Meteo also supports inch output. Validate returned units before conversion.
- Each hourly sum covers the preceding hour. Use the 14:00 UTC bucket for 13:20 and exactly 14:00, with forecast_time at the bucket end. Preserve eta_utc separately. Do not interpolate precipitation totals or round before classification. Treat nulls, missing hours or invalid units as unknown coverage, retain known No Travel conditions and propagate gaps through summaries. Simulated nulls are covered by tests.

### Quota and latency estimates

[Provider maintainer guidance](https://github.com/open-meteo/open-meteo/issues/1295) describes a minimum of one call per coordinate and up to 1,000 locations per request at the time of the answer. Treat 50 as the tested ceiling. Larger variable sets or longer windows can cost more. Verify actual usage before expanding. These estimates assume one model, four variables, one short series per unique location and no other consumers or retries.

| Cold workload                                     | Weather calls per trip | Maximum whole trips/day under 10,000 |
| ------------------------------------------------- | ---------------------- | ------------------------------------ |
| Grid only                                         | 1637                   | 6                                    |
| 10-mile checkpoints only                          | 302                    | 33                                   |
| 25-mile checkpoints only                          | 121                    | 82                                   |
| 50-mile checkpoints only                          | 60                     | 166                                  |
| Grid plus 10-mile checkpoints without cross-reuse | 1939                   | 5                                    |
| Example reduced grid of 200 plus 302 checkpoints  | 502                    | 19                                   |

The fixture has 96, 100 and 110 checkpoints at ten miles, 302 exact unique pairs. Live routes can differ. The daily figures require pacing across minutes and hours. At eight autocomplete credits and one routing request per trip, separate ceilings are 375/day and about 666/day over 30 days. Actual typing changes the credit cost.

Extrapolating the 50-point observation gives 33 grid requests, about 3.86 MB decoded, 294 kB gzip and 73 ms parsing. Sequential warm transfers alone project to 8.3 s plus connection setup. Quota pacing dominates even with parallelism. A cold grid needs at least three minute windows. A synchronous full-resolution cold trip is infeasible within ten seconds. No end-to-end latency guarantee for the reduced grid either.

1. Prioritize exact route checkpoints. Deduplicate identical coordinates across paths. Fetch whole series in batches up to 50 with at most three concurrent requests globally and a shared weighted quota gate across workers. Reserve headroom for retries. Chicago routing alone used 4.74 s.
2. Load the heatmap separately on demand. Reuse checkpoint series only for matching samples. Reuse each series across all seven frontend batches. Prefer verified model-cell identity including elevation and model selection over arbitrary rounding. Do not merge nearby points solely by proximity.
3. Adapt regular corridor spacing to the model and remaining budget before freezing grid_id and cell order. Start with a 200-cell ceiling and reduce heatmap resolution first. Preserve the requested 10/25/50-mile checkpoint spacing and all 49 hourly frames. Check frontend spacing assumptions first. Avoid averaging away severe or No Travel samples. Show unsampled or missing coverage as unknown. Preserve the same grid for all hours. Defer unavailable coverage explicitly if the budget runs out.

## Shared weather budget

All live weather probes use services.weather_budget.weather_request. Use the same context around each outbound batch in 11D after deduplication and forecast cache lookup. The guard counts one unit per coordinate for the tested short, single-model query. Revisit weights before changing the query. Never charge cached frames. A retry reserves a new batch. Concurrent and repeated submissions share one Redis ledger across users. Phase 11D coalesces identical cache misses.

Redis atomically reserves up to 50 coordinates and one of three concurrent slots. Rolling ceilings are 540/minute, 4,500/hour and 9,000/day, leaving headroom and limiting any 31 days to 279,000. A cold 502-coordinate trip uses 83.7% of the provider minute allowance and leaves 38 internal units. Admit checkpoints first and defer the independent overlay when the remaining allowance is insufficient. These limits apply per batch and do not reserve an entire trip.

A rejected reservation raises HTTP 429 with a retry delay. Provider Retry-After pauses every worker. Missing or unavailable Redis blocks live weather with 503. Slots expire after 30 seconds for crashed workers, so keep request deadlines below that. Keep quota keys persistent and protected from eviction. Redis loss or other clients sharing the same provider IP can invalidate the estimate. Fixtures use no weather quota.

## Redis 8.10.3

Temporary loopback instance without persistence. Django RedisCache stored synthetic 49-hour normalized UTC series with three values per timestamp under random benchmark keys with 60-second expiry and cleanup. STRLEN and [MEMORY USAGE](https://redis.io/docs/latest/commands/memory-usage/) measure serialized bytes and per-key allocation. Medians use 30 operations. The first miss includes connection setup. A miss excludes provider fetch time.

| Series | Miss ms | First write / hit ms | Median write / hit ms | Serialized / allocated bytes |
| ------ | ------- | -------------------- | --------------------- | ---------------------------- |
| 1      | 2.501   | 0.156 / 0.088        | 0.080 / 0.081         | 2420 / 2642                  |
| 50     | 0.090   | 0.274 / 0.322        | 0.214 / 0.199         | 77057 / 82002                |

Use a separate key such as `wx:v1:openmeteo:model:revision:lat:lon:utcStart:utcEnd:fieldSet`. Canonicalize decimal coordinates without losing precision. Include units, elevation policy and model run when available. Otherwise use a short refresh bucket. Start with 15-minute expiry capped by the next known update, coalesce concurrent misses and cache transient gaps for at most 30 seconds. Keep load and risk out of reusable observations. Freeze the relevant revision separately for each 1800-second trip snapshot. About 4.3 MB for 1637 individual keys by linear extrapolation, excluding eviction overhead, replicas and snapshots.

## Failure policy and remaining gates

Reject malformed client inputs with contract 400 fields. Treat provider 400 as a mapping problem after local validation. Stop on 401/403 and alert operators without URLs or bodies. On 429 pause the shared provider queue until Retry-After (seconds or HTTP date), expose 429 and never retry early. For 500/503 or timeout allow at most one jittered retry for idempotent reads within the remaining deadline and quota. Otherwise return sanitized 503. During outages use only fresh permitted cache entries. Return partial routes with warnings, unknown weather for gaps and 404 for expired snapshots. No automatic retries in probes. Offline tests simulate errors, invalid JSON, timeouts and missing data.

Phase 11B uses Geoapify and validated zones. Resolve TomTom licensing before 11C rollout. Validate weather quotas against real traffic, receipt of provider attribution and a reduced-grid prototype before 11D–E launch. No alternative hosted provider was needed for this proof.

## Phase 11B live Django checks

2026-12-15 UTC, local Redis, English worldwide results, eight suggestions maximum. Each first query and its whitespace/case variant passed the frontend location schema. Nine logged provider requests for 18 Django searches, approximately nine credits. Wall times include Django startup effects. These single samples are not latency guarantees.

| Query       | First / repeat ms | Top latitude, longitude | Zone                |
| ----------- | ----------------- | ----------------------- | ------------------- |
| Chicago     | 5657 / 4          | 41.87556, -87.62442     | America/Chicago     |
| Dallas      | 1866 / 6          | 32.77627, -96.79686     | America/Chicago     |
| New York    | 1175 / 6          | 40.71273, -74.00602     | America/New_York    |
| Los Angeles | 4191 / 7          | 34.05369, -118.24277    | America/Los_Angeles |
| Springfield | 1223 / 3          | 37.20817, -93.29227     | America/Chicago     |
| London      | 3385 / 6          | 51.50745, -0.12777      | Europe/London       |
| Mumbai      | 1249 / 4          | 19.05500, 72.86920      | Asia/Kolkata        |
| Bengaluru   | 1871 / 4          | 12.97679, 77.59008      | Asia/Kolkata        |
| Qzxvnnnnqq  | 1282 / 3          | Empty                   | —                   |

Springfield ranked Missouri first on the worldwide query. The US city filter previously ranked Illinois first. Preserve relevance order and show the region. City centers can change with source data updates. The demo matcher deliberately accepts only recorded coordinates.

## Phase 11C live truck routing

Checked 2026-12-15 against the [Calculate Route v1 reference](https://docs.tomtom.com/routing-api/documentation/tomtom-maps/v1/calculate-route), [pricing](https://docs.tomtom.com/pricing), [QPS limits](https://docs.tomtom.com/platform/documentation/api-best-practices/qps-limits) and [legal page](https://docs.tomtom.com/legal/terms-and-conditions). The commercial and third-party display conditions remain unresolved. The public legal page did not expose the applicable account agreement. Technical rendering on MapLibre does not establish permission to overlay these results on OpenFreeMap. Confirm permitted display, exact attribution, retention and commercial rights before public deployment. Show Routing © TomTom alongside existing map notices. The plan response uses no-store. No shared routing result cache. Only an opaque expiring trip marker, empty forecast, rate counters and short-lived admission locks use Django cache.

The live adapter uses truck, fastest, traffic, departAt and maxAlternatives=2 with polyline and both distance and travelTime extensions in one request. No turn instructions, cargo-as-gross-weight or assumed dimensions. Validate travel-mode exceptions when provided. Route names were neutral because the compact responses had no reliable road numbers. Cumulative progress is sparse. Preserve route-wide indices in memory for later distance-based interpolation. All timings below use the same departure at 2026-12-15 19:43:52 UTC. Arrivals are December 16 UTC. Distances are provider meters divided by 1,609.344 and rounded for display only.

| Corridor                  | Route | Miles   | Seconds | Arrival UTC | Vertices | Progress records |
| ------------------------- | ----- | ------- | ------- | ----------- | -------- | ---------------- |
| Chicago–Dallas            | A     | 968.10  | 49548   | 09:29:40    | 10779    | 117              |
| Chicago–Dallas            | B     | 949.92  | 50948   | 09:53:00    | 13289    | 167              |
| Chicago–Dallas            | C     | 1078.90 | 53690   | 10:38:42    | 13419    | 100              |
| New York–Washington DC    | A     | 232.26  | 15713   | 00:05:45    | 4615     | 113              |
| New York–Washington DC    | B     | 245.86  | 18105   | 00:45:37    | 5234     | 140              |
| New York–Washington DC    | C     | 294.80  | 19117   | 01:02:29    | 5963     | 122              |
| Los Angeles–San Francisco | A     | 385.91  | 25481   | 02:48:33    | 4971     | 86               |
| Los Angeles–San Francisco | B     | 403.47  | 26972   | 03:13:24    | 7275     | 94               |
| Los Angeles–San Francisco | C     | 442.28  | 28484   | 03:38:36    | 9080     | 109              |

| Corridor                  | Requests | TomTom ms | Normalize ms | Django round trip ms | Decoded provider bytes | Django bytes |
| ------------------------- | -------- | --------- | ------------ | -------------------- | ---------------------- | ------------ |
| Chicago–Dallas            | 1        | 4651.2    | 19.9         | 4752                 | 1671914                | 1560437      |
| New York–Washington DC    | 1        | 2359.3    | 33.5         | 2431                 | 721510                 | 659757       |
| Los Angeles–San Francisco | 1        | 3026.4    | 13.6         | 3093                 | 978018                 | 931710       |

These single observations include transfer and separate normalization timing, excluding JSON decoding from normalization. All nine lines had distinct geometry within their respective trips, endpoints near submitted locations, accurate UTC arithmetic, null weather and no recommendation. All trip and empty heatmap responses passed frontend schemas. No independent road survey or real driving-time verification.

The live Chromium journey used three Geoapify calls and two additional TomTom requests (4875.0 and 6055.4 ms). It verified route selection, endpoints in view, editing and a fresh trip ID with MSW blocked and a local map style. Total TomTom usage was five requests, with no retries. Published allowance is 20,000 monthly and default routing rate is five requests per second. Shared internal limits leave headroom. Confirm the actual account and reset schedule. See [setup and reproduction](../README.md#live-truck-routing).

## Phase 11D weather retrieval

Rechecked 2026-12-15 using the [forecast reference](https://open-meteo.com/en/docs), [usage calculation](https://open-meteo.com/en/pricing), [multi-coordinate maintainer answer](https://github.com/open-meteo/open-meteo/issues/1295) and [free terms](https://open-meteo.com/en/terms). Free API for non-commercial use only. Retain Open-Meteo credit and CC BY 4.0 links and disclose adaptations. No paid key or subscription. HTTP query counts differ from estimated quota units. Single model and four variables over 52 hours cost approximately one unit per coordinate. Conservatively multiply by each started 336-hour block for extended ranges. Exact provider ledger and other traffic on the same IP are unknown.

The adapter uses /v1/forecast with timezone=UTC, timeformat=unixtime, wind_speed_unit=mph, precipitation_unit=inch and explicit start_hour/end_hour. Normalize wind_speed_10m, rain + showers and snowfall without further imperial conversion. Accept metric equivalents using divisors 1.609344, 25.4 and 2.54 respectively. Rain describes large-scale precipitation, showers convective liquid and snowfall new snow depth. Avoid total precipitation and snow water equivalent. Missing, negative or nonfinite readings invalidate the affected observation. Check array lengths, units, response count, order and location IDs where supplied. Nearby model centers are expected. Reject gross coordinate mismatches. When IDs are absent rely on provider order for adjacent cells.

### Live Redis measurements

Independent batches with 52 hours each on disjoint fixture grid points. Each cold batch took one HTTP request and the repeat took zero. All 4,732 hourly samples had complete measurements. Compressed sizes are HTTP body bytes, normalized sizes are serialized in-memory series maps. Normalization includes JSON decoding. Cache read time below is warm, write time cold. These single runs are not guarantees.

| Points / units | Cold ms | Warm ms | Wire bytes | Normalized bytes | Redis read / write ms | Normalize ms |
| -------------- | ------- | ------- | ---------- | ---------------- | --------------------- | ------------ |
| 1              | 772.93  | 0.46    | 519        | 3244             | 0.33 / 0.65           | 0.30         |
| 5              | 662.69  | 2.41    | 1302       | 15617            | 1.92 / 3.45           | 3.02         |
| 10             | 681.42  | 1.77    | 2066       | 31078            | 1.47 / 2.04           | 3.58         |
| 25             | 752.39  | 4.57    | 4596       | 77478            | 3.80 / 3.64           | 4.52         |
| 50             | 892.34  | 6.45    | 8655       | 154802           | 5.64 / 10.16          | 16.68        |

### Live browser journey

Geoapify Chicago to Dallas via TomTom, departure December 16 at 14:00 UTC. The origin showed 5.4 mph. December 17 arrivals at 04:01:07, 04:19:19 and 05:11:55 UTC gave approximately 8.596, 8.536 and 8.321 mph. The first two use precipitation ending 05:00, the last 06:00. All returned zero rain and snow. Nonzero conversion was tested with synthetic samples. Zod and browser checkpoint popups accepted these values. The risk remained unknown. No timeline was requested.

First provider and processing timings summed to 5810.7 ms TomTom + 18.5 ms normalization + 686.5 ms weather = 6515.7 ms. Repeat was 4554.3 + 38.1 + 0.5 = 4592.9 ms. These exclude other Django, transfer and browser overhead. One two-coordinate weather call served six checkpoints. Repeat used two cached series. Total live weather usage including probes was six HTTP requests for approximately 93 units. The three-second target was met in these samples.

### Synthetic scaling checks

Mocked HTTP with a ten-millisecond async delay per batch, real normalization and isolated local memory. No live quota used. Peak concurrency three. All warm calls were served entirely from cache. The synthetic 502-point case exercises the general bulk path. Real heatmap admission is separately capped at 40% of each shared rolling allowance (216/min, 1800/hour, 3600/day), preserving capacity for checkpoints. A 302-point checkpoint run first would defer heatmap requests until the ledger falls below the shared overlay ceiling. No full-grid latency inferred.

| Coordinates | Batches | Cold ms | Warm ms |
| ----------- | ------- | ------- | ------- |
| 110         | 3       | 54.0    | 11.6    |
| 302         | 7       | 98.2    | 30.9    |
| 200         | 4       | 61.9    | 20.7    |
| 502         | 11      | 128.5   | 69.4    |

The Redis integration probe independently exercised simultaneous admission, weighted reservations, priority, hourly/daily denial and cooldown. Forecast caching uses exact coordinates and a retrieval-day key with a coverage check and 900-second TTL. Usage keys must survive eviction and worker restarts for accurate accounting. Future heatmaps must remain separate. See [service interface and commands](../README.md#live-endpoint-weather).

## Phase 11E and 11F

The [integration report](INTEGRATION_REPORT.md) records the verified adaptive corridor, normalized forecast frames, Redis reuse and controlled live provider journey. TomTom retention and third-party basemap permissions are still unresolved. The live corridor diagnostic does not store derived grid or route snapshots.
