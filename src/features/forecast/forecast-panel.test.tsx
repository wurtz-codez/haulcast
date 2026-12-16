import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, test, vi } from 'vitest'
import { locations } from '@/mocks/fixtures/locations'
import { createTrip } from '@/mocks/fixtures/trips'
import { api } from '@/services/api/client'
import { useForecast } from '@/stores/forecast'
import { useRouteSelection } from '@/stores/route-selection'
import { ForecastPanel } from './forecast-panel'
import { gridPolygons } from './grid'
import { weatherTileUrl } from './weather-tiles'

vi.mock('./live-weather-layer', () => ({
  LiveWeatherLayer: ({ url, opacity }: { url: string; opacity: number }) => (
    <div data-testid="live-tiles" data-url={url} data-opacity={opacity} />
  ),
}))

vi.mock('./heatmap-layer', () => ({
  HeatmapLayer: ({ risks, opacity }: { risks?: string[]; opacity: number }) => (
    <div data-testid="fill" data-opacity={opacity}>
      {risks?.join()}
    </div>
  ),
}))

const [origin, destination] = locations
const request = {
  origin,
  destination,
  departure_time: '2026-12-31T23:30:00-06:00',
  origin_timezone: origin.zone,
  load_weight_lbs: 35000,
  interval_miles: 25 as const,
}
const result = createTrip(request, false, false)
const cells = [
  { id: 'a', lat: 35, lng: -91 },
  { id: 'b', lat: 35, lng: -90.8 },
]
function response(id: string, start: number) {
  return {
    data: {
      trip_id: id,
      grid_id: id,
      cells,
      frames: Array.from({ length: 7 }, (_, i) => ({
        hour: start + i,
        forecast_time: new Date(
          Date.parse(request.departure_time) + (start + i) * 3600000,
        ).toISOString(),
        risks: [(start + i) % 2 ? 'high' : 'low', 'unknown'],
      })),
    },
  }
}
function setup(tripResult = result, tripRequest = request) {
  const client = new QueryClient()
  const view = (id: string) => (
    <QueryClientProvider client={client}>
      <ForecastPanel
        key={id}
        trip={{
          origin,
          destination,
          request: tripRequest,
          result: { ...tripResult, trip_id: id },
        }}
      />
    </QueryClientProvider>
  )
  const { rerender, unmount } = render(view('first'))
  return { switchTrip: () => rerender(view('second')), unmount }
}
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  useForecast.getState().reset()
})
const button = (name: string) => screen.getByRole('button', { name })
const hour = () => screen.getByLabelText('Forecast hour')
const seek = (value: number) => fireEvent.change(hour(), { target: { value } })
const fill = () => screen.getByTestId('fill')

test('scrubs cached ranges, rolls over local midnight and leaves route state unchanged', async () => {
  const get = vi
    .spyOn(api, 'get')
    .mockImplementation(async (_, config) =>
      response('first', (config?.params as { start: number }).start),
    )
  const selection = useRouteSelection.getState()
  setup()
  expect(screen.getByText('Loading forecast…')).toBeVisible()
  await screen.findByTestId('fill')
  expect(get).toHaveBeenCalledTimes(2)
  expect(button('Previous hour')).toBeDisabled()
  fireEvent.click(button('Next hour'))
  expect(screen.getByText('Jan 1, 12:30 AM CST')).toBeVisible()
  expect(fill()).toHaveTextContent('high,unknown')
  fireEvent.change(screen.getByLabelText(/Opacity/), {
    target: { value: '30' },
  })
  expect(fill()).toHaveAttribute('data-opacity', '30')
  fireEvent.click(button('Weather overlay'))
  expect(fill()).toBeEmptyDOMElement()
  fireEvent.click(button('Weather overlay'))
  for (let i = 0; i <= 48; i++) seek(i)
  expect(button('Next hour')).toBeDisabled()
  expect(screen.getByText('Jan 2, 11:30 PM CST')).toBeVisible()
  await waitFor(() => expect(fill()).toHaveTextContent('low,unknown'))
  expect(get).toHaveBeenCalledTimes(4)
  seek(0)
  await new Promise((resolve) => setTimeout(resolve, 110))
  expect(get).toHaveBeenCalledTimes(4)
  expect(useRouteSelection.getState()).toBe(selection)
})

test('pauses, cleans up timers and stops at the final frame', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (_, config) =>
    response('first', (config?.params as { start: number }).start),
  )
  const { unmount } = setup()
  seek(46)
  await waitFor(() => expect(button('Play forecast')).toBeEnabled())
  vi.useFakeTimers()
  fireEvent.click(button('Play forecast'))
  act(() => vi.advanceTimersByTime(900))
  expect(hour()).toHaveValue('47')
  fireEvent.click(button('Pause forecast'))
  act(() => vi.advanceTimersByTime(1800))
  expect(hour()).toHaveValue('47')
  fireEvent.click(button('Play forecast'))
  act(() => vi.advanceTimersByTime(900))
  expect(hour()).toHaveValue('48')
  expect(button('Play forecast')).toBeDisabled()
  seek(46)
  fireEvent.click(button('Play forecast'))
  unmount()
  act(() => vi.advanceTimersByTime(1800))
  expect(useForecast.getState().selectedForecastHour).toBe(46)
})

test('aborts old requests and masks unavailable frames after retry', async () => {
  const signals: AbortSignal[] = []
  const get = vi.spyOn(api, 'get').mockImplementation((url, config) => {
    if (url.includes('first')) {
      signals.push(config?.signal as AbortSignal)
      return new Promise(() => {})
    }
    return Promise.reject(new Error('offline'))
  })
  const { switchTrip } = setup()
  await waitFor(() => expect(signals.length).toBe(2))
  switchTrip()
  expect(signals.every((s) => s.aborted)).toBe(true)
  await screen.findByText('Forecast failed')
  const empty = response('second', 0)
  empty.data.frames[0].risks = ['unknown', 'unknown']
  get.mockResolvedValue(empty)
  fireEvent.click(button('Retry'))
  expect(await screen.findByText('Forecast unavailable')).toBeVisible()
  expect(fill()).toBeEmptyDOMElement()
  expect(button('Play forecast')).toBeDisabled()
})

test('neighboring polygons share edges and stable numeric feature IDs', () => {
  const [a, b] = gridPolygons(cells).features
  expect([a.id, b.id]).toEqual([0, 1])
  expect(a.geometry.coordinates[0][1]).toEqual(b.geometry.coordinates[0][0])
})

test('uses server pitch even for a single cell', () => {
  const [ring] = gridPolygons(cells.slice(0, 1), 0.6, 0.4).features[0].geometry
    .coordinates
  expect(ring[1][0] - ring[0][0]).toBeCloseTo(0.6)
  expect(ring[2][1] - ring[1][1]).toBeCloseTo(0.4)
})

test('live trips can display wind and precipitation without a corridor API request', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-01T00:00:00Z'))
  const get = vi.spyOn(api, 'get')
  setup({ ...result, routing_provider: 'tomtom', heatmap_available: false })
  const layer = () => screen.getByTestId('live-tiles')
  expect(layer()).toHaveAttribute(
    'data-url',
    'https://weathermaps.weatherapi.com/precip/tiles/2027010105/{z}/{x}/{y}.png',
  )
  fireEvent.change(screen.getByLabelText('Overlay layer'), {
    target: { value: 'wind' },
  })
  seek(3)
  expect(layer()).toHaveAttribute(
    'data-url',
    'https://weathermaps.weatherapi.com/wind/tiles/2027010108/{z}/{x}/{y}.png',
  )
  fireEvent.change(screen.getByLabelText('Opacity'), {
    target: { value: '25' },
  })
  expect(layer()).toHaveAttribute('data-opacity', '25')
  seek(48)
  expect(layer()).toHaveAttribute(
    'data-url',
    expect.stringContaining('/2027010305/'),
  )
  fireEvent.click(button('Weather overlay'))
  expect(screen.queryByTestId('live-tiles')).toBeNull()
  expect(get).not.toHaveBeenCalled()
})

test('defaults to the corridor risk heatmap whenever the trip has a grid', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (_, config) =>
    response('first', (config?.params as { start: number }).start),
  )
  setup({ ...result, routing_provider: 'tomtom', heatmap_available: true })
  expect(screen.getByLabelText('Overlay layer')).toHaveValue('risk')
  expect(await screen.findByTestId('fill')).toHaveTextContent('low,unknown')
  expect(screen.queryByTestId('live-tiles')).toBeNull()
})

test('weather tile URLs respect the current hour and provider date limit', () => {
  const now = new Date('2026-12-31T12:30:00Z')
  expect(
    weatherTileUrl('wind', new Date('2026-12-31T11:59:00Z'), now),
  ).toBeUndefined()
  expect(
    weatherTileUrl('wind', new Date('2026-12-31T12:00:00Z'), now),
  ).toContain('/2026123112/')
  expect(
    weatherTileUrl('precip', new Date('2027-01-03T00:00:00Z'), now),
  ).toBeUndefined()
})

test('rejects shifted grid centers even when cell IDs match', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (_, config) => {
    const start = (config?.params as { start: number }).start
    const batch = response('first', start)
    if (start) batch.data.cells = cells.map((p) => ({ ...p, lat: p.lat + 0.1 }))
    return batch
  })
  setup()
  await screen.findByTestId('fill')
  seek(48)
  expect(await screen.findByText('Forecast failed')).toBeVisible()
  expect(fill()).toBeEmptyDOMElement()
})
