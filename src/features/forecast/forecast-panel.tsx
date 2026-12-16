import { type ReactNode, useEffect } from 'react'
import { ChevronLeft, ChevronRight, CloudSun, Pause, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { RiskLegend } from '@/components/risk/risk-legend'
import type { PlannedTrip } from '@/features/trips/planned-trip'
import axios from 'axios'
import { useForecastFrames } from '@/services/api/trips'
import { useForecast } from '@/stores/forecast'
import { HeatmapLayer } from './heatmap-layer'

export function ForecastPanel({
  trip,
  children,
}: {
  trip: PlannedTrip
  children?: ReactNode
}) {
  const {
    selectedForecastHour: hour,
    heatmapVisible: visible,
    heatmapOpacity: opacity,
    isPlaying,
    setHour,
    togglePlayback,
    toggleOverlay,
    setOpacity,
  } = useForecast()
  const { grid, frame, error, loading, retry } = useForecastFrames(
    trip.result.trip_id,
    hour,
    visible,
  )
  const timestamp = new Date(
    Date.parse(trip.request.departure_time) + hour * 3600000,
  )
  const label = timestamp.toLocaleString('en-US', {
    timeZone: trip.request.origin_timezone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
  const status = error
    ? axios.isAxiosError(error) && error.response?.status === 404
      ? 'Forecast expired. Edit and replan this trip.'
      : 'Forecast failed'
    : loading
      ? 'Loading forecast…'
      : !frame
        ? 'Forecast unavailable'
        : null
  useEffect(() => {
    if (!isPlaying) return
    if (status) {
      if (!loading || error) togglePlayback()
      return
    }
    const timer = setTimeout(() => setHour(hour + 1), 900)
    return () => clearTimeout(timer)
  }, [isPlaying, hour, setHour, status, loading, error, togglePlayback])
  const Icon = isPlaying ? Pause : Play
  return (
    <>
      {grid && (
        <HeatmapLayer
          cells={grid.cells}
          dx={grid.longitude_spacing}
          dy={grid.latitude_spacing}
          risks={visible ? frame?.risks : undefined}
          opacity={opacity}
        />
      )}
      <section
        aria-label="Corridor forecast"
        className="bg-surface/95 text-foreground border-border @container absolute bottom-16 left-1/2 z-10 max-h-[calc(100%-9rem)] w-[min(32rem,calc(100%-1.5rem))] -translate-x-1/2 overflow-y-auto overscroll-contain rounded-2xl border px-3 py-2 font-sans text-xs shadow-lg backdrop-blur-sm"
      >
        <div className="flex items-center justify-between gap-1">
          <Button
            size="sm"
            variant="ghost"
            aria-label="Weather overlay"
            aria-pressed={visible}
            onClick={toggleOverlay}
            className="aria-pressed:bg-primary/10 gap-1 px-2 aria-pressed:text-teal-800 motion-reduce:transition-none"
          >
            <CloudSun size={16} aria-hidden /> Weather
          </Button>
          {visible && (
            <time
              dateTime={timestamp.toISOString()}
              className="text-sm font-semibold tabular-nums"
            >
              {label}
            </time>
          )}
          {!visible && (
            <span className="text-muted-foreground">Overlay off</span>
          )}
        </div>
        {visible && (
          <>
            <div className="my-1 flex flex-wrap items-center justify-between gap-1">
              <div className="flex items-center">
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  aria-label="Previous hour"
                  disabled={hour === 0}
                  onClick={() => setHour(hour - 1)}
                >
                  <ChevronLeft size={19} />
                </Button>
                <Button
                  size="icon"
                  className="size-9 rounded-full motion-reduce:transition-none"
                  aria-label={isPlaying ? 'Pause forecast' : 'Play forecast'}
                  disabled={hour === 48 || (!isPlaying && !!status)}
                  onClick={togglePlayback}
                >
                  <Icon size={16} fill="currentColor" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  aria-label="Next hour"
                  disabled={hour === 48}
                  onClick={() => setHour(hour + 1)}
                >
                  <ChevronRight size={19} />
                </Button>
                <span className="bg-muted rounded-md px-1.5 py-1 text-sm font-bold text-teal-800 tabular-nums">
                  +{hour}h
                </span>
              </div>
              <label className="flex items-center gap-1 text-xs">
                Opacity
                <input
                  type="range"
                  aria-label="Opacity"
                  min="0"
                  max="100"
                  value={opacity}
                  aria-valuetext={opacity + '%'}
                  onChange={(e) => setOpacity(e.target.valueAsNumber)}
                  className="accent-primary h-9 w-[clamp(2.5rem,12vw,6rem)] cursor-pointer"
                />
                <span className="w-8 text-right tabular-nums">{opacity}%</span>
              </label>
            </div>
            <input
              type="range"
              min="0"
              max="48"
              step="1"
              aria-label="Forecast hour"
              value={hour}
              aria-valuetext={`+${hour} hours, ${label}`}
              onChange={(e) => setHour(e.target.valueAsNumber)}
              className="forecast-slider block h-7 w-full cursor-pointer"
              style={{
                backgroundImage: `linear-gradient(to right,var(--color-primary) ${(hour / 48) * 100}%,var(--color-border) 0)`,
              }}
            />
            <div
              aria-hidden
              className="text-muted-foreground relative mx-2 h-4 text-[11px] tabular-nums"
            >
              {[0, 6, 12, 24, 36, 48].map((tick) => (
                <span
                  key={tick}
                  className="absolute -translate-x-1/2"
                  style={{ left: (tick / 48) * 100 + '%' }}
                >
                  {tick}h
                </span>
              ))}
            </div>
            {status && (
              <div role="status" className="text-center">
                {status}{' '}
                {error && (
                  <button
                    className="text-primary underline"
                    onClick={() => void retry()}
                  >
                    Retry
                  </button>
                )}
              </div>
            )}
          </>
        )}
        <p className="text-muted-foreground mt-1 text-center text-[11px] leading-4">
          Routes at truck arrival · Overlay at selected hour
        </p>
        <RiskLegend headingId="map-risk-title" compact />
        {children}
      </section>
    </>
  )
}
