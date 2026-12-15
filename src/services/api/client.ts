import axios from 'axios'
import type { ApiErrorBody } from './contracts'

export const apiBaseUrl = (
  import.meta.env.VITE_API_BASE_URL || '/api/v1'
).replace(/\/+$/, '')

export const api = axios.create({ baseURL: apiBaseUrl, timeout: 10000 })

export function apiErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError<ApiErrorBody>(error)) {
    if (error.response?.status === 429)
      return 'Too many requests. Please try again shortly.'
    const detail = error.response?.data?.detail
    return typeof detail === 'string' && detail.trim() ? detail : fallback
  }
  return fallback
}
