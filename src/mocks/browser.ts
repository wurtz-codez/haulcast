import { setupWorker } from 'msw/browser'
import { createHandlers } from './handlers'

export const worker = setupWorker(
  ...createHandlers(import.meta.env.VITE_MOCK_SCENARIO),
)
