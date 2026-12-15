import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'
import { createHandlers } from '@/mocks/handlers'
import type { TripRequest } from './contracts'
import { getHeatmap, planTrip, searchLocations } from './trips'

const server = setupServer(...createHandlers('', 0))
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

async function sampleRequest(
  interval_miles: TripRequest['interval_miles'] = 25,
): Promise<TripRequest> {
  const [origin] = await searchLocations('Chicago')
  const [destination] = await searchLocations('Dallas')
  return {
    origin: { lat: origin.lat, lng: origin.lng },
    destination: { lat: destination.lat, lng: destination.lng },
    origin_timezone: origin.zone,
    departure_time: '2026-12-20T08:00:00-06:00',
    load_weight_lbs: 35000,
    interval_miles,
  }
}

test('searches by name and distinguishes cities with the same name', async () => {
  expect(await searchLocations('Springfield')).toEqual([
    expect.objectContaining({ region: 'Illinois', zone: 'America/Chicago' }),
    expect.objectContaining({ region: 'Missouri', zone: 'America/Chicago' }),
  ])
  expect(await searchLocations('unlisted city')).toEqual([])
})

test('plans a trip and returns 49 aligned corridor frames and a requested subset', async () => {
  const request = await sampleRequest()
  const trip = await planTrip(request)
  expect(trip.routes).toHaveLength(3)
  expect(trip.routes.map((route) => route.id)).toContain(
    trip.recommended_route_id,
  )

  const heatmap = await getHeatmap(trip.trip_id)
  expect(heatmap.frames).toHaveLength(49)
  expect(heatmap.cells.length).toBeGreaterThan(100)
  expect(
    heatmap.frames.every(
      (frame) => frame.risks.length === heatmap.cells.length,
    ),
  ).toBe(true)
  expect(heatmap.frames[0].forecast_time).toBe(
    new Date(request.departure_time).toISOString(),
  )
  expect(heatmap.frames[48].hour).toBe(48)
  const subset = await getHeatmap(trip.trip_id, 3, 5)
  expect(subset.grid_id).toBe(heatmap.grid_id)
  expect(subset.cells).toEqual(heatmap.cells)
  expect(subset.frames).toEqual(heatmap.frames.slice(3, 6))
  await expect(getHeatmap(trip.trip_id, 50, 51)).rejects.toMatchObject({
    response: { status: 400 },
  })
  await expect(getHeatmap('expired')).rejects.toMatchObject({
    response: { status: 404 },
  })
})

test('returns validation, missing forecast, unavailable route and server failure responses', async () => {
  const request = await sampleRequest()
  await expect(
    planTrip({ ...request, load_weight_lbs: -1 }),
  ).rejects.toMatchObject({
    response: {
      status: 400,
      data: { fields: { load_weight_lbs: expect.any(Array) } },
    },
  })

  server.use(...createHandlers('missing-forecasts', 0))
  const partial = await planTrip(request)
  expect(partial.warnings).toContain('Some forecast coverage is missing.')
  const incomplete = partial.routes.filter(
    (route) => route.summary.unknown_miles > 0,
  )
  expect(incomplete.length).toBeGreaterThan(0)
  expect(
    incomplete.every(
      ({ summary }) => !summary.eligible && summary.average_risk === null,
    ),
  ).toBe(true)
  expect((await getHeatmap(partial.trip_id, 0, 0)).frames[0].risks).toContain(
    'unknown',
  )

  server.resetHandlers(...createHandlers('unavailable-routes', 0))
  expect((await planTrip(request)).routes).toEqual([])

  server.resetHandlers(...createHandlers('server-error', 0))
  await expect(planTrip(request)).rejects.toMatchObject({
    response: { status: 503 },
  })
})
