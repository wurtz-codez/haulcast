import { useEffect } from 'react'
import type { Location } from '@/services/api/contracts'
import type { PlannedTrip } from '@/features/trips/planned-trip'
import { useRouteSelection } from '@/stores/route-selection'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowDownUp, Route } from 'lucide-react'
import { useForm, useWatch } from 'react-hook-form'
import type { z } from 'zod'
import { Button } from '@/components/ui/button'
import { apiErrorMessage } from '@/services/api/client'
import { usePlanTrip } from '@/services/api/trips'
import { LocationSearch } from './location-search'
import { departureOptions, tripSchema } from './trip-schema'

const defaults = {
  origin: '',
  destination: '',
  originCity: null,
  destinationCity: null,
  departure: '',
  occurrence: '',
  weight: '',
  spacing: '25',
} as const
const fieldClass =
  'border-border bg-background aria-invalid:border-risk-severe mt-1 block w-full min-w-0 rounded-lg border px-3 py-2 text-sm'

export function TripForm({
  onPlanned,
  onPreview,
  onClear,
}: {
  onPlanned: (trip: PlannedTrip) => void
  onClear: () => void
  onPreview: (points: (Location | null)[]) => void
}) {
  const plan = usePlanTrip()
  const {
    control,
    register,
    handleSubmit,
    reset,
    setFocus,
    setValue,
    formState: { errors },
  } = useForm<z.input<typeof tripSchema>, unknown, z.output<typeof tripSchema>>(
    {
      defaultValues: defaults,
      resolver: zodResolver(tripSchema),
    },
  )
  const [origin, destination, departure, originCity, destinationCity] =
    useWatch({
      control,
      name: [
        'origin',
        'destination',
        'departure',
        'originCity',
        'destinationCity',
      ],
    })
  useEffect(
    () => onPreview([originCity, destinationCity]),
    [originCity, destinationCity, onPreview],
  )
  const zone = originCity?.zone
  const options = zone ? departureOptions(departure, zone) : []

  function errorFor(field: keyof typeof defaults) {
    const message = errors[field]?.message
    return (
      message && (
        <p
          id={field + '-error'}
          role="alert"
          className="mt-1 text-xs text-red-700"
        >
          {message}
        </p>
      )
    )
  }

  function fieldAccessibility(field: keyof typeof defaults) {
    return {
      'aria-invalid': !!errors[field],
      'aria-describedby': errors[field] ? field + '-error' : undefined,
    }
  }

  function swapLocations() {
    setValue('origin', destination, { shouldDirty: true })
    setValue('destination', origin, { shouldDirty: true })
    setValue('originCity', destinationCity)
    setValue('destinationCity', originCity)
    setValue('occurrence', '')
    plan.reset()
  }

  return (
    <form
      noValidate
      className="border-border bg-surface space-y-3 rounded-xl border p-4 shadow-sm"
      onChange={() => plan.reset()}
      onSubmit={handleSubmit((request) => {
        if (!originCity || !destinationCity || plan.isPending) return
        useRouteSelection.getState().selectRoute(null)
        plan.mutate(request, {
          onSuccess(result) {
            if (result.routes.length)
              onPlanned({
                request,
                result,
                origin: originCity,
                destination: destinationCity,
              })
          },
        })
      })}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-muted-foreground text-xs">
          Search for a city, address or postal code.
        </p>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Swap origin and destination"
          title="Swap origin and destination"
          onClick={swapLocations}
        >
          <ArrowDownUp size={16} aria-hidden="true" />
        </Button>
      </div>
      {(!import.meta.env.DEV || import.meta.env.VITE_USE_MOCKS !== 'true') && (
        <p className="text-muted-foreground text-xs">
          Location data powered by{' '}
          <a className="underline" href="https://www.geoapify.com/">
            Geoapify
          </a>{' '}
          ·{' '}
          <a
            className="underline"
            href="https://www.openstreetmap.org/copyright"
          >
            © OpenStreetMap contributors
          </a>
        </p>
      )}
      {(['origin', 'destination'] as const).map((field) => (
        <div key={field}>
          <label htmlFor={field} className="text-sm font-medium">
            {field === 'origin' ? 'Starting point' : 'Destination'}
          </label>
          <LocationSearch
            id={field}
            selected={!!(field === 'origin' ? originCity : destinationCity)}
            value={field === 'origin' ? origin : destination}
            onSelect={(city) => {
              setValue(`${field}City`, city)
              setValue(field, city.label, {
                shouldDirty: true,
                shouldValidate: !!errors[field],
              })
              if (field === 'origin') setValue('occurrence', '')
              plan.reset()
            }}
            required
            placeholder={field === 'origin' ? 'e.g. Chicago' : 'e.g. Dallas'}
            className={fieldClass}
            {...fieldAccessibility(field)}
            {...register(field, {
              onChange: () => {
                setValue(`${field}City`, null)
                if (field === 'origin') setValue('occurrence', '')
              },
            })}
          />
          {errorFor(field)}
        </div>
      ))}
      <div>
        <label htmlFor="departure" className="text-sm font-medium">
          Departure date and time
        </label>
        <input
          id="departure"
          type="datetime-local"
          required
          className={fieldClass}
          {...fieldAccessibility('departure')}
          aria-describedby={
            errors.departure
              ? 'departure-zone departure-error'
              : 'departure-zone'
          }
          {...register('departure', {
            onChange: () => setValue('occurrence', ''),
          })}
        />
        <p id="departure-zone" className="text-muted-foreground mt-1 text-xs">
          {zone ?? 'Select a starting point to set the time zone.'}
        </p>
        {errorFor('departure')}
      </div>
      {options.length > 1 && (
        <div>
          <label htmlFor="occurrence" className="text-sm font-medium">
            This time occurs twice. Choose an offset.
          </label>
          <select
            id="occurrence"
            className={fieldClass}
            {...fieldAccessibility('occurrence')}
            {...register('occurrence')}
          >
            <option value="">Select a departure</option>
            {options.map((timestamp, index) => (
              <option key={timestamp} value={timestamp}>
                {index === 0 ? 'First' : 'Second'} occurrence (UTC
                {timestamp.slice(-6)})
              </option>
            ))}
          </select>
          {errorFor('occurrence')}
        </div>
      )}
      <div>
        <label htmlFor="weight" className="text-sm font-medium">
          Cargo weight (lb)
        </label>
        <input
          id="weight"
          type="number"
          min={0}
          step="any"
          required
          className={fieldClass}
          {...fieldAccessibility('weight')}
          {...register('weight')}
        />
        {errorFor('weight')}
      </div>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">
          Weather sample spacing
        </legend>
        <div className="flex gap-2">
          {['10', '25', '50'].map((miles) => (
            <label key={miles} className="flex-1">
              <input
                type="radio"
                value={miles}
                className="peer sr-only"
                {...register('spacing')}
              />
              <span className="border-border peer-checked:border-primary peer-checked:text-primary peer-focus-visible:outline-primary block cursor-pointer rounded-lg border py-2 text-center text-sm peer-checked:font-semibold peer-focus-visible:outline-2">
                {miles} mi
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex gap-2">
        <Button type="submit" className="flex-1" disabled={plan.isPending}>
          <Route size={16} aria-hidden="true" />
          {plan.isPending ? 'Planning…' : 'Plan route'}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            onClear()
            useRouteSelection.getState().selectRoute(null)
            reset(defaults, { keepFieldsRef: true })
            plan.reset()
            setFocus('origin')
          }}
        >
          Clear
        </Button>
      </div>
      {plan.isError && (
        <p role="alert" className="text-xs text-red-700">
          {apiErrorMessage(plan.error, 'Could not plan this trip. Try again.')}
        </p>
      )}
      <div
        role="status"
        className="text-muted-foreground space-y-1 text-xs empty:hidden"
      >
        {plan.isPending && (
          <p>Finding routes and checking forecast coverage…</p>
        )}
        {plan.data?.routes.length === 0 && (
          <>
            <p>{plan.data.explanation || 'No routes available.'}</p>
            {plan.data.warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </>
        )}
      </div>
    </form>
  )
}
