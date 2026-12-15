import { useEffect, useState, type ComponentPropsWithRef } from 'react'
import { searchCities, type City } from './city-search'

type LocationSearchProps = Omit<ComponentPropsWithRef<'input'>, 'onSelect'> & {
  id: string
  value: string
  onSelect: (city: City) => void
}

export function LocationSearch({
  id,
  value,
  onSelect,
  onChange,
  onBlur,
  ...inputProps
}: LocationSearchProps) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const key = import.meta.env.VITE_MAPTILER_API_KEY?.trim()
  const query = value.trim()
  const [result, setResult] = useState<{
    query: string
    cities: City[] | null
  }>()
  const canSearch = open && !!key && query.length >= 2
  const current = canSearch && result?.query === query ? result : undefined
  const matches = current?.cities ?? []
  const listId = id + '-suggestions'

  useEffect(() => {
    if (!open || !key || query.length < 2) return

    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const cities = await searchCities(query, key, controller.signal)
        if (!controller.signal.aborted) setResult({ query, cities })
      } catch {
        if (!controller.signal.aborted) setResult({ query, cities: null })
      }
    }, 250)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, key, query])

  function select(city: City) {
    onSelect(city)
    setOpen(false)
    setActive(-1)
  }

  return (
    <>
      <input
        {...inputProps}
        id={id}
        value={value}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && matches.length > 0}
        aria-controls={open && matches.length > 0 ? listId : undefined}
        aria-activedescendant={
          open && matches[active] ? listId + '-' + active : undefined
        }
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={(event) => {
          setOpen(false)
          setActive(-1)
          onBlur?.(event)
        }}
        onChange={(event) => {
          setOpen(true)
          setActive(-1)
          onChange?.(event)
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return

          if (event.key === 'Escape' && open) {
            event.preventDefault()
            setOpen(false)
            setActive(-1)
          }
          if (event.key === 'Enter' && open && matches[active]) {
            event.preventDefault()
            select(matches[active])
          }
          if (
            matches.length &&
            (event.key === 'ArrowDown' || event.key === 'ArrowUp')
          ) {
            event.preventDefault()
            setOpen(true)
            setActive(
              event.key === 'ArrowDown'
                ? Math.min(active + 1, matches.length - 1)
                : active < 0
                  ? matches.length - 1
                  : Math.max(active - 1, 0),
            )
          }
        }}
      />
      {open &&
        (matches.length ? (
          <ul
            id={listId}
            role="listbox"
            aria-label="Suggested cities"
            className="border-border mt-1 rounded-lg border"
          >
            {matches.map((city, index) => (
              <li
                key={city.id}
                id={listId + '-' + index}
                role="option"
                aria-selected={index === active}
                className="hover:bg-muted aria-selected:bg-muted cursor-pointer rounded-md px-3 py-2 text-sm"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => select(city)}
              >
                {city.label}
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="text-muted-foreground mt-1 text-xs">
            {!key
              ? 'Live city search requires a MapTiler key.'
              : query.length < 2
                ? 'Type at least two characters.'
                : !current
                  ? 'Searching cities…'
                  : current.cities === null
                    ? 'City search unavailable. Edit your search or reopen the field to retry.'
                    : 'No matching cities.'}
          </p>
        ))}
    </>
  )
}
