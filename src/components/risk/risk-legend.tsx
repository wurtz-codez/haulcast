import { RiskBadge, type RiskLevel } from '@/components/risk/risk-badge'

const levels: RiskLevel[] = [
  'low',
  'moderate',
  'high',
  'severe',
  'no-travel',
  'unknown',
]

export function RiskLegend({
  headingId,
  compact,
}: {
  headingId: string
  compact?: boolean
}) {
  return (
    <section
      aria-labelledby={headingId}
      className={
        compact
          ? 'border-border bg-surface rounded-xl border px-3 py-2'
          : 'border-border bg-surface rounded-xl border p-4'
      }
    >
      <h2
        id={headingId}
        className={
          compact ? 'sr-only' : 'text-foreground text-xs font-semibold'
        }
      >
        Route risk levels
      </h2>
      <ul
        className={
          compact
            ? 'flex flex-wrap justify-center gap-x-3 gap-y-1'
            : 'mt-3 flex flex-wrap gap-2'
        }
      >
        {levels.map((level) => (
          <li key={level}>
            <RiskBadge
              level={level}
              className={
                compact ? 'bg-transparent p-0 [&>span]:size-2.5' : undefined
              }
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
