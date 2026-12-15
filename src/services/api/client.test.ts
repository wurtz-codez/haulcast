import { AxiosError, AxiosHeaders } from 'axios'
import { expect, test } from 'vitest'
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
