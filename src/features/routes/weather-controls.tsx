import { memo, useCallback, useEffect, useRef } from 'react'
import { Eye, EyeOff, X } from 'lucide-react'
import { RiskBadge } from '@/components/risk/risk-badge'
import { Button } from '@/components/ui/button'
import type { TripRequest, Route, Checkpoint } from '@/services/api/contracts'
import { useRouteSelection } from '@/stores/route-selection'
import { checkpointRisk } from './weather-data'

function WeatherPopup({
  point,
  index,
  request,
}: {
  point: Checkpoint
  index: number
  request: TripRequest
}) {
  const select = useRouteSelection((s) => s.selectCheckpoint)
  const close = useCallback(() => {
    select(null)
    document
      .getElementById('weather-checkpoints')
      ?.focus({ preventScroll: true })
  }, [select])
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function outside(event: PointerEvent) {
      if (!panel.current?.contains(event.target as Node)) select(null)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [select, close])
  const date = new Intl.DateTimeFormat('en-US', {
    timeZone: request.origin_timezone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
  const { weather } = point
  const rows = [
    ['ETA', date.format(new Date(point.eta_utc))],
    [
      'Forecast',
      weather ? date.format(new Date(weather.forecast_time)) : 'Unavailable',
    ],
    ['Wind', weather ? `${Number(weather.wind_mph.toFixed(2))} mph` : '—'],
    ['Rain', weather ? `${weather.rain_in_hr} in/hr` : '—'],
    ['Snow', weather ? `${weather.snow_in_hr} in/hr` : '—'],
    ['Truck load', `${request.load_weight_lbs.toLocaleString('en-US')} lb`],
  ]
  return (
    <div
      ref={panel}
      role="region"
      aria-label="Checkpoint weather"
      aria-live="polite"
      className="bg-surface text-foreground absolute top-26 left-3 z-20 max-h-[max(7rem,calc(100%-21rem))] w-72 max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-xl p-4 font-sans text-xs shadow-xl"
    >
      <div className="bg-surface sticky -top-4 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Checkpoint {index + 1}</h2>
        <RiskBadge level={checkpointRisk(point)} />
        <Button
          size="icon"
          variant="ghost"
          aria-label="Close weather"
          onClick={close}
        >
          <X size={16} />
        </Button>
      </div>
      <p className="text-muted-foreground">
        {point.distance_miles.toLocaleString('en-US', {
          maximumFractionDigits: 1,
        })}{' '}
        mi from origin
      </p>
      <dl className="my-3 space-y-1.5 tabular-nums">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2">
            <dt>{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="bg-muted rounded-lg p-2 leading-5">
        {point.reasons.map((reason) => (
          <p key={reason}>{reason}</p>
        ))}
      </div>
    </div>
  )
}

export const WeatherControls = memo(function WeatherControls({
  route,
  request,
}: {
  route: Route
  request: TripRequest
}) {
  const {
    checkpointsVisible,
    selectedCheckpointId,
    selectCheckpoint,
    toggleCheckpoints,
  } = useRouteSelection()
  const Icon = checkpointsVisible ? Eye : EyeOff
  const point =
    selectedCheckpointId === null
      ? null
      : route.checkpoints[selectedCheckpointId]
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        aria-pressed={checkpointsVisible}
        onClick={toggleCheckpoints}
        className="absolute top-4 left-36 z-10 h-10 px-2 font-sans"
      >
        <Icon size={16} aria-hidden /> Checkpoints
      </Button>
      {checkpointsVisible && (
        <select
          id="weather-checkpoints"
          aria-label="Weather checkpoints"
          value={selectedCheckpointId ?? ''}
          onChange={(event) =>
            selectCheckpoint(
              event.target.value === '' ? null : Number(event.target.value),
            )
          }
          className="border-border bg-surface text-foreground focus-visible:outline-primary absolute top-16 left-4 z-10 h-9 w-60 max-w-[calc(100%-5rem)] rounded-lg border px-2 font-sans text-xs shadow-sm"
        >
          <option value="">
            Inspect a checkpoint ({route.checkpoints.length})
          </option>
          {route.checkpoints.map((checkpoint, index) => (
            <option key={index} value={index}>
              {route.checkpoints.length === 2
                ? index
                  ? 'Destination'
                  : 'Origin'
                : '#' + (index + 1)}{' '}
              · {Math.round(checkpoint.distance_miles)} mi ·{' '}
              {checkpointRisk(checkpoint).replace('-', ' ')}
            </option>
          ))}
        </select>
      )}
      {point && selectedCheckpointId !== null && (
        <WeatherPopup
          point={point}
          index={selectedCheckpointId}
          request={request}
        />
      )}
    </>
  )
})
