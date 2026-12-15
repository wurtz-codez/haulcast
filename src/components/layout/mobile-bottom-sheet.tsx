import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, Route } from 'lucide-react'

type MobileBottomSheetProps = {
  children: ReactNode
}

export function MobileBottomSheet({ children }: MobileBottomSheetProps) {
  const [expanded, setExpanded] = useState(false)

  return (
    <section
      className={`border-border bg-background absolute inset-x-0 bottom-0 z-10 rounded-t-2xl border-t shadow-[0_-10px_35px_rgba(15,23,42,0.12)] transition-[height] duration-300 md:hidden ${expanded ? 'h-[min(72svh,620px)]' : 'h-[88px]'}`}
    >
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        aria-controls="mobile-planner-panel"
        className="flex h-[88px] w-full items-center gap-3 px-4 text-left"
      >
        <span className="text-primary flex size-10 items-center justify-center rounded-xl bg-[#e6f4f2]">
          <Route size={19} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-foreground block text-sm font-semibold">
            Plan a trip
          </span>
          <span className="text-muted-foreground block truncate text-xs">
            Add origin and destination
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
        hidden={!expanded}
        className="h-[calc(100%-88px)] overflow-y-auto px-4 pb-6"
      >
        {children}
      </div>
    </section>
  )
}
