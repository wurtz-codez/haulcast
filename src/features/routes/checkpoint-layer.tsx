import { useMemo } from 'react'
import { Layer, Source } from 'react-map-gl/maplibre'
import type { Route } from '@/services/api/contracts'
import { useRouteSelection } from '@/stores/route-selection'
import { riskColor, weatherData } from './weather-data'

export function CheckpointLayer({
  route,
  hovered,
}: {
  route: Route
  hovered: number | null
}) {
  const { segments, points } = useMemo(() => weatherData(route), [route])
  const color = useMemo(() => riskColor(), [])
  const visible = useRouteSelection((s) => s.checkpointsVisible)
  const selected = useRouteSelection((s) => s.selectedCheckpointId)
  return (
    <>
      <Source id="weather-segments" type="geojson" data={segments}>
        <Layer
          id="risk-segments"
          type="line"
          layout={{ 'line-join': 'round', 'line-cap': 'round' }}
          paint={{ 'line-color': color, 'line-width': 6 }}
        />
        <Layer
          id="unknown-coverage"
          type="line"
          filter={['==', ['get', 'risk'], 'unknown']}
          paint={{
            'line-color': '#fff',
            'line-width': 2,
            'line-dasharray': [1, 2],
          }}
        />
      </Source>
      <Source id="weather-points" type="geojson" data={points}>
        <Layer
          id="checkpoints"
          type="circle"
          layout={{ visibility: visible ? 'visible' : 'none' }}
          filter={[
            'all',
            ['>', ['get', 'index'], 0],
            ['<', ['get', 'index'], route.checkpoints.length - 1],
            [
              'any',
              ['==', ['get', 'index'], selected ?? -1],
              ['>=', ['zoom'], ['get', 'minZoom']],
            ],
          ]}
          paint={{
            'circle-color': color,
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['zoom'],
              4,
              4,
              8,
              7,
              12,
              9,
            ],
            'circle-stroke-width': [
              'case',
              ['==', ['id'], selected ?? -1],
              4,
              ['==', ['id'], hovered ?? -1],
              3,
              1.75,
            ],
            'circle-stroke-color': [
              'case',
              ['==', ['id'], selected ?? -1],
              '#102a43',
              ['==', ['id'], hovered ?? -1],
              '#008577',
              '#ffffff',
            ],
          }}
        />
      </Source>
    </>
  )
}
