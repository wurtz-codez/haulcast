import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { createHandlers } from '@/mocks/handlers'
import { api } from '@/services/api/client'
import { TripForm } from './trip-form'
import { departureOptions } from './trip-schema'

const server = setupServer(...createHandlers('', 100))
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  vi.restoreAllMocks()
})
afterAll(() => server.close())

test('selects search results and submits a trip to the mock API', async () => {
  const submitRequest = vi.spyOn(api, 'post')
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TripForm />
    </QueryClientProvider>,
  )
  const origin = screen.getByLabelText('Starting point')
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
  expect(submitRequest).toHaveBeenCalledWith('/trips/plan/', {
    origin: { lat: 41.8781, lng: -87.6298 },
    destination: { lat: 32.7767, lng: -96.797 },
    departure_time: '2026-12-20T08:00:00-06:00',
    origin_timezone: 'America/Chicago',
    load_weight_lbs: 0,
    interval_miles: 50,
  })

  server.use(...createHandlers('unavailable-routes', 0))
  fireEvent.click(submit)
  expect(await screen.findByText(/No routes available/)).toBeVisible()

  server.resetHandlers(...createHandlers('server-error', 0))
  fireEvent.click(submit)
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Trip planning is temporarily unavailable.',
  )

  fireEvent.click(
    screen.getByRole('button', { name: 'Swap origin and destination' }),
  )
  expect(origin).toHaveValue('Dallas, Texas, US')
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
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
