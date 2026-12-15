import { formatInTimeZone } from 'date-fns-tz'
import { z } from 'zod'

import { locationSchema } from '@/services/api/schemas'
import type { TripRequest } from '@/services/api/contracts'

export function departureOptions(localTime: string, zone: string) {
  if (
    !z.iso.datetime({ local: true, precision: -1 }).safeParse(localTime)
      .success ||
    localTime.endsWith('Z')
  )
    return []

  // Sample offsets on either side of a clock change, then round-trip each candidate.
  const wallTime = Date.parse(localTime + ':00Z')
  const offsets = new Set(
    [-1, 0, 1].map((day) =>
      formatInTimeZone(wallTime + day * 86_400_000, zone, 'xxx'),
    ),
  )
  return [...offsets]
    .map((offset) => localTime + ':00' + offset)
    .filter(
      (timestamp) =>
        formatInTimeZone(timestamp, zone, "yyyy-MM-dd'T'HH:mm") === localTime,
    )
    .sort((a, b) => Date.parse(a) - Date.parse(b))
}

export const tripSchema = z
  .object({
    origin: z.string(),
    destination: z.string(),
    originCity: locationSchema.nullable(),
    destinationCity: locationSchema.nullable(),
    departure: z.string().min(1, 'Enter a departure date and time.'),
    occurrence: z.string(),
    weight: z
      .string()
      .trim()
      .min(1, 'Enter cargo weight in pounds.')
      .pipe(
        z.coerce.number<string>().min(0, 'Cargo weight must be zero or more.'),
      ),
    spacing: z.enum(['10', '25', '50']),
  })
  .refine((values) => values.originCity?.label === values.origin, {
    path: ['origin'],
    message: 'Select a starting point from the list.',
    when: () => true,
  })
  .refine((values) => values.destinationCity?.label === values.destination, {
    path: ['destination'],
    message: 'Select a destination from the list.',
    when: () => true,
  })
  .transform((values, ctx): TripRequest => {
    const { originCity: origin, destinationCity: destination } = values
    if (!origin || !destination) return z.NEVER

    const options = departureOptions(values.departure, origin.zone)
    if (
      origin.id === destination.id ||
      (origin.lat === destination.lat && origin.lng === destination.lng)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['destination'],
        message: 'Choose a different destination.',
      })
    }
    if (options.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['departure'],
        message:
          'Enter a valid local time. This time may be skipped when the clocks change.',
      })
    } else if (options.length > 1 && !options.includes(values.occurrence)) {
      ctx.addIssue({
        code: 'custom',
        path: ['occurrence'],
        message: 'This time occurs twice. Select which departure you mean.',
      })
    }

    return {
      origin: { lat: origin.lat, lng: origin.lng },
      destination: { lat: destination.lat, lng: destination.lng },
      departure_time:
        options.find((option) => option === values.occurrence) ?? options[0]!,
      origin_timezone: origin.zone,
      load_weight_lbs: values.weight,
      interval_miles: { '10': 10, '25': 25, '50': 50 }[
        values.spacing
      ] as TripRequest['interval_miles'],
    }
  })
