import type { FeatureCollection, Polygon } from 'geojson'
import type { HeatmapCell } from '@/services/api/contracts'

// The API supplies centers. Adjacent centers define the regular grid's pitch.
function pitch(values: number[]) {
  const sorted = [...new Set(values)].sort((a, b) => a - b)
  return sorted.length > 1 ? sorted[1] - sorted[0] : 0.1
}

export function gridPolygons(
  cells: HeatmapCell[],
  width?: number,
  height?: number,
): FeatureCollection<Polygon> {
  const dx = (width ?? pitch(cells.map((c) => c.lng))) / 2
  const dy = (height ?? pitch(cells.map((c) => c.lat))) / 2
  return {
    type: 'FeatureCollection',
    features: cells.map(({ lng, lat }, id) => ({
      type: 'Feature',
      id,
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [lng - dx, lat - dy],
            [lng + dx, lat - dy],
            [lng + dx, lat + dy],
            [lng - dx, lat + dy],
            [lng - dx, lat - dy],
          ],
        ],
      },
    })),
  }
}
