import { cn } from '@/lib/utils'

export function LoadingSkeleton({ className }: { className?: string }) {
  return (
    <div
      role="status"
      aria-label="Loading"
      className={cn(
        'border-border bg-surface animate-pulse rounded-xl border p-4',
        className,
      )}
    >
      <span className="bg-muted mb-3 block h-3 w-1/3 rounded" />
      <span className="bg-muted mb-2 block h-4 w-2/3 rounded" />
      <span className="bg-muted block h-3 w-1/2 rounded" />
    </div>
  )
}
