import { AxiosError, AxiosHeaders } from 'axios'
import { expect, test, vi } from 'vitest'
import { apiErrorMessage } from './client'

test('reports API details, rate limits and network fallbacks', () => {
  const config = { headers: new AxiosHeaders() }
  const response = {
    data: { detail: 'Invalid request.' },
    status: 400,
    statusText: '',
    headers: {},
    config,
  }
  const fallback = 'Trip planning unavailable.'
  expect(
    apiErrorMessage(
      new AxiosError('', '', config, undefined, response),
      fallback,
    ),
  ).toBe('Invalid request.')
  expect(
    apiErrorMessage(
      new AxiosError('', '', config, undefined, { ...response, status: 429 }),
      fallback,
    ),
  ).toMatch(/Too many requests/)
  expect(apiErrorMessage(new AxiosError('Network error'), fallback)).toBe(
    fallback,
  )
})

test('targets a configurable versioned Django root with a single slash', async () => {
  vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.invalid/api/v1/')
  vi.resetModules()
  try {
    const { api } = await import('./client')
    expect(api.getUri({ url: '/trips/plan/' })).toBe(
      'https://api.example.invalid/api/v1/trips/plan/',
    )
  } finally {
    vi.unstubAllEnvs()
    vi.resetModules()
  }
})

test('shows actionable Django validation and timeout errors', () => {
  const config = { headers: new AxiosHeaders() }
  const error = new AxiosError('', '', config, undefined, {
    config,
    headers: {},
    status: 400,
    statusText: 'Bad Request',
    data: {
      detail: 'Check trip details.',
      fields: {
        departure_time: ['Departure offset must match the origin timezone.'],
      },
    },
  })
  expect(apiErrorMessage(error, 'Failed')).toBe(
    'Departure offset must match the origin timezone.',
  )
  expect(apiErrorMessage(new AxiosError('', 'ECONNABORTED'), 'Failed')).toMatch(
    /timed out/,
  )
})
