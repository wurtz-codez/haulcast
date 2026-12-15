import time
from datetime import datetime
from uuid import UUID, uuid4

from django.conf import settings
from rest_framework.exceptions import NotFound

from common.cache import load_snapshot, save_snapshot

from . import tomtom
from .fixture_provider import plan_fixture, require_fixtures
from .forecast import Coordinate
from .routing import as_unassessed, instant
from .weather import forecasts


def plan_trip(request):
    deadline = time.monotonic() + 9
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
        if routes and settings.HAULCAST_WEATHER_PROVIDER == "openmeteo":
            add_weather(result, request["departure_time"], deadline)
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


def add_weather(result, departure, deadline):
    points = [p for r in result["routes"] for p in r["checkpoints"]]
    batch = forecasts(
        [(Coordinate(p["lat"], p["lng"]), datetime.fromisoformat(p["eta_utc"])) for p in points],
        departure,
        deadline=deadline,
    )
    times = []
    for point, observation in zip(points, batch.observations, strict=True):
        if observation:
            point["weather"] = observation.payload()
            point["reasons"] = ["Endpoint forecast available. Risk assessment is pending."]
            times.append(observation.retrieved)
        else:
            point["reasons"] = ["Forecast unavailable. Risk is unknown."]
    if times:
        result["forecast_updated_at"] = instant(min(times))
        for route in result["routes"]:
            route["summary"]["exclusion_reasons"] = ["Route risk assessment is pending."]
        result["explanation"] = (
            "Endpoint forecasts available. Route risk and recommendations are pending."
        )
        result["warnings"].append(
            "Weather by Open-Meteo · CC BY 4.0 · Hourly values adapted for arrival times."
        )
    if len(times) < len(points):
        result["warnings"].append(
            "Weather quota reached."
            if "rate_limited" in batch.stats.errors
            else "Some endpoint forecasts are unavailable."
        )
