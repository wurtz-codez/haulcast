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
    const inset = Math.min(
      115,
      Math.floor(map.getMap().getCanvas().clientHeight / 4),
    )
    map.fitBounds([west, south, east, north], {
      padding: { top: inset, bottom: inset, left: 45, right: 45 },
      duration: 0,
    })
  }, [map, data])

  useEffect(() => {
    if (!map) return
    const native = map.getMap()
    const canvas = native.getCanvas()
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
      native.off('click', interactive, click)
      native.off('mousemove', interactive, hover)
      native.off('mouseleave', interactive, leave)
      canvas.style.cursor = ''
    }
  }, [map, select, inspect])

  return (
    <>
      <Source id="trip-routes" type="geojson" data={data}>
        <Layer
          id="route-outline"
          type="line"
          layout={rounded}
          paint={{ 'line-color': '#ffffff', 'line-width': 8 }}
        />
        <Layer
          id="route-alternatives"
          type="line"
          layout={rounded}
          paint={{
            'line-color': '#64748b',
            'line-width': 4,
            'line-opacity': 0.8,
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
          paint={{ 'line-color': '#102a43', 'line-width': 8 }}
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
      {labels.map(({ route, longitude, latitude, duration, distance }) => (
        <Marker
          offset={[0, -24]}
          key={route.id}
          longitude={longitude}
          latitude={latitude}
        >
          <button
            type="button"
            aria-pressed={selected === route.id}
            aria-label={`Select ${route.name}, ${duration}, ${distance}`}
            onClick={() => select(route.id)}
            className="bg-surface text-foreground aria-pressed:bg-primary grid cursor-pointer rounded-lg border-2 border-white px-2 py-1 whitespace-nowrap shadow-md aria-pressed:text-white"
          >
            <span className="text-xs leading-3 font-semibold">{duration}</span>
            <span className="text-[11px] leading-3">{distance}</span>
          </button>
        </Marker>
      ))}
      {[trip.origin, trip.destination].map((point, i) => (
        <Marker key={point.id} longitude={point.lng} latitude={point.lat}>
          <span
            role="img"
            aria-label={(i ? 'Destination' : 'Origin') + ' · ' + point.label}
            className={`grid size-8 place-items-center rounded-full border-2 border-white font-bold text-white shadow-lg ${i ? 'bg-foreground' : 'bg-primary'}`}
          >
            {i ? 'B' : 'A'}
          </span>
        </Marker>
      ))}
    </>
  )
}
