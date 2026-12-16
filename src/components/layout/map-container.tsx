import type { Location } from '@/services/api/contracts'
import type { MapRef } from 'react-map-gl/maplibre'
import type { PlannedTrip } from '@/features/trips/planned-trip'
import { lazy, Suspense, memo, useState, useEffect, useRef } from 'react'
import { Layers2 } from 'lucide-react'
import Map, {
  Marker,
  FullscreenControl,
  GeolocateControl,
  NavigationControl,
  ScaleControl,
} from 'react-map-gl/maplibre'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/states/error-state'
import { weatherSourceId } from '@/features/forecast/weather-tiles'

const TripMap = lazy(() => import('@/features/routes/trip-map'))
export const MapContainer = memo(function MapContainer({
  trip,
  preview,
}: {
  trip: PlannedTrip | null
  preview?: (Location | null)[]
}) {
  const [light, setLight] = useState(false)
  const [failed, setFailed] = useState(false)
  const [tilesFailed, setTilesFailed] = useState(false)
  const [locateError, setLocateError] = useState(false)

  const map = useRef<MapRef>(null)
  useEffect(() => {
    if (trip || !map.current || !preview) return
    const points = preview.filter((p) => p !== null)
    if (!points.length) return
    const [a, b = a] = points
    map.current.fitBounds(
      [
        [Math.min(a.lng, b.lng), Math.min(a.lat, b.lat)],
        [Math.max(a.lng, b.lng), Math.max(a.lat, b.lat)],
      ],
      { maxZoom: 10, padding: 50, duration: 0 },
    )
  }, [preview, trip])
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
          ref={map}
          attributionControl={{
            compact: true,
            customAttribution: [
              '<a href="https://openfreemap.org/">OpenFreeMap</a>',
              '<a href="https://openmaptiles.org/">OpenMapTiles</a>',
              '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
              '<a href="https://www.geoapify.com/">Geoapify</a>',
            ],
          }}
          workerUrl={workerUrl}
          initialViewState={{ longitude: 78.96, latitude: 22.6, zoom: 4 }}
          mapStyle={
            light
              ? 'https://tiles.openfreemap.org/styles/positron'
              : 'https://tiles.openfreemap.org/styles/liberty'
          }
          onError={(event) => {
            if ('sourceId' in event && event.sourceId === weatherSourceId)
              return
            const { target } = event
            if (!target?.getStyle()?.layers?.length) setFailed(true)
            else setTilesFailed(true)
          }}
        >
          {!trip &&
            preview?.map(
              (p, i) =>
                p && (
                  <Marker key={i} longitude={p.lng} latitude={p.lat}>
                    <span
                      role="img"
                      aria-label={
                        (i ? 'Destination' : 'Origin') + ' · ' + p.label
                      }
                      className={`grid size-8 place-items-center rounded-full border-2 border-white font-bold text-white shadow-lg ${i ? 'bg-foreground' : 'bg-primary'}`}
                    >
                      {i ? 'B' : 'A'}
                    </span>
                  </Marker>
                ),
            )}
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
