import { create } from 'zustand'

const defaults = {
  selectedForecastHour: 0,
  heatmapVisible: true,
  heatmapOpacity: 40,
  isPlaying: false,
}

interface ForecastState {
  selectedForecastHour: number
  heatmapVisible: boolean
  heatmapOpacity: number
  isPlaying: boolean
  setHour: (hour: number) => void
  togglePlayback: () => void
  toggleOverlay: () => void
  setOpacity: (opacity: number) => void
  reset: () => void
}

export const useForecast = create<ForecastState>((set) => ({
  ...defaults,
  setHour: (hour) =>
    set(({ isPlaying }) => {
      const selectedForecastHour = Math.min(48, Math.max(0, Math.round(hour)))
      return {
        selectedForecastHour,
        isPlaying: isPlaying && selectedForecastHour < 48,
      }
    }),
  togglePlayback: () =>
    set((s) => ({
      isPlaying:
        s.heatmapVisible && s.selectedForecastHour < 48 && !s.isPlaying,
    })),
  toggleOverlay: () =>
    set((s) => ({ heatmapVisible: !s.heatmapVisible, isPlaying: false })),
  setOpacity: (heatmapOpacity) => set({ heatmapOpacity }),
  reset: () => set(defaults),
}))
