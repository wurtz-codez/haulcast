import { RiskLegend } from '@/components/risk/risk-legend'
import { ForecastPanel } from '@/features/forecast/forecast-panel'
import type { PlannedTrip } from '@/features/trips/planned-trip'
import { RouteLayer } from './route-layer'

export default function TripMap({ trip }: { trip: PlannedTrip }) {
  return (
    <>
      <RouteLayer trip={trip} />
      {trip.result.heatmap_available ? (
        <ForecastPanel key={trip.result.trip_id} trip={trip} />
      ) : (
        <div className="bg-surface/95 border-border @container absolute bottom-10 left-1/2 z-10 w-[min(32rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-2xl border px-3 py-2 text-center font-sans text-xs shadow-lg">
          Route risk at checkpoint arrival · Overlay unavailable
          <RiskLegend headingId="map-risk-title" compact />
        </div>
      )}
    </>
  )
}
