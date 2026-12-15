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
