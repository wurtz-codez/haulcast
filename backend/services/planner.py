from uuid import UUID, uuid4

from django.conf import settings
from rest_framework.exceptions import NotFound

from common.cache import load_snapshot, save_snapshot

from . import tomtom
from .fixture_provider import plan_fixture, require_fixtures
from .routing import as_unassessed


def plan_trip(request):
    trip_id = str(uuid4())
    if settings.HAULCAST_ROUTING_PROVIDER == "tomtom":
        routes, warnings = tomtom.calculate(request)
        result = dict(
            trip_id=trip_id,
            routes=[as_unassessed(route) for route in routes],
            recommended_route_id=None,
            explanation="Truck routes available. Weather assessment and recommendations are pending."
            if routes
            else "No truck route found. Try different endpoints.",
            warnings=warnings
            + ["Routing © TomTom. Vehicle dimensions and gross weight were not supplied."],
            forecast_updated_at=None,
        )
        save_snapshot(
            trip_id,
            {"forecast": {"trip_id": trip_id, "grid_id": trip_id, "cells": [], "frames": []}},
        )
        return result
    trip, forecast = plan_fixture(request, trip_id)
    save_snapshot(trip_id, {"trip": trip, "forecast": forecast})
    return trip


def corridor_forecast(trip_id, start, end):
    live = settings.HAULCAST_ROUTING_PROVIDER == "tomtom"
    if not live:
        require_fixtures("WEATHER", "ROUTING")
    try:
        trip_id = str(UUID(trip_id))
    except ValueError as exc:
        raise NotFound("Trip unavailable or expired. Plan it again.") from exc
    snapshot = load_snapshot(trip_id)
    if live and "trip" in snapshot:
        raise NotFound("Trip unavailable. Plan it again.")
    forecast = snapshot["forecast"]
    return {**forecast, "frames": forecast["frames"][start : end + 1]}
