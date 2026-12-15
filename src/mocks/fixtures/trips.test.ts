import { expect, test } from 'vitest'
import { createTrip, createHeatmap } from './trips'
import { locations } from './locations'

test.each([10, 25, 50] as const)(
  'generates coherent routes and %i-mile checkpoints',
  (interval) => {
    const departure = '2026-12-20T08:00:00-06:00'
    const trip = createTrip(
      {
        origin: locations[0],
        destination: locations[1],
        departure_time: departure,
        origin_timezone: 'America/Chicago',
        load_weight_lbs: 35000,
        interval_miles: interval,
      },
      false,
      false,
    )

    expect(
      new Set(trip.routes.map(({ geometry }) => JSON.stringify(geometry))).size,
    ).toBe(3)
    for (const route of trip.routes) {
      const { checkpoints, summary } = route
      expect(route.geometry.coordinates.length).toBeGreaterThan(100)
      expect(checkpoints[0].distance_miles).toBe(0)
      expect(checkpoints.at(-1)?.distance_miles).toBe(route.distance_miles)
      expect(checkpoints.at(-1)?.eta_utc).toBe(route.arrival_utc)
      expect(Date.parse(route.arrival_utc) - Date.parse(departure)).toBe(
        route.duration_seconds * 1000,
      )
      expect(
        checkpoints
          .slice(0, -1)
          .every((point, index) => point.distance_miles === index * interval),
      ).toBe(true)
      expect(
        Object.values(summary.miles_by_level).reduce(
          (a, b) => a + b,
          summary.unknown_miles,
        ),
      ).toBeCloseTo(route.distance_miles)
    }
  },
)

test('shares one grid across routes and produces coherent, repeatable hourly risk', () => {
  const request = {
    origin: locations[0],
    destination: locations[1],
    departure_time: '2026-12-20T08:00:00-06:00',
    origin_timezone: 'America/Chicago',
    load_weight_lbs: 35000,
    interval_miles: 25 as const,
  }
  const trip = createTrip(request, false, false)
  const before = structuredClone(trip)
  const { cells, frames } = createHeatmap(trip, request, false, 0, 48)
  expect(new Set(cells.map((c) => c.id)).size).toBe(cells.length)
  const duplicated = { ...trip, routes: [...trip.routes, ...trip.routes] }
  expect(createHeatmap(duplicated, request, false, 20, 22).frames).toEqual(
    frames.slice(20, 23),
  )
  expect(new Set(frames.flatMap((f) => f.risks))).toEqual(
    new Set(['low', 'moderate', 'high', 'severe', 'no-travel', 'unknown']),
  )
  for (const [hour, frame] of frames.entries()) {
    expect(frame.hour).toBe(hour)
    expect(Date.parse(frame.forecast_time)).toBe(
      Date.parse(request.departure_time) + hour * 3600000,
    )
    if (!hour) continue
    const changes = frame.risks.filter(
      (risk, i) => risk !== frames[hour - 1].risks[i],
    ).length
    expect(changes).toBeGreaterThan(0)
    expect(changes).toBeLessThan(cells.length / 3)
  }
  expect(trip).toEqual(before)
})
