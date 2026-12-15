import { MapPin } from 'lucide-react'

type EmptyStateProps = {
  title: string
  description: string
}

export function EmptyState({ title, description }: EmptyStateProps) {
  return (
    <div className="rounded-2xl border border-white/80 bg-white/95 p-6 text-center shadow-[0_16px_48px_rgba(16,42,67,0.12)] backdrop-blur">
      <span className="text-primary mx-auto mb-3 flex size-11 items-center justify-center rounded-2xl bg-[#e6f4f2]">
        <MapPin size={20} aria-hidden="true" />
      </span>
      <h2 className="text-foreground text-sm font-semibold">{title}</h2>
      <p className="text-muted-foreground mx-auto mt-1 max-w-[250px] text-xs leading-5">
        {description}
      </p>
    </div>
  )
}
