import { useRef, useEffect } from 'react'
import { Pencil } from 'lucide-react'
import type { TripResponse } from '@/services/api/contracts'
import type { PlannedTrip } from '@/features/trips/planned-trip'
import { Button } from '@/components/ui/button'
import { RouteCard } from './route-card'

export function TripSummary({ trip }: { trip: PlannedTrip }) {
  const { origin, destination, request } = trip
  const departure = new Date(request.departure_time).toLocaleString('en-US', {
    timeZone: origin.zone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold">
        {origin.label} → {destination.label}
      </p>
      <p className="text-muted-foreground text-xs">Departs {departure}</p>
      <p className="text-muted-foreground text-xs">
        {request.load_weight_lbs.toLocaleString('en-US')} lb · Samples every{' '}
        {request.interval_miles} mi
      </p>
    </div>
  )
}

export function RecommendationBanner({ result }: { result: TripResponse }) {
  const recommended = result.routes.find(
    (route) =>
      route.id === result.recommended_route_id && route.summary.eligible,
  )
  return (
    <div
      role="status"
      className="bg-muted space-y-1 rounded-lg p-3 text-xs leading-5"
    >
      <p className="font-semibold">
        {recommended
          ? 'Recommended · ' + recommended.name
          : 'No recommendation available'}
      </p>
      <p>{result.explanation}</p>
      {result.routes.length < 3 && (
        <p>The provider returned fewer than three routes for this trip.</p>
      )}
      {result.warnings.map((message) => (
        <p key={message}>{message}</p>
      ))}
    </div>
  )
}

export function RouteComparison({
  trip,
  onEdit,
}: {
  trip: PlannedTrip
  onEdit: () => void
}) {
  const { result } = trip
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [result.trip_id])
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 tabIndex={-1} ref={heading} className="text-lg font-semibold">
          {result.routes.length}{' '}
          {result.routes.length === 1 ? 'route' : 'routes'} found
        </h1>
        <Button size="sm" variant="outline" onClick={onEdit}>
          <Pencil size={14} aria-hidden />
          Edit Trip
        </Button>
      </div>
      <TripSummary trip={trip} />
      <RecommendationBanner result={result} />
      {result.routes.map((route) => (
        <RouteCard
          key={route.id}
          route={route}
          destinationZone={trip.destination.zone}
          recommended={
            route.summary.eligible && route.id === result.recommended_route_id
          }
        />
      ))}
    </section>
  )
}
