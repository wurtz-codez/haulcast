// Run from the repository root after npm ci. Django loads only the generated JSON.
import { gzipSync } from 'node:zlib'
import { writeFile } from 'node:fs/promises'
import { createServer } from 'vite'

const server = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
})
try {
  const { locations } = await server.ssrLoadModule(
    '/src/mocks/fixtures/locations.ts',
  )
  const { createTrip, createHeatmap } = await server.ssrLoadModule(
    '/src/mocks/fixtures/trips.ts',
  )
  const departure = '2026-12-20T14:00:00Z'
  const trips = {}
  const grids = {}
  for (const [origin, destination] of [
    locations.slice(0, 2),
    locations.slice(0, 2).reverse(),
  ]) {
    for (const interval_miles of [10, 25, 50]) {
      const request = {
        origin,
        destination,
        interval_miles,
        departure_time: departure,
        origin_timezone: origin.zone,
        load_weight_lbs: 35000,
      }
      const trip = createTrip(request, false, false)
      trips[origin.id + '-' + interval_miles] = {
        routes: trip.routes,
        explanation: trip.explanation,
        recommended_route_id: trip.recommended_route_id,
      }
      grids[origin.id] ??= createHeatmap(trip, request, false, 0, 48)
      delete grids[origin.id].trip_id
      delete grids[origin.id].grid_id
    }
  }
  const fixture = { departure, locations, trips, grids }
  await writeFile(
    new URL('./corridor.json.gz', import.meta.url),
    gzipSync(JSON.stringify(fixture)),
  )
} finally {
  await server.close()
}
