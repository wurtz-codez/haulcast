import time
from datetime import datetime
from uuid import UUID, uuid4

from django.conf import settings
from django.core.cache import cache
from redis.exceptions import RedisError
from rest_framework.exceptions import NotFound

from common.cache import load_snapshot, save_snapshot
from common.exceptions import ProviderUnavailable

from . import corridor_weather, tomtom
from .checkpoints import sample_route
from .corridor import CorridorUnavailable
from .fixture_provider import plan_fixture, require_fixtures
from .forecast import Coordinate
from .recommendation import recommend, summarize
from .risk import classify
from .routing import instant
from .weather import forecasts


def plan_trip(request):
    deadline = time.monotonic() + 9
    trip_id = str(uuid4())
    if settings.HAULCAST_ROUTING_PROVIDER == "tomtom":
        routes, warnings = tomtom.calculate(request)
        sampled = []
        for route in routes:
            try:
                sampled.append(sample_route(route, request["interval_miles"], warnings))
            except ValueError:
                warnings.append(f"{route.name} omitted due to inconsistent route metadata.")
        if routes and not sampled:
            raise ProviderUnavailable("Truck route geometry was inconsistent. Please retry.")
        result = dict(
            trip_id=trip_id,
            routes=sampled,
            routing_provider="tomtom",
            warnings=warnings
            + ["Routing © TomTom. Vehicle dimensions and gross weight were not supplied."],
            forecast_updated_at=None,
        )
        if sampled and settings.HAULCAST_WEATHER_PROVIDER == "openmeteo":
            add_weather(result, request["departure_time"], deadline, request["load_weight_lbs"])
        for route in sampled:
            route["summary"] = summarize(route)
        result.update(recommend(sampled))
        snapshot = {"forecast": {"trip_id": trip_id, "grid_id": trip_id, "cells": [], "frames": []}}
        if (
            sampled
            and settings.LIVE_HEATMAP_ENABLED
            and settings.HAULCAST_WEATHER_PROVIDER == "openmeteo"
        ):
            snapshot.update(
                roads=[r["geometry"]["coordinates"] for r in sampled],
                departure=request["departure_time"],
                load=request["load_weight_lbs"],
                expires=time.time() + settings.TRIP_SNAPSHOT_TTL_SECONDS,
            )
        result["heatmap_available"] = "roads" in snapshot
        save_snapshot(trip_id, snapshot)
        return result
    trip, forecast = plan_fixture(request, trip_id)
    trip["heatmap_available"] = bool(forecast["cells"])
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
    if live == ("trip" in snapshot):
        raise NotFound("Trip unavailable. Plan it again.")
    forecast = snapshot["forecast"]
    if live and settings.LIVE_HEATMAP_ENABLED and "expires" in snapshot:
        try:
            forecast = initialize_grid(trip_id, snapshot)
        except (RedisError, OSError, CorridorUnavailable) as exc:
            raise ProviderUnavailable("Forecast grid unavailable.") from exc
    return {**forecast, "frames": forecast["frames"][start : end + 1]}


def add_weather(result, departure, deadline, load=0):
    points = [p for r in result["routes"] for p in r["checkpoints"]]
    requests = [
        (Coordinate(p["lat"], p["lng"]), datetime.fromisoformat(p["eta_utc"])) for p in points
    ]
    batch = forecasts(
        requests,
        departure,
        deadline=deadline,
    )
    times = []
    for point, (coord, eta), observation in zip(points, requests, batch.observations, strict=True):
        if not observation and coord in batch.series:
            observation = batch.series[coord].lookup(eta, partial=True)
        risk = classify(observation, load)
        point.update(risk=risk.level, reasons=risk.reasons)
        if observation:
            point["weather"] = observation.payload()
            if point["weather"] or risk.level == "no-travel":
                times.append(observation.retrieved)
    if times:
        result["forecast_updated_at"] = instant(min(times))
        result["warnings"].append(
            "Weather by Open-Meteo · CC BY 4.0 · Hourly values adapted for arrival times."
        )
    if any(p["weather"] is None for p in points):
        result["warnings"].append(
            "Weather quota reached."
            if "rate_limited" in batch.stats.errors
            else "Some checkpoint forecasts are unavailable."
        )


def initialize_grid(trip_id: str, snapshot: dict) -> dict:
    """Single writer per trip. Never extend retention on a batch read."""
    key = f"grid:{trip_id}"
    deadline = time.monotonic() + 8
    forecast = cache.get(key)
    if forecast is None and "roads" not in snapshot:
        raise NotFound("Forecast expired. Plan the trip again.")
    lease = uuid4().hex
    if forecast is None and cache.add(key + ":lock", lease, timeout=12):
        try:
            forecast = cache.get(key)
            if forecast is not None:
                return forecast
            dataset = corridor_weather.corridor_forecast(
                snapshot["roads"], snapshot["departure"], deadline=deadline
            )
            forecast = corridor_weather.categorical(dataset, snapshot["load"], trip_id)
            ttl = snapshot["expires"] - time.time()
            if ttl <= 0:
                raise NotFound("Trip unavailable or expired. Plan it again.")
            if (
                time.monotonic() >= deadline
                or cache.get(key + ":lock") != lease
                or not cache.add(key, forecast, timeout=ttl)
            ):
                raise ProviderUnavailable("Forecast initialization failed.")
            # Drop the roads once frozen. A lost grid must never start a new revision.
            cache.set(
                f"trip:{trip_id}",
                {"expires": snapshot["expires"], "forecast": snapshot["forecast"]},
                timeout=max(0, snapshot["expires"] - time.time()),
            )
        finally:
            if cache.get(key + ":lock") == lease:
                cache.delete(key + ":lock")
    while forecast is None and time.monotonic() < deadline:
        if not cache.get(key + ":lock"):
            forecast = cache.get(key)
            break
        time.sleep(0.05)
        forecast = cache.get(key)
    if forecast is None:
        raise ProviderUnavailable("Forecast initialization timed out.")
    return forecast
