import { ForecastPanel } from '@/features/forecast/forecast-panel'
import type { PlannedTrip } from '@/features/trips/planned-trip'
import { RouteLayer } from './route-layer'

export default function TripMap({ trip }: { trip: PlannedTrip }) {
  return (
    <>
      <RouteLayer trip={trip} />
      {trip.result.forecast_updated_at && (
        <ForecastPanel key={trip.result.trip_id} trip={trip} />
      )}
    </>
  )
}
