import { CircleAlert } from 'lucide-react'

type ErrorStateProps = {
  title?: string
  description: string
}

export function ErrorState({
  title = 'Something went wrong',
  description,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="border-risk-severe/30 bg-risk-severe/5 rounded-xl border p-4"
    >
      <div className="flex items-start gap-3">
        <CircleAlert
          size={18}
          className="text-risk-severe mt-0.5 shrink-0"
          aria-hidden="true"
        />
        <div>
          <h2 className="text-foreground text-sm font-semibold">{title}</h2>
          <p className="text-muted-foreground mt-1 text-sm leading-5">
            {description}
          </p>
        </div>
      </div>
    </div>
  )
}
