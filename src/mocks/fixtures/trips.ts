import { along, length, lineSliceAlong, lineString } from '@turf/turf'
import type { LineString } from 'geojson'
import type {
  HeatmapCell,
  HeatmapResponse,
  Risk,
  Route,
  RouteSegment,
  TripRequest,
  TripResponse,
} from '@/services/api/contracts'
import corridorRoutes from './chicago-dallas.json'
import { locations } from './locations'
import { assessWeather, forecastAt, riskLevels } from './weather'

const units = { units: 'miles' } as const

function segmentRisk(a: Risk, b: Risk): Risk {
  if (a === 'no-travel' || b === 'no-travel') return 'no-travel'
  if (a === 'unknown' || b === 'unknown') return 'unknown'
  return riskLevels[Math.max(riskLevels.indexOf(a), riskLevels.indexOf(b))]
}

function createRoute(
  index: number,
  request: TripRequest,
  reverse: boolean,
  missing: boolean,
): Route {
  const fixture = corridorRoutes[index]
  const geometry: LineString = {
    type: 'LineString',
    coordinates: reverse
      ? fixture.coordinates.toReversed()
      : fixture.coordinates,
  }
  const distance = length(lineString(geometry.coordinates), units)
  const duration = fixture.duration_seconds
  const departure = Date.parse(request.departure_time)
  const interval = request.interval_miles
  const distances = Array.from(
    { length: Math.ceil(distance / interval) },
    (_, i) => i * interval,
  )
  distances.push(distance)

  const checkpoints = distances.map((miles) => {
    const [lng, lat] = along(geometry, miles, units).geometry.coordinates
    const eta = departure + Math.round((miles / distance) * duration) * 1000
    const weather = forecastAt({ lat, lng }, eta, missing)
    return {
      lat,
      lng,
      distance_miles: miles,
      eta_utc: new Date(eta).toISOString(),
      weather,
      ...assessWeather(weather, request.load_weight_lbs),
    }
  })

  const milesByLevel = {
    low: 0,
    moderate: 0,
    high: 0,
    severe: 0,
    'no-travel': 0,
  }
  let unknownMiles = 0
  const segments = checkpoints.slice(1).map((end, index): RouteSegment => {
    const start = checkpoints[index]
    const miles = end.distance_miles - start.distance_miles
    const risk = segmentRisk(start.risk, end.risk)
    if (risk === 'unknown') unknownMiles += miles
    else milesByLevel[risk] += miles
    return {
      start_index: index,
      end_index: index + 1,
      geometry: lineSliceAlong(
        geometry,
        start.distance_miles,
        end.distance_miles,
        units,
      ).geometry,
      miles,
      risk,
    }
  })
  const exclusionReasons = [
    ...(unknownMiles > 0 ? ['Missing forecast coverage'] : []),
    ...(milesByLevel['no-travel'] > 0 ? ['No Travel conditions'] : []),
  ]

  return {
    id: `route-${index + 1}`,
    name: fixture.name,
    geometry,
    distance_miles: distance,
    duration_seconds: duration,
    arrival_utc: checkpoints.at(-1)!.eta_utc,
    checkpoints,
    segments,
    summary: {
      miles_by_level: milesByLevel,
      unknown_miles: unknownMiles,
      average_risk: unknownMiles
        ? null
        : riskLevels.reduce(
            (sum, level, i) => sum + milesByLevel[level] * (i + 1),
            0,
          ) / distance,
      eligible: exclusionReasons.length === 0,
      exclusion_reasons: exclusionReasons,
    },
  }
}

const ranking = (route: Route) => [
  route.summary.miles_by_level.severe,
  route.summary.miles_by_level.high,
  route.summary.average_risk ?? Infinity,
  route.duration_seconds,
]

export function createTrip(
  request: TripRequest,
  unavailable: boolean,
  missing: boolean,
): TripResponse {
  const chicago = locations[0]
  const dallas = locations[1]
  const matches = (a: TripRequest['origin'], b: TripRequest['origin']) =>
    a.lat === b.lat && a.lng === b.lng
  const forward =
    matches(request.origin, chicago) && matches(request.destination, dallas)
  const reverse =
    matches(request.origin, dallas) && matches(request.destination, chicago)
  // shortcut: fixed Chicago–Dallas corridor only, replace with routing provider in Phase 11
  const routes =
    unavailable || !(forward || reverse)
      ? []
      : corridorRoutes.map((_, i) => createRoute(i, request, reverse, missing))
  const [winner, runnerUp] = routes
    .filter((route) => route.summary.eligible)
    .sort((a, b) => {
      const other = ranking(b)
      return (
        ranking(a)
          .map((value, i) => value - other[i])
          .find((difference) => difference !== 0) ?? 0
      )
    })
  const criteria = [
    'fewer Severe miles',
    'fewer High miles',
    'a lower average risk',
    'a shorter drive',
  ]
  const decidingIndex =
    winner && runnerUp
      ? ranking(winner).findIndex((value, i) => value !== ranking(runnerUp)[i])
      : -1
  const explanation = !routes.length
    ? 'No routes available. The demo corridor connects Chicago and Dallas.'
    : !winner
      ? 'No route qualifies. Check for missing forecasts or No Travel conditions.'
      : !runnerUp
        ? `${winner.name} is the only route with complete coverage and no No Travel miles.`
        : decidingIndex < 0
          ? `${winner.name} ties on risk and duration and appears first in provider order.`
          : `${winner.name} has ${criteria[decidingIndex]} than the next eligible route.`

  return {
    trip_id: crypto.randomUUID(),
    routes,
    heatmap_available: routes.length > 0,
    recommended_route_id: winner?.id ?? null,
    explanation,
    warnings: routes.some(({ summary }) => summary.unknown_miles > 0)
      ? ['Some forecast coverage is missing.']
      : [],
    forecast_updated_at: new Date(
      Math.min(Date.now(), Date.parse(request.departure_time) - 3600000),
    ).toISOString(),
  }
}

// A shared lattice keeps the same cell IDs across routes, directions and batches.
const grids = new WeakMap<TripResponse, HeatmapCell[]>()
function corridorGrid(trip: TripResponse) {
  const cached = grids.get(trip)
  if (cached) return cached
  const cells = new Map<string, HeatmapCell>()
  // About 8.3 miles per cell at this corridor's midpoint. Integer hundredths
  // keep the repeated center coordinates compact in each API batch.
  const dy = 0.12
  const dx = 0.15
  const radius = 20 / (dy * 69)
  for (const route of trip.routes) {
    for (let miles = 0; miles < route.distance_miles + 5; miles += 5) {
      const [lng, lat] = along(
        route.geometry,
        Math.min(miles, route.distance_miles),
        units,
      ).geometry.coordinates
      const x = lng / dx,
        y = lat / dy
      for (let i = Math.ceil(x - radius); i <= x + radius; i++) {
        for (let j = Math.ceil(y - radius); j <= y + radius; j++) {
          if ((i - x) ** 2 + (j - y) ** 2 > radius * radius) continue
          const id = `${i},${j}`
          if (!cells.has(id))
            cells.set(id, { id, lng: (i * 15) / 100, lat: (j * 12) / 100 })
        }
      }
    }
  }
  const grid = Array.from(cells.values())
  grids.set(trip, grid)
  return grid
}

export function createHeatmap(
  trip: TripResponse,
  request: TripRequest,
  missing: boolean,
  start: number,
  end: number,
): HeatmapResponse {
  const cells = corridorGrid(trip)
  return {
    trip_id: trip.trip_id,
    grid_id: `${trip.trip_id}-corridor`,
    cells,
    frames: Array.from({ length: end - start + 1 }, (_, index) => {
      const hour = start + index
      const timestamp = Date.parse(request.departure_time) + hour * 3600000
      return {
        hour,
        forecast_time: new Date(timestamp).toISOString(),
        risks: cells.map((cell) => {
          const weather = forecastAt(cell, timestamp, missing)
          if (!weather || (cell.lat > 40.9 && cell.lng < -90)) return 'unknown'
          // A moving rain front crosses the corridor over the 48-hour window.
          const x = (cell.lng + 97 - hour * 0.18) / 1.45
          const y = (cell.lat - 34 - hour * 0.135) / 1.8
          weather.rain_in_hr = Math.max(
            weather.rain_in_hr,
            1.18 * Math.exp(-(x * x + y * y)),
          )
          return assessWeather(weather, request.load_weight_lbs).risk
        }),
      }
    }),
  }
}
