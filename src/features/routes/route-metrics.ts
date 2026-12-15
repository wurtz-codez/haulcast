import type { Route } from '@/services/api/contracts'

export function routeMetrics(route: Route) {
  const minutes = Math.round(route.duration_seconds / 60)
  return {
    duration: `${Math.floor(minutes / 60)}h ${minutes % 60}m`,
    distance: `${route.distance_miles.toLocaleString('en-US', { maximumFractionDigits: 1 })} mi`,
  }
}

// Compare with a named eligible alternative in provider order, without ranking routes.
export function comparisonText(winner: Route, other: Route) {
  const miles = (['severe', 'high'] as const)
    .map((level) => {
      const delta =
        winner.summary.miles_by_level[level] -
        other.summary.miles_by_level[level]
      if (Math.abs(delta) < 0.05) return null
      return `${Math.abs(delta).toLocaleString('en-US', { maximumFractionDigits: 1 })} ${delta < 0 ? 'fewer' : 'more'} ${level}-risk miles`
    })
    .find(Boolean)
  const delta = winner.duration_seconds - other.duration_seconds
  const minutes = Math.round(Math.abs(delta) / 60)
  const duration =
    minutes >= 60
      ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
      : `${minutes}m`
  const time = minutes
    ? `${duration} ${delta > 0 ? 'longer' : 'faster'}`
    : 'similar travel time'
  const a = winner.summary.average_risk,
    b = other.summary.average_risk
  const risk =
    miles ??
    (a !== null && b !== null && a.toFixed(2) !== b.toFixed(2)
      ? `average risk ${a.toFixed(2)} vs ${b.toFixed(2)}`
      : 'similar high and severe mileage')
  return `Compared with ${other.name}, ${risk} and ${time}.`
}
