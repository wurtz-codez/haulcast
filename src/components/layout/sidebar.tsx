import { useRef, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, Clock3, MapPin, Plus, Route } from 'lucide-react'
import { RiskLegend } from '@/components/risk/risk-legend'
import { Button } from '@/components/ui/button'

export function Sidebar({ idPrefix }: { idPrefix: string }) {
  const [origin, setOrigin] = useState('')
  const [destination, setDestination] = useState('')
  const [message, setMessage] = useState('')
  const originInput = useRef<HTMLInputElement>(null)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage(
      'Route preview is not connected yet. Your trip details are ready for the next phase.',
    )
  }

  function handleNewTrip() {
    setOrigin('')
    setDestination('')
    setMessage('Trip fields cleared.')
    originInput.current?.focus()
  }

  return (
    <section
      aria-labelledby={`${idPrefix}-trip-planner-title`}
      className="flex min-h-0 flex-col gap-6"
    >
      <div>
        <p className="text-primary mb-2 text-[11px] font-semibold tracking-[0.14em] uppercase">
          Plan with confidence
        </p>
        <h1
          id={`${idPrefix}-trip-planner-title`}
          className="text-foreground text-xl font-semibold tracking-tight"
        >
          Trip planner
        </h1>
        <p className="text-muted-foreground mt-1 text-sm leading-5">
          Check conditions along your route before you go.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="border-border bg-surface rounded-xl border p-3 shadow-sm"
      >
        <div className="relative space-y-2.5">
          <span
            className="absolute top-9 left-[17px] h-7 border-l border-dashed border-slate-300"
            aria-hidden="true"
          />
          <label
            htmlFor={`${idPrefix}-origin`}
            className="border-border bg-background focus-within:border-primary flex cursor-text items-center gap-3 rounded-lg border px-3 py-2.5"
          >
            <span className="text-primary flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#e6f4f2]">
              <ArrowUp size={16} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <span className="text-muted-foreground block text-[10px] font-semibold tracking-wider uppercase">
                Starting point
              </span>
              <input
                ref={originInput}
                id={`${idPrefix}-origin`}
                name="origin"
                autoComplete="off"
                value={origin}
                onChange={(event) => setOrigin(event.target.value)}
                placeholder="Add origin"
                required
                className="text-foreground mt-0.5 w-full border-0 bg-transparent p-0 text-sm outline-none placeholder:text-slate-400 focus:outline-none"
              />
            </div>
            <MapPin
              size={16}
              className="ml-auto text-slate-300"
              aria-hidden="true"
            />
          </label>
          <label
            htmlFor={`${idPrefix}-destination`}
            className="border-border bg-background focus-within:border-primary flex cursor-text items-center gap-3 rounded-lg border px-3 py-2.5"
          >
            <span className="bg-muted text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-lg">
              <ArrowDown size={16} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <span className="text-muted-foreground block text-[10px] font-semibold tracking-wider uppercase">
                Destination
              </span>
              <input
                id={`${idPrefix}-destination`}
                name="destination"
                autoComplete="off"
                value={destination}
                onChange={(event) => setDestination(event.target.value)}
                placeholder="Add destination"
                required
                className="text-foreground mt-0.5 w-full border-0 bg-transparent p-0 text-sm outline-none placeholder:text-slate-400 focus:outline-none"
              />
            </div>
            <MapPin
              size={16}
              className="ml-auto text-slate-300"
              aria-hidden="true"
            />
          </label>
        </div>
        <Button type="submit" className="mt-3 w-full">
          <Route size={16} aria-hidden="true" /> Plan route
        </Button>
        <p
          role="status"
          aria-live="polite"
          className="text-muted-foreground mt-2 min-h-4 text-xs leading-4"
        >
          {message}
        </p>
      </form>

      <div className="border-border flex items-center justify-between border-b pb-3">
        <div>
          <h2 className="text-foreground text-sm font-semibold">Trips</h2>
          <p className="text-muted-foreground mt-0.5 text-xs">
            Your routes will appear here
          </p>
        </div>
        <button
          type="button"
          onClick={handleNewTrip}
          aria-label="Start a new trip"
          title="Start a new trip"
          className="border-border text-muted-foreground hover:bg-muted flex size-8 items-center justify-center rounded-lg border transition"
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="bg-muted/70 text-muted-foreground flex items-center gap-3 rounded-lg p-3">
        <Clock3 size={17} aria-hidden="true" />
        <p className="text-xs leading-5">
          No trips yet. Create a route to see travel conditions.
        </p>
      </div>

      <div className="mt-auto pt-2">
        <RiskLegend headingId={`${idPrefix}-risk-legend-title`} />
      </div>
    </section>
  )
}
