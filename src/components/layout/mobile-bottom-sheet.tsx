import type { PlannedTrip } from '@/features/trips/planned-trip'
import { useRouteSelection } from '@/stores/route-selection'
import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, Route } from 'lucide-react'

type MobileBottomSheetProps = {
  children: ReactNode
  comparison: PlannedTrip | null
}

export function MobileBottomSheet({
  children,
  comparison,
}: MobileBottomSheetProps) {
  const selectedName = useRouteSelection(
    (state) =>
      comparison?.result.routes.find(
        (route) => route.id === state.selectedRouteId,
      )?.name,
  )
  const [expanded, setExpanded] = useState(false)

  return (
    <aside
      aria-label="Trip planning"
      className={`border-border bg-background absolute inset-x-0 bottom-0 z-10 rounded-t-2xl border-t shadow-[0_-10px_35px_rgba(15,23,42,0.12)] transition-[height] duration-300 md:static md:h-auto md:w-[380px] md:shrink-0 md:overflow-y-auto md:rounded-none md:border-t-0 md:border-r md:py-5 md:shadow-none ${expanded ? 'h-[min(72svh,620px)]' : 'h-[88px]'}`}
    >
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        aria-controls="mobile-planner-panel"
        className="flex h-[88px] w-full items-center gap-3 px-4 text-left md:hidden"
      >
        <span className="text-primary flex size-10 items-center justify-center rounded-xl bg-[#e6f4f2]">
          <Route size={19} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-foreground block text-sm font-semibold">
            {comparison ? 'Compare routes' : 'Plan a trip'}
          </span>
          <span className="text-muted-foreground block truncate text-xs">
            {selectedName ?? 'Add origin and destination'}
          </span>
        </span>
        <span className="border-border bg-surface text-muted-foreground flex size-8 items-center justify-center rounded-full border">
          {expanded ? (
            <ChevronDown size={17} aria-hidden="true" />
          ) : (
            <ChevronUp size={17} aria-hidden="true" />
          )}
        </span>
      </button>
      <div
        id="mobile-planner-panel"
        className={`h-[calc(100%-88px)] overflow-y-auto px-4 pb-6 md:block md:h-auto md:overflow-visible md:px-5 md:pb-0 ${expanded ? '' : 'hidden'}`}
      >
        {children}
      </div>
    </aside>
  )
}
