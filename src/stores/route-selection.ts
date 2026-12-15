import { create } from 'zustand'

interface RouteSelection {
  selectedRouteId: string | null
  selectedCheckpointId: number | null
  checkpointsVisible: boolean
  selectRoute: (id: string | null) => void
  selectCheckpoint: (index: number | null) => void
  toggleCheckpoints: () => void
}

export const useRouteSelection = create<RouteSelection>((set) => ({
  selectedRouteId: null,
  selectedCheckpointId: null,
  checkpointsVisible: true,
  selectRoute: (selectedRouteId) =>
    set({ selectedRouteId, selectedCheckpointId: null }),
  selectCheckpoint: (selectedCheckpointId) => set({ selectedCheckpointId }),
  toggleCheckpoints: () =>
    set(({ checkpointsVisible }) => ({
      checkpointsVisible: !checkpointsVisible,
      selectedCheckpointId: null,
    })),
}))
