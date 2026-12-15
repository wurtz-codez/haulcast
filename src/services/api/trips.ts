import { useEffect, useState, useRef } from 'react'
import {
  useMutation,
  useQueries,
  useQuery,
  queryOptions,
} from '@tanstack/react-query'
import { api } from './client'
import { locationSchema, tripResponseSchema, heatmapSchema } from './schemas'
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
  return locationSchema.array().parse(data)
}

export async function planTrip(request: TripRequest, signal?: AbortSignal) {
  const { data } = await api.post<TripResponse>('/trips/plan/', request, {
    signal,
  })
  return tripResponseSchema.parse(data)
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
  return heatmapSchema.parse(data)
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
  const pending = useRef<AbortController | null>(null)
  const mutation = useMutation({
    mutationFn: (request: TripRequest) => {
      pending.current?.abort()
      pending.current = new AbortController()
      return planTrip(request, pending.current.signal)
    },
  })
  useEffect(() => () => pending.current?.abort(), [])
  return {
    ...mutation,
    reset: () => {
      pending.current?.abort()
      mutation.reset()
    },
  }
}

function sameGrid(a: HeatmapResponse, b: HeatmapResponse) {
  return (
    a.grid_id === b.grid_id &&
    a.latitude_spacing === b.latitude_spacing &&
    a.longitude_spacing === b.longitude_spacing &&
    (a.cells === b.cells ||
      (a.cells.length === b.cells.length &&
        a.cells.every((cell, i) => {
          const other = b.cells[i]
          return (
            cell.id === other.id &&
            cell.lat === other.lat &&
            cell.lng === other.lng
          )
        })))
  )
}

function heatmapOptions(tripId: string, start: number, end: number) {
  return queryOptions({
    queryKey: ['heatmap', tripId, start, end],
    queryFn: async ({ signal, client }) => {
      const batch = await getHeatmap(tripId, start, end, signal)
      if (batch.trip_id !== tripId) throw new Error('Unexpected trip forecast')
      // A batch repeats all cell centers. Share the first grid after verifying order.
      const first = client.getQueryData<HeatmapResponse>([
        'heatmap',
        tripId,
        0,
        6,
      ])
      if (first && start !== 0) {
        if (!sameGrid(first, batch))
          throw new Error('Inconsistent forecast grid')
        batch.cells = first.cells
      }
      return batch
    },
    staleTime: Infinity,
    retry: false,
  })
}

export function useHeatmap(tripId: string, start = 0, end = 48) {
  return useQuery({ ...heatmapOptions(tripId, start, end), enabled: !!tripId })
}

// Seven non-overlapping batches. Keep observers mounted so reversing direction
// can reuse in-flight requests, and cancel them together when the trip changes.
export function useForecastFrames(
  tripId: string,
  hour: number,
  visible: boolean,
) {
  const batch = Math.floor(hour / 7)
  const [settled, setSettled] = useState<number | null>(null)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(batch), 80)
    return () => clearTimeout(timer)
  }, [batch])
  const queries = useQueries({
    queries: Array.from({ length: 7 }, (_, index) => ({
      ...heatmapOptions(tripId, index * 7, index * 7 + 6),
      enabled:
        visible &&
        settled !== null &&
        (index === 0 || Math.abs(index - settled) <= 1),
    })),
  })
  const first = queries[0]
  const current = queries[batch]
  const failed = first.isError ? first : current
  const grid = first.data
  const frame = current.data?.frames.find((f) => f.hour === hour)
  const aligned =
    grid?.trip_id === tripId &&
    current.data?.trip_id === tripId &&
    sameGrid(grid, current.data)
  return {
    grid,
    frame:
      aligned &&
      frame?.risks.length === grid.cells.length &&
      frame.risks.some((r) => r !== 'unknown')
        ? frame
        : undefined,
    loading: first.isPending || current.isPending,
    error: failed.error,
    retry: failed.refetch,
  }
}
