import type { FeatureCollection, LineString, Point } from 'geojson'
import type { ExpressionSpecification } from 'maplibre-gl'
import type { Checkpoint, Risk, Route } from '@/services/api/contracts'

export function checkpointRisk(point: Checkpoint): Risk {
  return point.weather || point.risk === 'no-travel' ? point.risk : 'unknown'
}

export function riskColor(
  input: ExpressionSpecification = ['get', 'risk'],
): ExpressionSpecification {
  const tokens = getComputedStyle(document.documentElement)
  const color = (level: Risk) =>
    tokens.getPropertyValue(`--color-risk-${level}`).trim()
  return [
    'match',
    input,
    'low',
    color('low'),
    'moderate',
    color('moderate'),
    'high',
    color('high'),
    'severe',
    color('severe'),
    'no-travel',
    color('no-travel'),
    color('unknown'),
  ]
}

export function weatherData(route: Route) {
  const segments: FeatureCollection<LineString> = {
    type: 'FeatureCollection',
    features: route.segments.map(({ geometry, risk }) => ({
      type: 'Feature',
      geometry,
      properties: { risk },
    })),
  }
  const points: FeatureCollection<Point> = {
    type: 'FeatureCollection',
    features: route.checkpoints.map((point, index) => {
      const miles = point.distance_miles
      const clearance = Math.min(miles, route.distance_miles - miles)
      // Thin dense samples at overview zooms and leave room for A/B pins.
      const spacingZoom =
        miles % 100 === 0 ? 3 : miles % 50 === 0 ? 5 : miles % 25 === 0 ? 6 : 7
      const endpointZoom =
        clearance < 15 ? 8 : clearance < 35 ? 7 : clearance < 70 ? 5 : 3
      const minZoom = Math.max(spacingZoom, endpointZoom)
      return {
        type: 'Feature',
        id: index,
        geometry: { type: 'Point', coordinates: [point.lng, point.lat] },
        properties: { index, minZoom, risk: checkpointRisk(point) },
      }
    }),
  }
  return { segments, points }
}
