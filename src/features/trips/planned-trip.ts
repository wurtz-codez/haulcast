import type {
  Location,
  TripRequest,
  TripResponse,
} from '@/services/api/contracts'

export interface PlannedTrip {
  origin: Location
  destination: Location
  request: TripRequest
  result: TripResponse
}
