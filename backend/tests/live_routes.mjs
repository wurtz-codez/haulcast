import assert from 'node:assert/strict'
import { createServer } from 'vite'
const base = process.env.HAULCAST_SMOKE_URL || 'http://127.0.0.1:8000'
const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
})
try {
  const { tripResponseSchema, heatmapSchema } = await vite.ssrLoadModule(
    '/src/services/api/schemas.ts',
  )
  const departure = new Date(Date.now() + 7200000)
  departure.setMilliseconds(0)
  console.log('UTC departure', departure.toISOString())
  for (const [a, b, c, d] of [
    [41.8781, -87.6298, 32.7767, -96.797],
    [40.7128, -74.006, 38.9072, -77.0369],
    [34.0522, -118.2437, 37.7749, -122.4194],
  ]) {
    const start = performance.now()
    const res = await fetch(base + '/api/v1/trips/plan/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin: { lat: a, lng: b },
        destination: { lat: c, lng: d },
        departure_time: departure.toISOString(),
        origin_timezone: 'UTC',
        interval_miles: 10,
        load_weight_lbs: 35000,
      }),
    })
    const body = await res.text()
    console.log(
      a,
      res.status,
      Math.round(performance.now() - start),
      Buffer.byteLength(body),
    )
    if (!res.ok) {
      process.exitCode = 1
      continue
    }
    const trip = tripResponseSchema.parse(JSON.parse(body))
    assert.equal(
      trip.recommended_route_id !== null,
      trip.routes.some((r) => r.summary.eligible),
    )
    const weather = process.env.HAULCAST_WEATHER_PROVIDER === 'openmeteo'
    if (weather) assert.ok(trip.forecast_updated_at)
    else assert.equal(trip.forecast_updated_at, null)
    assert.ok(trip.routes.length)
    assert.equal(
      new Set(trip.routes.map((r) => JSON.stringify(r.geometry))).size,
      trip.routes.length,
    )
    for (const r of trip.routes) {
      const pts = r.geometry.coordinates
      assert.ok(pts.length > 100)
      assert.ok(
        Math.abs(pts[0][0] - b) < 0.1 &&
          Math.abs(pts[0][1] - a) < 0.1 &&
          Math.abs(pts.at(-1)[0] - d) < 0.1 &&
          Math.abs(pts.at(-1)[1] - c) < 0.1,
      )
      assert.equal(
        Date.parse(r.arrival_utc),
        departure.getTime() + r.duration_seconds * 1000,
      )
      assert.ok(
        r.checkpoints.every(
          (p) =>
            (weather ? p.weather !== null : p.weather === null) &&
            (weather ? p.risk !== 'unknown' : p.risk === 'unknown'),
        ),
      )
      assert.equal(r.summary.unknown_miles, weather ? 0 : r.distance_miles)
      assert.equal(r.checkpoints.length, Math.ceil(r.distance_miles / 10) + 1)
      let index = 0
      for (const point of r.segments.flatMap((s) => s.geometry.coordinates)) {
        if (point[0] === pts[index]?.[0] && point[1] === pts[index]?.[1])
          index++
      }
      assert.equal(index, pts.length)
      console.log(
        r.name,
        r.distance_miles.toFixed(2),
        r.duration_seconds,
        r.arrival_utc,
        pts.length,
      )
    }
    const heatmap = heatmapSchema.parse(
      await (
        await fetch(base + '/api/v1/trips/' + trip.trip_id + '/heatmap/')
      ).json(),
    )
    assert.deepEqual(heatmap.frames, [])
  }
} finally {
  await vite.close()
}
