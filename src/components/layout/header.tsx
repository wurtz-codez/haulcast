import { Box } from 'lucide-react'

export function Header() {
  return (
    <header className="border-border bg-surface z-20 flex h-16 shrink-0 items-center justify-between border-b px-4 md:px-6">
      <a
        href="#main"
        className="flex items-center gap-3 rounded-md"
        aria-label="Haulcast home"
      >
        <span className="bg-primary flex size-9 items-center justify-center rounded-xl text-white shadow-sm">
          <Box size={19} strokeWidth={2.4} aria-hidden="true" />
        </span>
        <span className="text-foreground text-[17px] font-semibold tracking-tight">
          haulcast
        </span>
        <span
          className="border-border hidden h-5 border-l sm:block"
          aria-hidden="true"
        />
        <span className="text-muted-foreground hidden text-sm sm:block">
          Route intelligence
        </span>
      </a>

      <div className="flex items-center gap-3">
        <span className="text-muted-foreground hidden text-xs sm:block">
          Workspace preview
        </span>
        <span
          aria-label="Workspace avatar"
          className="text-primary flex size-8 items-center justify-center rounded-full bg-[#e6f4f2] text-[10px] font-bold"
        >
          HC
        </span>
      </div>
    </header>
  )
}
