import type { Route } from '@/services/api/contracts'

export function routeMetrics(route: Route) {
  const minutes = Math.round(route.duration_seconds / 60)
  return {
    duration: `${Math.floor(minutes / 60)}h ${minutes % 60}m`,
    distance: `${route.distance_miles.toLocaleString('en-US', { maximumFractionDigits: 1 })} mi`,
  }
}
