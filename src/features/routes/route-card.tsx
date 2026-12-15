import { CheckCircle2, Circle, Clock3 } from 'lucide-react'
import type { Route } from '@/services/api/contracts'
import { useRouteSelection } from '@/stores/route-selection'
import { routeMetrics } from './route-metrics'
import { RiskBreakdown } from './risk-breakdown'

interface Props {
  route: Route
  recommended: boolean
  destinationZone: string
}

export function RouteCard({ route, recommended, destinationZone }: Props) {
  const selected = useRouteSelection(
    (state) => state.selectedRouteId === route.id,
  )
  const select = useRouteSelection((state) => state.selectRoute)
  const { summary } = route
  const { duration, distance } = routeMetrics(route)
  const arrival = new Date(route.arrival_utc).toLocaleString('en-US', {
    timeZone: destinationZone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
  const Indicator = selected ? CheckCircle2 : Circle
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => select(route.id)}
      className="border-border bg-surface hover:border-primary/60 aria-pressed:border-primary aria-pressed:ring-primary w-full cursor-pointer space-y-1.5 rounded-xl border p-3 text-left tabular-nums shadow-sm transition-colors aria-pressed:ring-1"
    >
      <span className="flex items-start justify-between gap-2">
        <span className="text-sm font-semibold">{route.name}</span>
        <Indicator
          className={selected ? 'text-primary' : 'text-muted-foreground'}
          size={18}
          aria-hidden
        />
      </span>
      <span className="flex flex-wrap items-center gap-2 text-xs font-medium">
        {recommended && (
          <span className="bg-primary/10 rounded-md px-2 py-1 text-teal-800">
            Recommended
          </span>
        )}
        {summary.eligible
          ? 'Eligible'
          : summary.unknown_miles === route.distance_miles
            ? route.checkpoints.some((p) => p.weather)
              ? 'Incomplete coverage'
              : 'Weather unavailable'
            : 'Excluded'}
      </span>
      {summary.exclusion_reasons.map((reason) => (
        <span className="block text-xs text-red-800" key={reason}>
          {reason}
        </span>
      ))}
      <span className="flex flex-wrap items-center gap-2 text-sm font-medium tabular-nums">
        <Clock3 size={15} aria-hidden />
        {duration}
        <span className="text-muted-foreground">· {distance}</span>
      </span>
      <span className="text-muted-foreground block text-xs">
        Arrives {arrival}
      </span>
      <span className="border-border block border-t pt-2 text-xs font-medium">
        Average risk ·{' '}
        {summary.average_risk === null
          ? 'Unknown'
          : summary.average_risk.toFixed(2) + ' / 5'}
      </span>
      <RiskBreakdown summary={summary} />
    </button>
  )
}
