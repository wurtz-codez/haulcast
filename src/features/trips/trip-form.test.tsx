import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { TripForm } from './trip-form'
import { departureOptions } from './trip-schema'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

test('validates selected cities and submits a trip with the origin offset', async () => {
  vi.stubEnv('VITE_MAPTILER_API_KEY', 'test-key')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const city = url.includes('/dal.json')
        ? {
            id: 'dallas',
            place_name: 'Dallas, Texas, US',
            center: [-96.797, 32.7767],
          }
        : {
            id: 'chicago',
            place_name: 'Chicago, Illinois, US',
            center: [-87.6298, 41.8781],
          }
      return Response.json({ features: [city] })
    }),
  )
  render(<TripForm />)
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
  expect(
    await screen.findByText(/Trip validated for 2026-12-20T08:00:00-06:00/),
  ).toBeVisible()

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
