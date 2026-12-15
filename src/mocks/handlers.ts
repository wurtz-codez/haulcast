import { delay, http, HttpResponse } from 'msw'
import { z } from 'zod'
import { apiBaseUrl } from '@/services/api/client'
import type {
  ApiErrorBody,
  TripRequest,
  TripResponse,
} from '@/services/api/contracts'
import { tripRequestSchema } from '@/services/api/schemas'
import { locations } from './fixtures/locations'
import { createHeatmap, createTrip } from './fixtures/trips'

const heatmapRange = z
  .object({
    start: z.coerce.number().int().min(0).max(48),
    end: z.coerce.number().int().min(0).max(48),
  })
  .refine(({ start, end }) => start <= end)

function error(
  status: number,
  detail: string,
  fields?: ApiErrorBody['fields'],
) {
  return HttpResponse.json<ApiErrorBody>({ detail, fields }, { status })
}

export function createHandlers(scenario = '', latencyMs = 300) {
  const trips = new Map<string, { trip: TripResponse; request: TripRequest }>()
  const missing = scenario === 'missing-forecasts'
  // Resolve relative URLs in the browser and in the Node integration tests.
  const base = new URL(
    apiBaseUrl + '/',
    globalThis.location?.origin || 'http://localhost',
  ).href

  return [
    http.get(base + 'locations/search/', async ({ request }) => {
      await delay(latencyMs)
      if (scenario === 'server-error')
        return error(503, 'City search is temporarily unavailable.')
      const q =
        new URL(request.url).searchParams.get('q')?.trim().toLowerCase() ?? ''
      if (q.length < 2 || q.length > 100)
        return error(400, 'Enter between 2 and 100 characters.', {
          q: ['Invalid query length.'],
        })
      return HttpResponse.json(
        locations.filter(({ label }) => label.toLowerCase().includes(q)),
      )
    }),
    http.post(base + 'trips/plan/', async ({ request }) => {
      await delay(latencyMs)
      if (scenario === 'server-error')
        return error(503, 'Trip planning is temporarily unavailable.')
      const result = tripRequestSchema.safeParse(
        await request.json().catch(() => null),
      )
      if (!result.success)
        return error(
          400,
          'Please correct the trip details.',
          z.flattenError(result.error).fieldErrors,
        )
      const trip = createTrip(
        result.data,
        scenario === 'unavailable-routes',
        missing,
      )
      if (trip.routes.length) {
        // Keep only recent trips so the development worker stays bounded.
        if (trips.size >= 20) trips.delete(trips.keys().next().value!)
        trips.set(trip.trip_id, { trip, request: result.data })
      }
      return HttpResponse.json(trip)
    }),
    http.get(base + 'trips/:id/heatmap/', async ({ request, params }) => {
      await delay(latencyMs)
      if (scenario === 'server-error')
        return error(503, 'Corridor forecast is temporarily unavailable.')
      const query = new URL(request.url).searchParams
      const result = heatmapRange.safeParse({
        start: query.get('start') ?? '0',
        end: query.get('end') ?? '48',
      })
      if (!result.success)
        return error(400, 'Use whole forecast hours with 0 ≤ start ≤ end ≤ 48.')
      const saved = trips.get(String(params.id))
      if (!saved)
        return error(404, 'Trip unavailable or expired. Plan it again.')
      return HttpResponse.json(
        createHeatmap(
          saved.trip,
          saved.request,
          missing,
          result.data.start,
          result.data.end,
        ),
      )
    }),
  ]
}
