import { RiskBadge, type RiskLevel } from '@/components/risk/risk-badge'

const levels: RiskLevel[] = [
  'low',
  'moderate',
  'high',
  'severe',
  'no-travel',
  'unknown',
]

export function RiskLegend({ headingId }: { headingId: string }) {
  return (
    <section
      aria-labelledby={headingId}
      className="border-border bg-surface rounded-xl border p-4"
    >
      <h2 id={headingId} className="text-foreground text-xs font-semibold">
        Route risk levels
      </h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {levels.map((level) => (
          <li key={level}>
            <RiskBadge level={level} />
          </li>
        ))}
      </ul>
    </section>
  )
}
