from uuid import UUID, uuid4

from rest_framework.exceptions import NotFound

from common.cache import load_snapshot, save_snapshot

from .fixture_provider import plan_fixture, require_fixtures


def plan_trip(request):
    trip_id = str(uuid4())
    trip, forecast = plan_fixture(request, trip_id)
    save_snapshot(trip_id, {"trip": trip, "forecast": forecast})
    return trip


def corridor_forecast(trip_id, start, end):
    require_fixtures("WEATHER", "ROUTING")
    try:
        trip_id = str(UUID(trip_id))
    except ValueError as exc:
        raise NotFound("Trip unavailable or expired. Plan it again.") from exc
    forecast = load_snapshot(trip_id)["forecast"]
    return {**forecast, "frames": forecast["frames"][start : end + 1]}
