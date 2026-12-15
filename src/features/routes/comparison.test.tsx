import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { locations } from '@/mocks/fixtures/locations'
import { createTrip } from '@/mocks/fixtures/trips'
import { tripResponseSchema, heatmapSchema } from '@/services/api/schemas'
import { tripSchema } from '@/features/trips/trip-schema'
import { comparisonText } from './route-metrics'
import { RouteComparison } from './route-comparison'

const [origin, destination] = locations
const form = {
  origin: origin.label,
  destination: destination.label,
  originCity: origin,
  destinationCity: destination,
  departure: '2026-12-20T08:00',
  occurrence: '',
  weight: '0',
  spacing: '10',
}
const request = tripSchema.parse(form)

test.each([
  { weight: '-1' },
  { weight: '' },
  { weight: 'Infinity' },
  { departure: '2026-02-30T09:00' },
  { departure: '2026-03-08T02:20' },
  { originCity: null },
  { destinationCity: null },
  { destinationCity: origin, destination: origin.label },
])('rejects invalid trip input %j', (fields) => {
  expect(tripSchema.safeParse({ ...form, ...fields }).success).toBe(false)
})

test('compares the named alternative and describes tied trips without ranking them', () => {
  const [a, b] = createTrip(request, false, false).routes
  a.summary.miles_by_level.severe = 0
  b.summary.miles_by_level.severe = 0
  a.summary.miles_by_level.high = 5
  b.summary.miles_by_level.high = 180
  a.duration_seconds = b.duration_seconds + 6600
  expect(comparisonText(a, b)).toContain(
    '175 fewer high-risk miles and 1h 50m longer',
  )
  expect(comparisonText(a, { ...a, name: 'Equal' })).toContain(
    'similar travel time',
  )
})

test('shows two excluded routes, no recommendation and their API reasons', () => {
  const result = createTrip(request, false, false)
  result.routes = result.routes.slice(0, 2)
  result.recommended_route_id = null
  result.explanation = 'Both blocked.'
  for (const route of result.routes) {
    route.summary.eligible = false
    route.summary.exclusion_reasons = ['No Travel conditions']
  }
  render(
    <RouteComparison
      trip={{ request, origin, destination, result }}
      onEdit={vi.fn()}
    />,
  )
  expect(screen.getAllByText('No Travel conditions')).toHaveLength(2)
  expect(screen.getByText('No recommendation available')).toBeVisible()
  expect(screen.getByText('Both blocked.')).toBeVisible()
})

test('rejects incomplete geometry and preserves No Travel when observations are absent', () => {
  const result = createTrip(request, false, false)
  const route = result.routes[0]
  Object.assign(route.checkpoints[0], { weather: { wind_mph: 4 }, risk: 'low' })
  Object.assign(route.checkpoints[1], { weather: null, risk: 'no-travel' })
  const parsed = tripResponseSchema.parse(result).routes[0]
  expect(parsed.checkpoints[0].risk).toBe('unknown')
  expect(parsed.checkpoints[1].risk).toBe('no-travel')
  route.geometry.coordinates = []
  expect(tripResponseSchema.safeParse(result).success).toBe(false)
})

test('treats unrecognized forecast ratings as unknown', () => {
  const data = heatmapSchema.parse({
    trip_id: 't',
    grid_id: 'g',
    cells: [{ lat: 1, lng: 2, id: 'c' }],
    frames: [
      { hour: 0, forecast_time: '2026-12-20T14:00:00Z', risks: ['missing'] },
    ],
  })
  expect(data.frames[0].risks).toEqual(['unknown'])
})

test('displays the server comparison with the second-ranked route', () => {
  const result = tripResponseSchema.parse(createTrip(request, false, false))
  result.routes.forEach((r) => {
    r.summary.eligible = true
  })
  result.recommended_route_id = result.routes[0].id
  result.runner_up_route_id = result.routes[2].id
  result.explanation = 'Route A avoids 25 Severe miles compared with Route C.'
  render(
    <RouteComparison
      trip={{ request, origin, destination, result }}
      onEdit={vi.fn()}
    />,
  )
  expect(screen.getByText(result.explanation)).toBeVisible()
  expect(screen.queryByText(/^Compared with/)).toBeNull()
})
