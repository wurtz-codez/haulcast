# Haulcast frontend API

The client joins the paths below to `VITE_API_BASE_URL` (default `/api/v1`). Set it to a same-origin path or a full HTTPS API root including the version. A trailing slash is optional on the root. Restart Vite after changing the environment. All endpoints use JSON and trailing slashes. Development defaults to Django via a Vite proxy to `http://127.0.0.1:8000`. Enable MSW explicitly with `VITE_USE_MOCKS=true`. Production always skips mock startup. Vite variables are public, so keep provider credentials on the server. Allow the frontend origin in Django's CORS configuration if the origins differ.

The TypeScript definitions live in [contracts.ts](src/services/api/contracts.ts) and response parsing in [schemas.ts](src/services/api/schemas.ts). Coordinates are WGS84 decimal degrees. GeoJSON positions are ordered longitude, latitude. Every timestamp includes an offset or Z. Return UTC for response instants and use IANA zone names for display.

## Location search

`GET /locations/search/?q=Chicago` takes a trimmed query of 2–100 characters. Return an array, including an empty array for no matches. Each item needs a stable string ID and a display label distinguishing duplicate place names.

```json
[
  {
    "id": "chicago",
    "label": "Chicago, Illinois, US",
    "lat": 41.8781,
    "lng": -87.6298,
    "country": "US",
    "region": "Illinois",
    "zone": "America/Chicago"
  }
]
```

## Trip planning

`POST /trips/plan/` accepts the following body. The departure offset identifies the intended occurrence of a repeated local hour. Cargo weight is a finite nonnegative number in pounds and may be zero. The sample interval is 10, 25 or 50 statute miles.

```json
{
  "origin": { "lat": 41.8781, "lng": -87.6298 },
  "destination": { "lat": 32.7767, "lng": -96.797 },
  "departure_time": "2026-12-20T08:00:00-06:00",
  "origin_timezone": "America/Chicago",
  "load_weight_lbs": 35000,
  "interval_miles": 25
}
```

Return a new immutable trip snapshot with HTTP 200. The client uses the ID as the forecast cache key.

| Object     | Fields and semantics                                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trip       | `trip_id` string, `routes` array, `recommended_route_id` string or null, `explanation` string, `warnings` string array, `forecast_updated_at` timestamp or null                             |
| Route      | `id` unique within the trip, `name` including highways, `geometry` GeoJSON LineString, `distance_miles`, `duration_seconds`, `arrival_utc`, ordered `checkpoints`, `segments` and `summary` |
| Checkpoint | `lat`, `lng`, cumulative `distance_miles`, `eta_utc`, `weather` object or null, `risk`, `reasons` string array. Include both endpoints once.                                                |
| Weather    | `forecast_time` timestamp, `wind_mph`, `rain_in_hr` and `snow_in_hr` in inches per hour for precipitation. Zero is a real observation.                                                      |
| Segment    | Zero-based checkpoint indices `start_index`, `end_index`, road-following LineString `geometry`, segment `miles` and `risk`                                                                  |
| Summary    | `miles_by_level` object with all five known risk keys, separate `unknown_miles`, `average_risk` number from 1 to 5 or null, `eligible` boolean, `exclusion_reasons` string array            |

The server owns low, moderate, high, severe, no-travel and unknown classifications. All zero to three alternatives remain selectable. The optional runner_up_route_id identifies the second eligible route. Show the server explanation for that comparison. Older fixtures retain their comparison in response order.

### Checkpoint and overlay availability

The trip boolean `heatmap_available` controls overlay visibility and fetching independently of checkpoint coverage. Missing flags default to false. Checkpoints remain inspectable even if every forecast is unavailable. Batches must match the trip ID, grid ID, ordered IDs, coordinates and cell spacing.

Live plans sample the road at the selected interval. Wind matches the ETA and forecast_time marks the precipitation hour end. A partial observation can have null weather and a conclusive No Travel reason. forecast_updated_at records the oldest used retrieval. Live heatmap cells and frames are empty unless the server enables approved storage.

## Corridor forecast

`GET /trips/{trip_id}/heatmap/?start=0&end=6` takes inclusive whole hours in the range 0–48, defaulting to the full range. Hour zero is the departure instant. Increment elapsed time in UTC even across daylight-saving changes. The frontend requests seven batches of seven frames.

```json
{
  "trip_id": "trip-1",
  "grid_id": "grid-1",
  "cells": [
    { "id": "a", "lat": 41.88, "lng": -87.6 },
    { "id": "b", "lat": 41.88, "lng": -87.75 }
  ],
  "frames": [
    {
      "hour": 0,
      "forecast_time": "2026-12-20T14:00:00Z",
      "risks": ["low", "unknown"]
    }
  ]
}
```

Each risk array follows stable cell order. Optional latitude_spacing and longitude_spacing give live cell dimensions in degrees, including single-row grids. Recorded fixtures infer pitch from adjacent centers. Entirely unknown or misaligned frames are unavailable.

## Errors

Return a non-2xx status with a human-readable `detail` string and optional `fields` mapping request field names to arrays of messages.

```json
{
  "detail": "Please correct the trip details.",
  "fields": { "load_weight_lbs": ["Cargo weight must be nonnegative."] }
}
```

Use 400 for invalid fields or ranges, 404 for unknown or expired trip snapshots, 429 for rate limits and 503 for temporary provider outages. Clients time out after 10 seconds. Replan expired snapshots. A valid search or trip with no results uses HTTP 200 and an empty array. Keep errors free of secrets and provider internals.

## Routing credits

A live trip may include `routing_provider: "tomtom"`. For that trip request `GET /trips/{trip_id}/attribution/` and render the returned `caption` string as plain text. The server keeps the API key private. Expired IDs return 404, throttling returns 429 and unavailable credits return 503. Keep the fallback credit and retry available.
