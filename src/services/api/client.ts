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
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT')
      return 'The request timed out. Please try again.'
    const detail = error.response?.data?.detail
    const fields = error.response?.data?.fields
    if (error.response?.status === 400 && fields) {
      const message = Object.values(fields)
        .flat()
        .find((value) => typeof value === 'string' && value.trim())
      if (message) return message
    }
    return typeof detail === 'string' && detail.trim() ? detail : fallback
  }
  return fallback
}
