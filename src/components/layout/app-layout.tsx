import type { Location } from '@/services/api/contracts'
import { lazy, Suspense, useLayoutEffect, useState } from 'react'
import {
  RouteComparison,
  TripSummary,
} from '@/features/routes/route-comparison'
import type { PlannedTrip } from '@/features/trips/planned-trip'
import { LoadingSkeleton } from '@/components/states/loading-skeleton'
import { useForecast } from '@/stores/forecast'
import { useRouteSelection } from '@/stores/route-selection'
import { Header } from './header'
import { MapContainer } from './map-container'
import { MobileBottomSheet } from './mobile-bottom-sheet'
import { Sidebar } from './sidebar'

const TripForm = lazy(() =>
  import('@/features/trips/trip-form').then((m) => ({ default: m.TripForm })),
)

export function AppLayout() {
  const [trip, setTrip] = useState<PlannedTrip | null>(null)
  const [preview, setPreview] = useState<(Location | null)[]>([])
  const [editing, setEditing] = useState(true)
  const comparison = editing ? null : trip

  useLayoutEffect(() => {
    if (editing && trip) document.getElementById('origin')?.focus()
  }, [editing, trip])

  function showTrip(next: PlannedTrip) {
    const { routes, recommended_route_id } = next.result
    const initial =
      routes.find(
        (route) => route.id === recommended_route_id && route.summary.eligible,
      ) ??
      routes.find((route) => route.summary.eligible) ??
      routes[0]
    useRouteSelection.getState().selectRoute(initial?.id ?? null)
    useForecast.getState().reset()
    setTrip(next)
    setEditing(false)
  }

  return (
    <div className="bg-background text-foreground flex h-dvh flex-col overflow-hidden">
      <Header />
      <main tabIndex={-1} id="main" className="relative flex min-h-0 flex-1">
        <MobileBottomSheet comparison={comparison}>
          <div hidden={!!comparison}>
            {trip && (
              <div className="bg-muted mb-4 rounded-lg p-3">
                <p className="mb-1 text-xs font-semibold">
                  Previous map · Replan to update
                </p>
                <TripSummary trip={trip} />
              </div>
            )}
            <Sidebar>
              <Suspense fallback={<LoadingSkeleton />}>
                <TripForm
                  onPreview={setPreview}
                  onPlanned={showTrip}
                  onClear={() => setTrip(null)}
                />
              </Suspense>
            </Sidebar>
          </div>
          {comparison && (
            <RouteComparison
              trip={comparison}
              onEdit={() => setEditing(true)}
            />
          )}
        </MobileBottomSheet>
        <MapContainer
          trip={
            trip &&
            (!editing ||
              (preview[0]?.id === trip.origin.id &&
                preview[1]?.id === trip.destination.id))
              ? trip
              : null
          }
          preview={preview}
        />
      </main>
    </div>
  )
}
