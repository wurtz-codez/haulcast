import { z } from 'zod'
import type { Location, TripRequest } from './contracts'

const coordinates = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
})

const timeZone = z.string().refine((zone) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return zone.length > 0
  } catch {
    return false
  }
}, 'Enter a valid time zone.')

export const locationSchema = coordinates.extend({
  id: z.string().min(1),
  label: z.string().min(1),
  region: z.string(),
  country: z.string().length(2),
  zone: timeZone,
}) satisfies z.ZodType<Location>

export const tripRequestSchema = z
  .object({
    origin: coordinates,
    destination: coordinates,
    departure_time: z.iso.datetime({ offset: true }),
    origin_timezone: timeZone,
    load_weight_lbs: z.number().min(0),
    interval_miles: z.literal([10, 25, 50]),
  })
  .refine(
    ({ origin, destination }) =>
      origin.lat !== destination.lat || origin.lng !== destination.lng,
    {
      path: ['destination'],
      message: 'Choose a different destination.',
    },
  ) satisfies z.ZodType<TripRequest>

const risk = z.enum([
  'low',
  'moderate',
  'high',
  'severe',
  'no-travel',
  'unknown',
])
const instant = z.iso.datetime({ offset: true })
const line = z.object({
  type: z.literal('LineString'),
  coordinates: z.array(z.array(z.number()).min(2)).min(2),
})
const checkpoint = coordinates
  .extend({
    distance_miles: z.number().nonnegative(),
    eta_utc: instant,
    weather: z
      .object({
        forecast_time: instant,
        wind_mph: z.number().nonnegative(),
        rain_in_hr: z.number().nonnegative(),
        snow_in_hr: z.number().nonnegative(),
      })
      .nullable()
      .catch(null),
    risk: risk.catch('unknown'),
    reasons: z.array(z.string()).default([]),
  })
  .transform((point) =>
    point.weather || point.risk === 'no-travel'
      ? point
      : {
          ...point,
          risk: 'unknown' as const,
          reasons: point.reasons.length
            ? point.reasons
            : ['Forecast unavailable'],
        },
  )
const route = z.object({
  id: z.string().min(1),
  name: z.string(),
  geometry: line,
  distance_miles: z.number().positive(),
  duration_seconds: z.number().nonnegative(),
  arrival_utc: instant,
  checkpoints: z.array(checkpoint),
  segments: z.array(
    z.object({
      start_index: z.int().nonnegative(),
      end_index: z.int().nonnegative(),
      geometry: line,
      miles: z.number().nonnegative(),
      risk: risk.catch('unknown'),
    }),
  ),
  summary: z.object({
    miles_by_level: z.record(
      risk.exclude(['unknown']),
      z.number().nonnegative(),
    ),
    unknown_miles: z.number().nonnegative(),
    average_risk: z.number().nullable(),
    eligible: z.boolean(),
    exclusion_reasons: z.array(z.string()).default([]),
  }),
})
export const tripResponseSchema = z.object({
  trip_id: z.string().min(1),
  routing_provider: z.literal('tomtom').optional(),
  routes: z.array(route),
  runner_up_route_id: z.string().optional(),
  recommended_route_id: z.string().nullable().default(null),
  explanation: z.string().default(''),
  warnings: z.array(z.string()).default([]),
  heatmap_available: z.boolean().default(false),
  forecast_updated_at: instant.nullable(),
})
export const heatmapSchema = z.object({
  trip_id: z.string(),
  grid_id: z.string(),
  latitude_spacing: z.number().positive().optional(),
  longitude_spacing: z.number().positive().optional(),
  cells: z.array(coordinates.extend({ id: z.string() })),
  frames: z.array(
    z.object({
      hour: z.int().min(0).max(48),
      forecast_time: instant,
      risks: z.array(risk.catch('unknown')),
    }),
  ),
})
