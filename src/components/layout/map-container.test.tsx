import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { ReactNode } from 'react'
import { MapContainer } from './map-container'

vi.mock('react-map-gl/maplibre', () => ({
  default: ({
    onError,
    children,
    mapStyle,
  }: {
    onError: (event: unknown) => void
    children: ReactNode
    mapStyle: string
  }) => (
    <div>
      <span>{mapStyle}</span>
      <button onClick={() => onError({ target: null })}>Fail style</button>
      <button
        onClick={() =>
          onError({ target: { getStyle: () => ({ layers: [{}] }) } })
        }
      >
        Fail tile
      </button>
      {children}
    </div>
  ),
  NavigationControl: () => null,
  GeolocateControl: () => null,
  FullscreenControl: () => null,
  ScaleControl: () => null,
}))

test('offers another basemap on a tile error and retries fatal map errors', () => {
  render(<MapContainer trip={null} />)
  fireEvent.click(screen.getByText('Fail tile'))
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Some map tiles are unavailable.',
  )
  fireEvent.click(screen.getByText('Try alternate map'))
  expect(screen.getByText(/styles\/positron/)).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.click(screen.getByText('Fail style'))
  expect(screen.getByRole('alert')).toHaveTextContent('Map unavailable')
  fireEvent.click(screen.getByText('Retry map'))
  expect(screen.getByText('Light map')).toBeVisible()
})
