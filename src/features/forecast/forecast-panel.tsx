import { type ReactNode, useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, CloudSun, Pause, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { RiskLegend } from '@/components/risk/risk-legend'
import type { PlannedTrip } from '@/features/trips/planned-trip'
import axios from 'axios'
import { useForecastFrames } from '@/services/api/trips'
import { useForecast } from '@/stores/forecast'
import { HeatmapLayer } from './heatmap-layer'
import { LiveWeatherLayer } from './live-weather-layer'
import {
  type LiveWeather,
  weatherLegends,
  weatherTileUrl,
} from './weather-tiles'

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
  const live = trip.result.routing_provider === 'tomtom'
  const [overlay, setOverlay] = useState<LiveWeather | 'risk'>(
    trip.result.heatmap_available ? 'risk' : 'precip',
  )
  const [failedTile, setFailedTile] = useState<string>()
  const { grid, frame, error, loading, retry } = useForecastFrames(
    trip.result.trip_id,
    hour,
    visible && overlay === 'risk',
  )
  const timestamp = new Date(
    Date.parse(trip.request.departure_time) + hour * 3600000,
  )
  const tileUrl =
    overlay === 'risk' ? undefined : weatherTileUrl(overlay, timestamp)
  const label = timestamp.toLocaleString('en-US', {
    timeZone: trip.request.origin_timezone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
  const riskStatus = error
    ? axios.isAxiosError(error) && error.response?.status === 404
      ? 'Forecast expired. Edit and replan this trip.'
      : 'Forecast failed'
    : loading
      ? 'Loading forecast…'
      : !frame
        ? 'Forecast unavailable'
        : null
  const status =
    overlay === 'risk'
      ? riskStatus
      : !tileUrl
        ? 'Live weather unavailable for this hour.'
        : failedTile === tileUrl
          ? 'Live weather tiles unavailable. Toggle the overlay to retry.'
          : null
  useEffect(() => {
    if (!isPlaying) return
    if (status) {
      if (overlay !== 'risk' || !loading || error) togglePlayback()
      return
    }
    const timer = setTimeout(() => setHour(hour + 1), 900)
    return () => clearTimeout(timer)
  }, [
    isPlaying,
    hour,
    setHour,
    status,
    loading,
    error,
    togglePlayback,
    overlay,
  ])
  const Icon = isPlaying ? Pause : Play
  return (
    <>
      {grid && (
        <HeatmapLayer
          cells={grid.cells}
          dx={grid.longitude_spacing}
          dy={grid.latitude_spacing}
          risks={visible && overlay === 'risk' ? frame?.risks : undefined}
          opacity={opacity}
        />
      )}
      {visible && tileUrl && (
        <LiveWeatherLayer
          url={tileUrl}
          opacity={opacity}
          onUnavailable={setFailedTile}
        />
      )}
      <section
        aria-label="Weather forecast"
        className="bg-surface/95 text-foreground border-border @container absolute bottom-16 left-1/2 z-10 max-h-[calc(100%-9rem)] w-[min(32rem,calc(100%-1.5rem))] -translate-x-1/2 overflow-y-auto overscroll-contain rounded-2xl border px-3 py-2 font-sans text-xs shadow-lg backdrop-blur-sm"
      >
        <div className="flex items-center justify-between gap-1">
          <Button
            size="sm"
            variant="ghost"
            aria-label="Weather overlay"
            aria-pressed={visible}
            onClick={() => {
              setFailedTile(undefined)
              toggleOverlay()
            }}
            className="aria-pressed:bg-primary/10 gap-1 px-2 aria-pressed:text-teal-800 motion-reduce:transition-none"
          >
            <CloudSun size={16} aria-hidden />{' '}
            {overlay === 'risk' ? 'Weather' : 'Live weather'}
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
            {live && (
              <label className="my-1 flex items-center justify-between gap-2">
                Overlay layer
                <select
                  value={overlay}
                  onChange={(event) => {
                    const layer = event.target.value
                    if (
                      layer === 'precip' ||
                      layer === 'wind' ||
                      layer === 'risk'
                    ) {
                      setOverlay(layer)
                      setFailedTile(undefined)
                    }
                  }}
                  className="bg-surface border-border rounded-md border px-2 py-1.5 text-sm"
                >
                  <option value="precip">Precipitation</option>
                  <option value="wind">Wind speed</option>
                  {trip.result.heatmap_available && (
                    <option value="risk">Corridor truck risk</option>
                  )}
                </select>
              </label>
            )}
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
                {overlay === 'risk' && error && (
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
          Routes at truck arrival ·{' '}
          {overlay === 'risk'
            ? 'Overlay at selected hour'
            : 'Map weather at selected hour'}
        </p>
        {visible && overlay !== 'risk' && (
          <div className="text-muted-foreground text-center text-[11px] leading-4">
            {tileUrl && failedTile !== tileUrl && (
              <img
                src={weatherLegends[overlay]}
                alt={
                  overlay === 'precip'
                    ? 'Precipitation scale in mm/h'
                    : 'Wind speed scale in m/s'
                }
                width={250}
                height={35}
                className="mx-auto h-auto max-w-full"
              />
            )}
            Map forecast by{' '}
            <a href="https://www.weatherapi.com/" className="underline">
              WeatherAPI.com
            </a>
          </div>
        )}
        <RiskLegend headingId="map-risk-title" compact />
        {children}
      </section>
    </>
  )
}
