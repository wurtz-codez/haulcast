// Run from the repository root with the development backend listening on port 8000.
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const base = process.env.HAULCAST_SMOKE_URL || 'http://127.0.0.1:8000'
const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
})

async function request(path, options, status = 200) {
  const response = await fetch(base + path, options)
  assert.equal(response.status, status, path)
  console.log(response.status, path)
  return response
}

try {
  const { locationSchema, tripResponseSchema, heatmapSchema } =
    await vite.ssrLoadModule('/src/services/api/schemas.ts')
  const health = await request('/api/v1/health/')
  assert.deepEqual(await health.json(), { status: 'ok' })
  const cities = await request('/api/v1/locations/search/?q=Chicago')
  const [chicago] = locationSchema.array().parse(await cities.json())
  assert.equal(chicago.id, 'chicago')
  const body = {
    origin: { lat: chicago.lat, lng: chicago.lng },
    destination: { lat: 32.7767, lng: -96.797 },
    departure_time: '2026-12-20T08:00:00-06:00',
    origin_timezone: chicago.zone,
    load_weight_lbs: 0,
    interval_miles: 10,
  }
  const planned = await request('/api/v1/trips/plan/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const raw = await planned.json()
  const trip = tripResponseSchema.parse(raw)
  assert.deepEqual(trip, raw)
  assert.equal(trip.routes.length, 3)
  const path = `/api/v1/trips/${trip.trip_id}/heatmap/`
  const full = heatmapSchema.parse(await (await request(path)).json())
  const batch = heatmapSchema.parse(
    await (await request(path + '?start=42&end=48')).json(),
  )
  assert.equal(full.frames.length, 49)
  assert.deepEqual(batch.cells, full.cells)
  assert.deepEqual(batch.frames, full.frames.slice(42))
  await request(path + '?end=49', undefined, 400)
  await request('/api/v1/trips/unknown/heatmap/', undefined, 404)
  await request('/api/v1/trips/plan/', undefined, 405)
  const schema = await request('/api/schema/', {
    headers: { Accept: 'application/json' },
  })
  assert.ok((await schema.json()).paths['/api/v1/trips/plan/'])
  assert.match(await (await request('/api/docs/')).text(), /SwaggerUIBundle/)
  console.log('Frontend Zod contract checks passed.')
} finally {
  await vite.close()
}
