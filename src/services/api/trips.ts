import { useMutation, useQuery } from '@tanstack/react-query'
import { api } from './client'
import type {
  HeatmapResponse,
  Location,
  TripRequest,
  TripResponse,
} from './contracts'

export async function searchLocations(query: string, signal?: AbortSignal) {
  const { data } = await api.get<Location[]>('/locations/search/', {
    params: { q: query },
    signal,
  })
  return data
}

export async function planTrip(request: TripRequest) {
  const { data } = await api.post<TripResponse>('/trips/plan/', request)
  return data
}

export async function getHeatmap(
  tripId: string,
  start = 0,
  end = 48,
  signal?: AbortSignal,
) {
  const { data } = await api.get<HeatmapResponse>(
    `/trips/${encodeURIComponent(tripId)}/heatmap/`,
    {
      params: { start, end },
      signal,
    },
  )
  return data
}

export function useLocations(query: string) {
  return useQuery({
    queryKey: ['locations', query],
    queryFn: ({ signal }) => searchLocations(query, signal),
    enabled: query.length >= 2,
    staleTime: 60_000,
    retry: false,
  })
}

export function usePlanTrip() {
  return useMutation({ mutationFn: planTrip })
}

export function useHeatmap(tripId: string, start = 0, end = 48) {
  return useQuery({
    queryKey: ['heatmap', tripId, start, end],
    queryFn: ({ signal }) => getHeatmap(tripId, start, end, signal),
    enabled: !!tripId,
    retry: false,
  })
}
