import type { LineString } from 'geojson'

export interface Coordinates {
  lat: number
  lng: number
}

export interface Location extends Coordinates {
  id: string
  label: string
  country: string
  region: string
  zone: string
}

export interface TripRequest {
  origin: Coordinates
  destination: Coordinates
  departure_time: string
  origin_timezone: string
  load_weight_lbs: number
  interval_miles: 10 | 25 | 50
}

export type KnownRisk = 'low' | 'moderate' | 'high' | 'severe' | 'no-travel'
export type Risk = KnownRisk | 'unknown'

export interface Weather {
  forecast_time: string
  wind_mph: number
  rain_in_hr: number
  snow_in_hr: number
}

export interface Checkpoint extends Coordinates {
  distance_miles: number
  eta_utc: string
  weather: Weather | null
  risk: Risk
  reasons: string[]
}

export interface RouteSegment {
  start_index: number
  end_index: number
  geometry: LineString
  miles: number
  risk: Risk
}

export interface RiskSummary {
  miles_by_level: Record<KnownRisk, number>
  unknown_miles: number
  average_risk: number | null
  eligible: boolean
  exclusion_reasons: string[]
}

export interface Route {
  id: string
  name: string
  geometry: LineString
  distance_miles: number
  duration_seconds: number
  arrival_utc: string
  checkpoints: Checkpoint[]
  segments: RouteSegment[]
  summary: RiskSummary
}

export interface TripResponse {
  trip_id: string
  routing_provider?: 'tomtom'
  routes: Route[]
  runner_up_route_id?: string
  recommended_route_id: string | null
  explanation: string
  warnings: string[]
  heatmap_available: boolean
  forecast_updated_at: string | null
}

export interface HeatmapCell extends Coordinates {
  id: string
}

export interface HeatmapFrame {
  hour: number
  forecast_time: string
  risks: Risk[]
}

export interface HeatmapResponse {
  trip_id: string
  grid_id: string
  latitude_spacing?: number
  longitude_spacing?: number
  cells: HeatmapCell[]
  frames: HeatmapFrame[]
}

export interface ApiErrorBody {
  detail: string
  fields?: Record<string, string[]>
}
