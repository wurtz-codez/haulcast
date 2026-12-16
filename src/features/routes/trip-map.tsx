import { useQuery } from '@tanstack/react-query'
import { api } from '@/services/api/client'
import { RiskLegend } from '@/components/risk/risk-legend'
import { ForecastPanel } from '@/features/forecast/forecast-panel'
import type { PlannedTrip } from '@/features/trips/planned-trip'
import { RouteLayer } from './route-layer'

function RoutingCredit({ trip }: { trip: PlannedTrip }) {
  const id = trip.result.trip_id
  const credit = useQuery({
    queryKey: ['routing-credit', id],
    queryFn: async () => {
      const { data } = await api.get<{ caption: string }>(
        `/trips/${encodeURIComponent(id)}/attribution/`,
      )
      return data.caption
    },
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  })
  return (
    <div className="mt-1 px-1 text-center text-xs leading-4 text-slate-900">
      <a href="https://www.tomtom.com/" className="underline">
        {credit.data || '© TomTom'}
      </a>
      {(trip.result.forecast_updated_at || trip.result.heatmap_available) && (
        <>
          {' '}
          ·{' '}
          <a className="underline" href="https://open-meteo.com/">
            Open-Meteo
          </a>
        </>
      )}
      {credit.isError && (
        <button
          className="ml-1 underline"
          onClick={() => void credit.refetch()}
        >
          Retry credits
        </button>
      )}
    </div>
  )
}

export default function TripMap({ trip }: { trip: PlannedTrip }) {
  const credit = trip.result.routing_provider === 'tomtom' && (
    <RoutingCredit trip={trip} />
  )
  return (
    <>
      <RouteLayer trip={trip} />
      {trip.result.heatmap_available ||
      trip.result.routing_provider === 'tomtom' ? (
        <ForecastPanel key={trip.result.trip_id} trip={trip}>
          {credit}
        </ForecastPanel>
      ) : (
        <div className="bg-surface/95 border-border @container absolute bottom-16 left-1/2 z-10 w-[min(32rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-2xl border px-3 py-2 text-center font-sans text-xs shadow-lg">
          Route risk at checkpoint arrival · Overlay unavailable
          <RiskLegend headingId="map-risk-title" compact />
          {credit}
        </div>
      )}
    </>
  )
}
