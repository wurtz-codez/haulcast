import { create } from 'zustand'

interface RouteSelection {
  selectedRouteId: string | null
  selectRoute: (id: string | null) => void
}

export const useRouteSelection = create<RouteSelection>((set) => ({
  selectedRouteId: null,
  selectRoute: (selectedRouteId) => set({ selectedRouteId }),
}))
