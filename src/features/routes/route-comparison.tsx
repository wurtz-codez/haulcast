import { useRef, useEffect } from 'react'
import { Pencil } from 'lucide-react'
import type { TripResponse } from '@/services/api/contracts'
import type { PlannedTrip } from '@/features/trips/planned-trip'
import { Button } from '@/components/ui/button'
import { comparisonText } from './route-metrics'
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
      <p className="text-sm font-semibold [overflow-wrap:anywhere]">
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
  const alternative = result.routes.find(
    (route) => route.summary.eligible && route.id !== recommended?.id,
  )
  return (
    <div
      role="status"
      className="bg-primary/5 border-primary/20 space-y-1 rounded-lg border p-3 text-xs leading-4"
    >
      <p className="font-semibold">
        {recommended
          ? 'Recommended · ' + recommended.name
          : 'No recommendation available'}
      </p>
      {recommended && alternative && !result.runner_up_route_id ? (
        <>
          <p>{comparisonText(recommended, alternative)}</p>
          <details>
            <summary className="cursor-pointer font-medium text-teal-800">
              Why this route?
            </summary>
            <p>{result.explanation}</p>
          </details>
        </>
      ) : (
        <p>{result.explanation}</p>
      )}
      {result.routes.length < 3 && (
        <p>The provider returned fewer than three routes for this trip.</p>
      )}
      {result.warnings.map((message) => (
        <p key={message}>
          {message.startsWith('Weather by Open-Meteo') ? (
            <>
              Weather by{' '}
              <a className="underline" href="https://open-meteo.com/">
                Open-Meteo
              </a>{' '}
              ·{' '}
              <a
                className="underline"
                href="https://creativecommons.org/licenses/by/4.0/"
              >
                CC BY 4.0
              </a>{' '}
              · Hourly values adapted for arrival times.
            </>
          ) : (
            message
          )}
        </p>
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
  const recommended = result.routes.find(
    (route) =>
      route.id === result.recommended_route_id && route.summary.eligible,
  )
  const ordered = recommended
    ? [recommended, ...result.routes.filter((route) => route !== recommended)]
    : result.routes
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [result.trip_id])
  return (
    <section className="space-y-3 [overflow-wrap:anywhere]">
      <div className="bg-background sticky top-0 z-10 flex items-center justify-between pb-1 md:-top-5 md:-mt-5 md:pt-5">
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
      {ordered.map((route) => (
        <RouteCard
          key={route.id}
          route={route}
          destinationZone={trip.destination.zone}
          recommended={route === recommended}
        />
      ))}
    </section>
  )
}
