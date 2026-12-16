import { useEffect } from 'react'
import { Layer, Source, useMap } from 'react-map-gl/maplibre'
import type { ErrorEvent, MapSourceDataEvent } from 'maplibre-gl'

import { weatherSourceId } from './weather-tiles'

export function LiveWeatherLayer({
  url,
  opacity,
  onUnavailable,
}: {
  url: string
  opacity: number
  onUnavailable: (url: string) => void
}) {
  const { current: map } = useMap()
  useEffect(() => {
    if (!map) return
    function onError(event: ErrorEvent) {
      if ('sourceId' in event && event.sourceId === weatherSourceId) {
        onUnavailable(url)
      }
    }
    function onSourceData(event: MapSourceDataEvent) {
      if (event.sourceId !== weatherSourceId || !map) return
      if (event.tile?.state === 'errored' && event.isSourceLoaded) {
        onUnavailable(url)
      }
      const layers = map.getStyle()?.layers
      const index =
        layers?.findIndex((layer) => layer.id === weatherSourceId) ?? -1
      const before =
        layers?.findIndex(
          (layer) =>
            layer.type === 'symbol' ||
            (layer.type === 'line' &&
              /road|motorway|highway/i.test(layer.id)) ||
            layer.id === 'route-outline',
        ) ?? -1
      if (index >= 0 && before >= 0 && index > before && layers) {
        map.getMap().moveLayer(weatherSourceId, layers[before].id)
      }
    }
    map.on('error', onError)
    map.on('sourcedata', onSourceData)
    return () => {
      map.off('error', onError)
      map.off('sourcedata', onSourceData)
    }
  }, [map, onUnavailable, url])

  return (
    <Source
      id={weatherSourceId}
      type="raster"
      tiles={[url]}
      tileSize={256}
      maxzoom={6}
      attribution='© <a href="https://www.weatherapi.com/">WeatherAPI.com</a>'
    >
      <Layer
        id={weatherSourceId}
        type="raster"
        paint={{ 'raster-opacity': opacity / 100, 'raster-fade-duration': 0 }}
      />
    </Source>
  )
}
