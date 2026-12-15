import { RiskBadge } from '@/components/risk/risk-badge'
import type { RiskSummary } from '@/services/api/contracts'

const levels = [
  'low',
  'moderate',
  'high',
  'severe',
  'no-travel',
  'unknown',
] as const

export function RiskBreakdown({ summary }: { summary: RiskSummary }) {
  const miles = { ...summary.miles_by_level, unknown: summary.unknown_miles }
  return (
    <span className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs tabular-nums">
      <span
        aria-hidden="true"
        className="bg-muted col-span-2 mb-1 flex h-2 overflow-hidden rounded-full"
      >
        {levels.map((level) => (
          <span
            key={level}
            style={{
              flexGrow: miles[level],
              backgroundImage:
                level === 'unknown'
                  ? 'repeating-linear-gradient(135deg, transparent 0 3px, #ffffff80 3px 5px)'
                  : undefined,
              backgroundColor: `var(--color-risk-${level})`,
            }}
          />
        ))}
      </span>
      {levels.map((level) => (
        <span
          key={level}
          className="flex flex-wrap items-center justify-between gap-x-1"
        >
          <RiskBadge level={level} className="bg-transparent p-0" />
          <span>
            {miles[level].toLocaleString('en-US', { maximumFractionDigits: 1 })}{' '}
            mi
          </span>
        </span>
      ))}
    </span>
  )
}
