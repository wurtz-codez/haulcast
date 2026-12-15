import { memo, useEffect, useMemo, useRef } from 'react'
import { Layer, Source, useMap } from 'react-map-gl/maplibre'
import type { MapSourceDataEvent, Source as MapSource } from 'maplibre-gl'
import type { HeatmapCell, Risk } from '@/services/api/contracts'
import { riskColor } from '@/features/routes/weather-data'
import { gridPolygons } from './grid'

const sourceId = 'corridor-grid'

function RiskFill({ risks, opacity }: { risks?: Risk[]; opacity: number }) {
  const { current: map } = useMap()
  const previous = useRef<{ source: MapSource; risks?: Risk[] }>(undefined)
  const color = useMemo(() => riskColor(['feature-state', 'risk']), [])
  useEffect(() => {
    if (!map) return
    function sync(event?: MapSourceDataEvent) {
      if (event && event.sourceId !== sourceId) return
      const source = map?.getSource(sourceId)
      if (!map || !source || !map.getLayer('corridor-risk')) return
      // A new basemap replaces custom sources, including their feature state.
      const replaced = previous.current?.source !== source
      if (replaced) {
        const before = map
          .getStyle()
          ?.layers.find(
            (layer) =>
              layer.type === 'symbol' ||
              (layer.type === 'line' &&
                /road|motorway|highway/i.test(layer.id)) ||
              layer.id === 'route-outline',
          )
        if (before) map.getMap().moveLayer('corridor-risk', before.id)
      }
      const last = replaced ? undefined : previous.current?.risks
      if (risks && last !== risks) {
        risks.forEach((risk, id) => {
          if (last?.[id] !== risk)
            map.setFeatureState({ source: sourceId, id }, { risk })
        })
      }
      previous.current = { source, risks }
    }
    sync()
    map.on('sourcedata', sync)
    return () => {
      map.off('sourcedata', sync)
    }
  }, [map, risks])
  return (
    <Layer
      id="corridor-risk"
      type="fill"
      source={sourceId}
      layout={{ visibility: risks ? 'visible' : 'none' }}
      paint={{
        'fill-color': color,
        'fill-antialias': false,
        'fill-opacity': opacity / 100,
      }}
    />
  )
}

export const HeatmapLayer = memo(function HeatmapLayer({
  cells,
  dx,
  dy,
  risks,
  opacity,
}: {
  cells: HeatmapCell[]
  dx?: number
  dy?: number
  risks?: Risk[]
  opacity: number
}) {
  const grid = useMemo(() => gridPolygons(cells, dx, dy), [cells, dx, dy])
  return (
    <Source id={sourceId} type="geojson" data={grid}>
      <RiskFill risks={risks} opacity={opacity} />
    </Source>
  )
})
