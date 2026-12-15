import { useEffect, useState, type ComponentPropsWithRef } from 'react'
import { apiErrorMessage } from '@/services/api/client'
import type { Location } from '@/services/api/contracts'
import { useLocations } from '@/services/api/trips'

type LocationSearchProps = Omit<ComponentPropsWithRef<'input'>, 'onSelect'> & {
  id: string
  selected: boolean
  value: string
  onSelect: (city: Location) => void
}

export function LocationSearch({
  id,
  value,
  selected,
  onSelect,
  onChange,
  onBlur,
  ...inputProps
}: LocationSearchProps) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const query = value.trim()
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => setDebounced(query), 250)
    return () => window.clearTimeout(timer)
  }, [open, query])

  const ready = open && debounced === query && query.length >= 2
  const search = useLocations(ready ? query : '')
  const matches = search.data ?? []
  const listId = id + '-suggestions'

  useEffect(() => {
    if (open && active >= 0)
      document
        .getElementById(listId + '-' + active)
        ?.scrollIntoView?.({ block: 'nearest' })
  }, [active, listId, open])
  function select(city: Location) {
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
        onFocus={() => setOpen(!selected)}
        onClick={() => setOpen(!selected)}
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
            className="border-border mt-1 max-h-52 overflow-y-auto rounded-lg border"
          >
            {matches.map((city, index) => (
              <li
                key={city.id}
                id={listId + '-' + index}
                role="option"
                aria-selected={index === active}
                className="hover:bg-muted aria-selected:bg-muted cursor-pointer rounded-md px-3 py-2 text-sm [overflow-wrap:anywhere]"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => select(city)}
              >
                {city.label}
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="text-muted-foreground mt-1 text-xs">
            {query.length < 2
              ? 'Type at least two characters.'
              : !ready || search.isPending
                ? 'Searching cities…'
                : search.isError
                  ? apiErrorMessage(
                      search.error,
                      'City search unavailable. Try another search.',
                    )
                  : 'No matching cities.'}
          </p>
        ))}
    </>
  )
}
