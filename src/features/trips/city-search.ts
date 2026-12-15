import lookupTimeZone from '@photostructure/tz-lookup'
import { z } from 'zod'

const coordinates = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
])
const responseSchema = z.object({
  features: z.array(
    z.object({
      id: z.string().min(1),
      place_name: z.string().min(1),
      center: coordinates,
    }),
  ),
})

export const citySchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  zone: z.string().min(1),
})
export type City = z.infer<typeof citySchema>

export async function searchCities(
  query: string,
  key: string,
  signal: AbortSignal,
) {
  const params = new URLSearchParams({
    key,
    types: 'municipality',
    autocomplete: 'true',
    limit: '6',
  })
  const response = await fetch(
    `https://api.maptiler.com/geocoding/${encodeURIComponent(query)}.json?${params}`,
    { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) },
  )
  if (!response.ok) throw new Error('City search failed')

  const { features } = responseSchema.parse(await response.json())
  return features.map(({ id, place_name, center: [lng, lat] }) => ({
    id,
    label: place_name,
    lng,
    lat,
    zone: lookupTimeZone(lat, lng),
  }))
}
