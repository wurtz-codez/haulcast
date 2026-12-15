import { ForecastPanel } from '@/features/forecast/forecast-panel'
import type { PlannedTrip } from '@/features/trips/planned-trip'
import { RouteLayer } from './route-layer'

export default function TripMap({ trip }: { trip: PlannedTrip }) {
  return (
    <>
      <RouteLayer trip={trip} />
      {trip.result.forecast_updated_at &&
        trip.result.routes.some(
          (r) => r.checkpoints.length > 2 || r.summary.average_risk !== null,
        ) && <ForecastPanel key={trip.result.trip_id} trip={trip} />}
    </>
  )
}
