import { RiskLegend } from '@/components/risk/risk-legend'
import type { ReactNode } from 'react'

export function Sidebar({ children }: { children: ReactNode }) {
  return (
    <section
      aria-labelledby="trip-planner-title"
      className="flex min-h-0 flex-col gap-6"
    >
      <div>
        <p className="mb-2 text-[11px] font-semibold tracking-[0.14em] text-teal-800 uppercase">
          Plan with confidence
        </p>
        <h1
          id="trip-planner-title"
          className="text-foreground text-xl font-semibold tracking-tight"
        >
          Trip planner
        </h1>
        <p className="text-muted-foreground mt-1 text-sm leading-5">
          Check conditions along your route before you go.
        </p>
      </div>

      {children}

      <div className="mt-auto pt-2">
        <RiskLegend headingId="risk-legend-title" />
      </div>
    </section>
  )
}
