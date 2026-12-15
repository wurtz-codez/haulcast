import userEvent from '@testing-library/user-event'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { createHandlers } from '@/mocks/handlers'
import { api } from '@/services/api/client'
import { AppLayout } from '@/components/layout/app-layout'
import type { ReactNode } from 'react'
import type { FeatureCollection, LineString, Point } from 'geojson'
import { useRouteSelection } from '@/stores/route-selection'
import TripMap from '@/features/routes/trip-map'
import { RouteLayer } from '@/features/routes/route-layer'
import { RouteComparison } from '@/features/routes/route-comparison'
import { createTrip } from '@/mocks/fixtures/trips'
import { locations } from '@/mocks/fixtures/locations'
import { departureOptions } from './trip-schema'

const map = {
  fitBounds: vi.fn(),
  getMap: () => map,
  getSource: vi.fn(),
  getLayer: vi.fn(() => true),
  getStyle: () => ({ layers: [{ id: 'labels', type: 'symbol' }] }),
  moveLayer: vi.fn(),
  setFeatureState: vi.fn(),
  getCanvas: () => document.createElement('canvas'),
  on: vi.fn(),
  off: vi.fn(),
}
vi.mock('react-map-gl/maplibre', () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  useMap: () => ({ current: map }),
  NavigationControl: () => null,
  GeolocateControl: () => null,
  FullscreenControl: () => null,
  ScaleControl: () => null,
  Marker: ({ children }: { children: ReactNode }) => children,
  Source: ({
    id,
    data,
    children,
  }: {
    id: string
    data: FeatureCollection<LineString | Point>
    children: ReactNode
  }) => (
    <div
      data-testid={id === 'trip-routes' ? 'routes' : id}
      data-geometry={JSON.stringify(
        data.features[1]?.geometry.coordinates.slice(0, 2),
      )}
      data-ids={data.features.map((f) => f.properties?.routeId).join(',')}
    >
      {children}
    </div>
  ),
  Layer: ({ id, filter }: { id: string; filter?: unknown[] }) => (
    <div data-testid={id} data-id={filter?.[2]} />
  ),
}))

const server = setupServer(...createHandlers('', 100))
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  vi.restoreAllMocks()
})
afterAll(() => server.close())

test('selects search results and submits a trip to the mock API', async () => {
  map.getSource.mockReturnValue({})
  const submitRequest = vi.spyOn(api, 'post')
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AppLayout />
    </QueryClientProvider>,
  )
  const origin = await screen.findByLabelText('Starting point')
  const destination = screen.getByLabelText('Destination')
  const submit = screen.getByRole('button', { name: 'Plan route' })

  fireEvent.change(origin, { target: { value: 'Chicago' } })
  fireEvent.click(submit)
  expect(
    await screen.findByText('Select a starting point from the list.'),
  ).toBeVisible()

  fireEvent.change(origin, { target: { value: 'chi' } })
  expect(
    await screen.findByRole('option', { name: 'Chicago, Illinois, US' }),
  ).toBeVisible()
  expect(screen.queryByRole('option', { name: 'Dallas, Texas, US' })).toBeNull()
  fireEvent.keyDown(origin, { key: 'ArrowDown' })
  fireEvent.keyDown(origin, { key: 'Enter' })
  expect(origin).toHaveValue('Chicago, Illinois, US')
  expect(screen.queryByRole('listbox')).toBeNull()
  fireEvent.change(destination, { target: { value: 'chi' } })
  fireEvent.click(
    await screen.findByRole('option', { name: 'Chicago, Illinois, US' }),
  )
  fireEvent.change(screen.getByLabelText('Departure date and time'), {
    target: { value: '2026-12-20T08:00' },
  })
  fireEvent.change(screen.getByLabelText('Cargo weight (lb)'), {
    target: { value: '0' },
  })
  fireEvent.click(submit)
  expect(
    await screen.findByText('Choose a different destination.'),
  ).toBeVisible()

  fireEvent.change(destination, { target: { value: 'dal' } })
  fireEvent.click(
    await screen.findByRole('option', { name: 'Dallas, Texas, US' }),
  )
  expect(destination).toHaveValue('Dallas, Texas, US')
  fireEvent.click(screen.getByRole('radio', { name: '50 mi' }))
  fireEvent.click(submit)
  expect(await screen.findByText(/Finding routes/)).toBeVisible()
  expect(await screen.findByText('3 routes found')).toBeVisible()
  expect(submitRequest).toHaveBeenCalledWith(
    '/trips/plan/',
    {
      origin: { lat: 41.8781, lng: -87.6298 },
      destination: { lat: 32.7767, lng: -96.797 },
      departure_time: '2026-12-20T08:00:00-06:00',
      origin_timezone: 'America/Chicago',
      load_weight_lbs: 0,
      interval_miles: 50,
    },
    { signal: expect.any(AbortSignal) },
  )

  expect(await screen.findByTestId('corridor-risk')).toBeInTheDocument()
  expect(map.moveLayer).toHaveBeenCalledWith('corridor-risk', 'labels')
  const cellCount = map.setFeatureState.mock.calls.length
  expect(cellCount).toBeGreaterThan(100)
  const sync = map.on.mock.calls.find(([event]) => event === 'sourcedata')![1]
  sync({ sourceId: 'corridor-grid' })
  expect(map.setFeatureState).toHaveBeenCalledTimes(cellCount)
  map.getSource.mockReturnValue({})
  sync({ sourceId: 'corridor-grid' })
  expect(map.setFeatureState).toHaveBeenCalledTimes(cellCount * 2)
  const ids = screen.getByTestId('routes').getAttribute('data-ids')!.split(',')
  expect(ids).toHaveLength(3)
  expect(screen.getByRole('img', { name: /Origin · Chicago/ })).toBeVisible()
  expect(
    screen.getByRole('img', { name: /Destination · Dallas/ }),
  ).toBeVisible()
  const ordered = screen.getAllByRole('button', { name: /Average risk/ })
  expect(ordered[0]).toHaveTextContent('Recommended')
  const cards = ['I-44', 'I-40', 'I-35'].map((name) =>
    ordered.find((card) => card.textContent?.includes(name))!,
  )
  expect(cards).toHaveLength(3)
  expect(cards[0]).toHaveTextContent('I-44 via St. Louis')
  expect(cards[0]).toHaveTextContent('17h 38m')
  expect(cards[0]).toHaveTextContent(/Arrives Dec 21, 1:38 AM CST/)
  const selected = screen.getByTestId('route-selected')
  const winner = cards.findIndex((card) =>
    within(card).queryByText('Recommended'),
  )
  expect(cards[winner]).toHaveAttribute('aria-pressed', 'true')
  expect(selected).toHaveAttribute('data-id', ids[winner])
  const alternative = (winner + 1) % 3
  const labels = screen.getAllByRole('button', { name: /^Select I-/ })
  expect(labels).toHaveLength(3)
  expect(labels[0]).toHaveTextContent('17h 38m')
  expect(labels[0]).toHaveTextContent(/mi$/)
  fireEvent.click(labels[alternative])
  expect(cards[alternative]).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(cards[winner])
  expect(labels[winner]).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(cards[alternative])
  expect(selected).toHaveAttribute('data-id', ids[alternative])
  expect(within(cards[winner]).getByText('Recommended')).toBeVisible()
  const click = map.on.mock.calls.find(([event]) => event === 'click')![2]
  act(() => click({ features: [{ properties: { routeId: ids[winner] } }] }))
  expect(cards[winner]).toHaveAttribute('aria-pressed', 'true')
  expect(cards[alternative]).toHaveAttribute('aria-pressed', 'false')
  expect(map.fitBounds).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Edit Trip' }))
  expect(origin).toHaveValue('Chicago, Illinois, US')
  expect(destination).toHaveValue('Dallas, Texas, US')
  expect(screen.getByRole('radio', { name: '50 mi' })).toBeChecked()

  server.use(...createHandlers('unavailable-routes', 0))
  fireEvent.click(submit)
  expect(await screen.findByText(/No routes available/)).toBeVisible()

  expect(useRouteSelection.getState().selectedRouteId).toBeNull()
  expect(screen.getByText(/Previous map/)).toBeVisible()
  expect(screen.queryByText('Recommended')).toBeNull()

  server.resetHandlers(...createHandlers('server-error', 0))
  fireEvent.click(submit)
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Trip planning is temporarily unavailable.',
  )

  fireEvent.click(
    screen.getByRole('button', { name: 'Swap origin and destination' }),
  )
  expect(origin).toHaveValue('Dallas, Texas, US')
  server.resetHandlers(...createHandlers('', 0))
  fireEvent.click(submit)
  expect(await screen.findByText('3 routes found')).toBeVisible()
  expect(map.fitBounds).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('img', { name: /Origin · Dallas/ })).toBeVisible()
  expect(
    screen.getByRole('button', { name: /Recommended/, pressed: true }),
  ).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Edit Trip' }))
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  expect(screen.queryByTestId('routes')).toBeNull()
  expect(origin).toHaveValue('')
  expect(screen.getByRole('radio', { name: '25 mi' })).toBeChecked()
})

test('detects skipped and repeated times at a daylight saving change', () => {
  expect(departureOptions('2026-03-08T02:30', 'America/Chicago')).toEqual([])
  expect(departureOptions('2026-11-01T01:30', 'America/Chicago')).toEqual([
    '2026-11-01T01:30:00-05:00',
    '2026-11-01T01:30:00-06:00',
  ])
})

test('shows partial and blocked results without inventing a recommendation', () => {
  const [origin, destination] = locations
  const request = {
    origin,
    destination,
    origin_timezone: origin.zone,
    departure_time: '2026-12-20T08:00:00-06:00',
    interval_miles: 50 as const,
    load_weight_lbs: 0,
  }
  const result = createTrip(request, false, false)
  result.routes = result.routes.slice(0, 1)
  result.recommended_route_id = null
  result.explanation = 'No eligible routes.'
  const route = result.routes[0]
  route.summary.eligible = false
  route.summary.exclusion_reasons = ['No Travel conditions']
  render(
    <RouteComparison
      trip={{ origin, destination, request, result }}
      onEdit={vi.fn()}
    />,
  )
  expect(screen.getByText('1 route found')).toBeVisible()
  expect(screen.getByText('No recommendation available')).toBeVisible()
  expect(screen.getByText('No Travel conditions')).toBeVisible()
  expect(screen.getByText('Excluded')).toBeVisible()
  expect(screen.queryByText('Recommended')).toBeNull()
  expect(screen.getByText(route.name)).toBeVisible()
})

test('inspects weather by keyboard and map, clears stale selections and keeps the camera', async () => {
  const [origin, destination] = locations
  const request = {
    origin,
    destination,
    departure_time: '2026-12-20T08:00:00-06:00',
    origin_timezone: origin.zone,
    load_weight_lbs: 35000,
    interval_miles: 10 as const,
  }
  const result = createTrip(request, false, true)
  const route = result.routes.find((r) => r.summary.unknown_miles > 0)!
  const other = result.routes.find((r) => r.id !== route.id)!
  useRouteSelection.getState().selectRoute(route.id)
  map.on.mockClear()
  map.fitBounds.mockClear()
  render(<RouteLayer trip={{ origin, destination, request, result }} />)
  const list = screen.getByRole('combobox', { name: 'Weather checkpoints' })
  expect(within(list).getAllByRole('option')).toHaveLength(
    route.checkpoints.length + 1,
  )
  const popup = () =>
    screen.queryByRole('region', { name: 'Checkpoint weather' })
  const missing = route.checkpoints.findIndex((c) => !c.weather)
  const user = userEvent.setup()
  list.focus()
  await user.selectOptions(list, String(missing))
  expect(popup()).toHaveTextContent('Unknown')
  expect(popup()).toHaveTextContent('Forecast unavailable')
  await user.keyboard('{Escape}')
  expect(list).toHaveFocus()
  expect(popup()).toBeNull()
  const click = map.on.mock.calls.find(([event]) => event === 'click')![2]
  act(() =>
    click({
      features: [
        { properties: { index: 1 } },
        { properties: { routeId: other.id } },
      ],
    }),
  )
  const point = route.checkpoints[1]
  for (const value of [
    'Checkpoint 2',
    '10 mi from origin',
    'ForecastDec 20, 8:00 AM CST',
    'ETADec 20, 8:11 AM CST',
    '35,000 lb',
    point.weather!.wind_mph + ' mph',
    point.weather!.rain_in_hr + ' in/hr',
    point.weather!.snow_in_hr + ' in/hr',
    ...point.reasons,
  ])
    expect(popup()).toHaveTextContent(value)
  fireEvent.pointerDown(document.body)
  expect(popup()).toBeNull()
  fireEvent.change(list, { target: { value: '2' } })
  fireEvent.click(screen.getByLabelText('Close weather'))
  expect(popup()).toBeNull()
  const toggle = screen.getByRole('button', { name: 'Checkpoints' })
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-pressed', 'false')
  expect(list).not.toBeInTheDocument()
  fireEvent.click(toggle)
  fireEvent.change(screen.getByLabelText('Weather checkpoints'), {
    target: { value: '4' },
  })
  fireEvent.click(
    screen.getByRole('button', { name: new RegExp('Select ' + other.name) }),
  )
  expect(popup()).toBeNull()
  expect(screen.getByTestId('weather-points')).toHaveAttribute(
    'data-geometry',
    JSON.stringify([other.checkpoints[1].lng, other.checkpoints[1].lat]),
  )
  expect(map.fitBounds).toHaveBeenCalledTimes(1)
})

test('handles no city matches, a service failure and successful recovery', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AppLayout />
    </QueryClientProvider>,
  )
  const origin = await screen.findByLabelText('Starting point')
  fireEvent.change(origin, { target: { value: 'not a real city' } })
  expect(await screen.findByText('No matching cities.')).toBeVisible()
  server.use(...createHandlers('server-error', 0))
  fireEvent.change(origin, { target: { value: 'spring' } })
  expect(
    await screen.findByText('City search is temporarily unavailable.'),
  ).toBeVisible()
  expect(origin).toHaveValue('spring')
  server.resetHandlers(...createHandlers('', 0))
  fireEvent.change(origin, { target: { value: 'springfield' } })
  expect(await screen.findAllByRole('option')).toHaveLength(2)
  fireEvent.keyDown(origin, { key: 'Escape' })
  expect(screen.queryByRole('listbox')).toBeNull()
})

test('blocks duplicate submissions and aborts a pending plan when the inputs change', async () => {
  server.use(...createHandlers('', 0))
  const submitRequest = vi
    .spyOn(api, 'post')
    .mockImplementation(() => new Promise(() => {}))
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AppLayout />
    </QueryClientProvider>,
  )
  const origin = await screen.findByLabelText('Starting point')
  fireEvent.change(origin, { target: { value: 'chi' } })
  fireEvent.click(await screen.findByRole('option', { name: /Chicago/ }))
  fireEvent.change(screen.getByLabelText('Destination'), {
    target: { value: 'dal' },
  })
  fireEvent.click(await screen.findByRole('option', { name: /Dallas/ }))
  fireEvent.change(screen.getByLabelText('Departure date and time'), {
    target: { value: '2026-12-20T08:00' },
  })
  const load = screen.getByLabelText('Cargo weight (lb)')
  fireEvent.change(load, { target: { value: '25' } })
  const submit = screen.getByRole('button', { name: 'Plan route' })
  fireEvent.click(submit)
  expect(await screen.findByText(/Finding routes/)).toBeVisible()
  expect(submit).toBeDisabled()
  fireEvent.click(submit)
  expect(submitRequest).toHaveBeenCalledTimes(1)
  fireEvent.change(load, { target: { value: '30' } })
  expect(submitRequest.mock.calls[0][2]?.signal?.aborted).toBe(true)
  expect(load).toHaveValue(30)
  expect(
    await screen.findByRole('button', { name: 'Plan route' }),
  ).toBeEnabled()
})

test('keeps checkpoint inspection and the legend available without a grid or weather', async () => {
  const [origin, destination] = locations
  const request = {
    origin,
    destination,
    departure_time: '2026-12-20T08:00:00-06:00',
    origin_timezone: origin.zone,
    load_weight_lbs: 0,
    interval_miles: 25 as const,
  }
  const result = createTrip(request, false, false)
  result.heatmap_available = false
  result.forecast_updated_at = null
  const route = result.routes[0]
  for (const point of route.checkpoints) {
    point.weather = null
    point.risk = 'unknown'
    point.reasons = ['Forecast unavailable.']
  }
  useRouteSelection.getState().selectRoute(route.id)
  render(<TripMap trip={{ request, origin, destination, result }} />)
  expect(screen.queryByLabelText('Forecast hour')).toBeNull()
  expect(screen.getByText('Route risk levels')).toBeInTheDocument()
  await userEvent
    .setup()
    .selectOptions(screen.getByLabelText('Weather checkpoints'), '1')
  expect(screen.getByLabelText('Checkpoint weather')).toHaveTextContent(
    'Forecast unavailable.',
  )
})
