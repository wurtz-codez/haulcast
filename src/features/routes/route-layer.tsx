import { useEffect, useMemo, useState } from 'react'
import { along, bbox } from '@turf/turf'
import type { FeatureCollection, LineString } from 'geojson'
import type { MapLayerMouseEvent } from 'maplibre-gl'
import { Layer, Marker, Source, useMap } from 'react-map-gl/maplibre'
import { useRouteSelection } from '@/stores/route-selection'
import type { PlannedTrip } from '@/features/trips/planned-trip'

import { CheckpointLayer } from './checkpoint-layer'
import { WeatherControls } from './weather-controls'
import { routeMetrics } from './route-metrics'

const hitLayer = 'route-hit'
const interactive = ['checkpoints', hitLayer]
const rounded = { 'line-cap': 'round', 'line-join': 'round' } as const

export function RouteLayer({ trip }: { trip: PlannedTrip }) {
  const { current: map } = useMap()
  const selected = useRouteSelection((state) => state.selectedRouteId)
  const select = useRouteSelection((state) => state.selectRoute)
  const active = trip.result.routes.find((route) => route.id === selected)
  const inspect = useRouteSelection((state) => state.selectCheckpoint)
  const [hoveredPoint, setHoveredPoint] = useState<number | null>(null)
  const labels = useMemo(
    () =>
      trip.result.routes.map((route) => {
        const [longitude, latitude] = along(
          route.geometry,
          route.distance_miles / 2,
          { units: 'miles' },
        ).geometry.coordinates
        return { route, longitude, latitude, ...routeMetrics(route) }
      }),
    [trip.result.routes],
  )
  const [offsets, setOffsets] = useState<number[]>([])
  const [hovered, setHovered] = useState<string | null>(null)
  const data = useMemo<FeatureCollection<LineString>>(
    () => ({
      type: 'FeatureCollection',
      features: trip.result.routes.map(({ id, geometry }) => ({
        type: 'Feature',
        geometry,
        properties: { routeId: id },
      })),
    }),
    [trip.result.routes],
  )

  useEffect(() => {
    if (!map || !data.features.length) return
    const [west, south, east, north] = bbox(data)
    const { clientHeight, clientWidth } = map.getMap().getCanvas()
    const narrow = clientWidth < 480
    map.fitBounds([west, south, east, north], {
      padding: {
        top: Math.min(126, clientHeight * 0.22),
        bottom: Math.min(
          (narrow ? 302 : 280) + (trip.result.routing_provider ? 20 : 0),
          clientHeight * 0.5,
        ),
        left: 45,
        right: 70,
      },
      duration: 0,
    })
  }, [map, data, trip.result.routing_provider])

  useEffect(() => {
    if (!map) return
    const native = map.getMap()
    const canvas = native.getCanvas()
    // Resolve collisions in screen space only when the camera settles.
    function arrangeLabels() {
      if (!native.project) return
      const placed: { x: number; y: number }[] = []
      const next = labels.map(({ longitude, latitude }) => {
        const { x, y } = native.project([longitude, latitude])
        const offset =
          [-24, 24, -68, 68].find((dy) =>
            placed.every(
              (p) => Math.abs(x - p.x) > 78 || Math.abs(y + dy - p.y) > 40,
            ),
          ) ?? -24
        placed.push({ x, y: y + offset })
        return offset
      })
      setOffsets((old) => (next.every((dy, i) => old[i] === dy) ? old : next))
    }
    arrangeLabels()
    native.on('moveend', arrangeLabels)
    function click(event: MapLayerMouseEvent) {
      const { index, routeId: id } = event.features?.[0]?.properties ?? {}
      if (typeof index === 'number') return inspect(index)
      if (typeof id === 'string') select(id)
    }
    function hover(event: MapLayerMouseEvent) {
      canvas.style.cursor = 'pointer'
      setHoveredPoint(event.features?.[0]?.properties.index ?? null)
      setHovered(event.features?.[0]?.properties.routeId ?? null)
    }
    function leave() {
      canvas.style.cursor = ''
      setHoveredPoint(null)
      setHovered(null)
    }
    native.on('click', interactive, click)
    native.on('mousemove', interactive, hover)
    native.on('mouseleave', interactive, leave)
    return () => {
      native.off('moveend', arrangeLabels)
      native.off('click', interactive, click)
      native.off('mousemove', interactive, hover)
      native.off('mouseleave', interactive, leave)
      canvas.style.cursor = ''
    }
  }, [map, select, inspect, labels])

  return (
    <>
      <Source id="trip-routes" type="geojson" data={data}>
        <Layer
          id="route-outline"
          type="line"
          layout={rounded}
          paint={{ 'line-color': '#ffffff', 'line-width': 11 }}
        />
        <Layer
          id="route-alternatives"
          type="line"
          layout={rounded}
          paint={{
            'line-color': '#50647a',
            'line-width': 4,
            'line-opacity': 0.95,
          }}
        />
        <Layer
          id="route-hover"
          type="line"
          layout={rounded}
          filter={['==', ['get', 'routeId'], hovered ?? '']}
          paint={{ 'line-color': '#102a43', 'line-width': 9 }}
        />
        <Layer
          id="route-selected"
          type="line"
          layout={rounded}
          filter={['==', ['get', 'routeId'], selected ?? '']}
          paint={{ 'line-color': '#102a43', 'line-width': 9 }}
        />
        <Layer
          id={hitLayer}
          type="line"
          paint={{ 'line-width': 18, 'line-opacity': 0 }}
        />
      </Source>
      {active && (
        <>
          <CheckpointLayer route={active} hovered={hoveredPoint} />
          <WeatherControls route={active} request={trip.request} />
        </>
      )}
      {labels.map(
        ({ route, longitude, latitude, duration, distance }, index) => (
          <Marker
            offset={[0, offsets[index] ?? -24]}
            key={route.id}
            longitude={longitude}
            latitude={latitude}
          >
            <button
              type="button"
              aria-pressed={selected === route.id}
              aria-label={`Select ${route.name}, ${duration} ${distance}`}
              onClick={() => select(route.id)}
              className="bg-surface text-foreground aria-pressed:bg-primary grid cursor-pointer rounded-lg border-2 border-white px-2 py-1 whitespace-nowrap shadow-md aria-pressed:text-white"
            >
              <span className="text-xs leading-3 font-semibold">
                {duration}
              </span>{' '}
              <span className="text-[11px] leading-3">{distance}</span>
            </button>
          </Marker>
        ),
      )}
      {[trip.origin, trip.destination].map((point, i) => (
        <Marker key={point.id} longitude={point.lng} latitude={point.lat}>
          <span
            role="img"
            aria-label={(i ? 'Destination' : 'Origin') + ' · ' + point.label}
            className={`relative grid size-8 place-items-center rounded-full border-2 border-white font-bold text-white shadow-lg ${i ? 'bg-foreground' : 'bg-primary'}`}
          >
            {i ? 'B' : 'A'}
            <span
              aria-hidden="true"
              className={`bg-surface text-foreground absolute max-w-28 truncate rounded-md px-1.5 py-0.5 font-sans text-xs font-semibold shadow-sm ${point.lng > (trip.origin.lng + trip.destination.lng) / 2 ? 'right-8' : 'left-8'}`}
            >
              {point.label.split(',')[0]}
            </span>
          </span>
        </Marker>
      ))}
    </>
  )
}
