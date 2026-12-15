import { expect, test } from 'vitest'
import { locations } from '@/mocks/fixtures/locations'
import { createTrip } from '@/mocks/fixtures/trips'
import { checkpointRisk, riskColor, weatherData } from './weather-data'

test.each([10, 25, 50] as const)(
  'preserves road vertices and all %i-mile samples',
  (interval_miles) => {
    const { routes } = createTrip(
      {
        origin: locations[0],
        destination: locations[1],
        departure_time: '2026-12-20T08:00:00-06:00',
        origin_timezone: locations[0].zone,
        load_weight_lbs: 35000,
        interval_miles,
      },
      false,
      true,
    )
    if (interval_miles === 10)
      expect(routes.some((r) => r.checkpoints.length > 100)).toBe(true)
    for (const route of routes) {
      const { points, segments } = weatherData(route)
      expect(points.features.map((f) => f.geometry.coordinates)).toEqual(
        route.checkpoints.map((c) => [c.lng, c.lat]),
      )
      expect(points.features.map((f) => f.properties?.risk)).toEqual(
        route.checkpoints.map((c) => c.risk),
      )
      expect(segments.features.map((f) => f.geometry)).toEqual(
        route.segments.map((s) => s.geometry),
      )
      expect(segments.features.map((f) => f.properties?.risk)).toEqual(
        route.segments.map((s) => s.risk),
      )
    }
    const missing = routes
      .flatMap((r) => r.checkpoints)
      .find((c) => !c.weather)!
    expect(missing).toBeDefined()
    expect(checkpointRisk({ ...missing, risk: 'low' })).toBe('unknown')
  },
)

test('matches all six risk tokens and defaults to unknown', () => {
  const levels = ['low', 'moderate', 'high', 'severe', 'no-travel', 'unknown']
  const style = document.documentElement.style
  for (const level of levels) style.setProperty('--color-risk-' + level, level)
  expect(riskColor()).toEqual([
    'match',
    ['get', 'risk'],
    'low',
    'low',
    'moderate',
    'moderate',
    'high',
    'high',
    'severe',
    'severe',
    'no-travel',
    'no-travel',
    'unknown',
  ])
  for (const level of levels) style.removeProperty('--color-risk-' + level)
})
