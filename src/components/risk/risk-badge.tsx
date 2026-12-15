import { cn } from '@/lib/utils'

export type RiskLevel =
  'low' | 'moderate' | 'high' | 'severe' | 'no-travel' | 'unknown'

const riskStyles: Record<RiskLevel, string> = {
  low: 'bg-risk-low/10 [&>span]:bg-risk-low',
  moderate: 'bg-risk-moderate/15 [&>span]:bg-risk-moderate',
  high: 'bg-risk-high/10 [&>span]:bg-risk-high',
  severe: 'bg-risk-severe/10 [&>span]:bg-risk-severe',
  'no-travel': 'bg-risk-no-travel/10 [&>span]:bg-risk-no-travel',
  unknown: 'bg-risk-unknown/15 [&>span]:bg-risk-unknown',
}

const riskLabels: Record<RiskLevel, string> = {
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
  severe: 'Severe',
  'no-travel': 'No travel',
  unknown: 'Unknown',
}

export function RiskBadge({
  level,
  className,
}: {
  level: RiskLevel
  className?: string
}) {
  return (
    <span
      className={cn(
        'text-foreground inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
        riskStyles[level],
        className,
      )}
    >
      <span className="size-1.5 rounded-full" aria-hidden="true" />
      {riskLabels[level]}
    </span>
  )
}
