import type { PlannedTrip } from '@/features/trips/planned-trip'
import { lazy, Suspense, memo, useState } from 'react'
import { Layers2 } from 'lucide-react'
import Map, {
  FullscreenControl,
  GeolocateControl,
  NavigationControl,
  ScaleControl,
} from 'react-map-gl/maplibre'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/states/error-state'

const TripMap = lazy(() => import('@/features/routes/trip-map'))
export const MapContainer = memo(function MapContainer({
  trip,
}: {
  trip: PlannedTrip | null
}) {
  const [light, setLight] = useState(false)
  const [failed, setFailed] = useState(false)
  const [tilesFailed, setTilesFailed] = useState(false)
  const [locateError, setLocateError] = useState(false)

  return (
    <section
      aria-label="Trip map"
      className="bg-muted relative isolate mb-22 min-w-0 flex-1 md:mb-0"
    >
      {failed ? (
        <div className="grid h-full place-content-center justify-items-center gap-3 p-4">
          <ErrorState
            title="Map unavailable"
            description="Check your connection and make sure WebGL is enabled."
          />
          <Button onClick={() => setFailed(false)}>Retry map</Button>
        </div>
      ) : (
        <Map
          workerUrl={workerUrl}
          initialViewState={{ longitude: 78.96, latitude: 22.6, zoom: 4 }}
          mapStyle={
            light
              ? 'https://tiles.openfreemap.org/styles/positron'
              : 'https://tiles.openfreemap.org/styles/liberty'
          }
          onError={({ target }) => {
            if (!target?.getStyle()?.layers?.length) setFailed(true)
            else setTilesFailed(true)
          }}
        >
          {trip && (
            <Suspense fallback={null}>
              <TripMap trip={trip} />
            </Suspense>
          )}
          <NavigationControl />
          <GeolocateControl
            onError={() => setLocateError(true)}
            onGeolocate={() => setLocateError(false)}
          />
          <FullscreenControl />
          <ScaleControl unit="imperial" />
          <Button
            variant="outline"
            aria-pressed={light}
            onClick={() => setLight(!light)}
            className="aria-pressed:border-primary aria-pressed:text-primary absolute top-4 left-4 z-10"
          >
            <Layers2 size={16} aria-hidden="true" />
            Light map
          </Button>
          {(locateError || tilesFailed) && (
            <div
              role="alert"
              className="bg-surface absolute top-26 left-4 z-30 max-w-[60%] rounded-lg p-3 text-sm shadow"
            >
              {locateError
                ? 'Location unavailable. Check browser permissions.'
                : 'Some map tiles are unavailable.'}
              {!locateError && (
                <button
                  className="block underline"
                  onClick={() => {
                    setTilesFailed(false)
                    setLight(!light)
                  }}
                >
                  Try alternate map
                </button>
              )}
              <button
                className="block underline"
                onClick={() => {
                  setLocateError(false)
                  setTilesFailed(false)
                }}
              >
                Dismiss
              </button>
            </div>
          )}
        </Map>
      )}
    </section>
  )
})
