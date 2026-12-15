"""Development fixture adapter using recorded outputs from the frontend mock."""

import gzip
import json
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from functools import cache
from pathlib import Path

from django.conf import settings

from common.exceptions import ProviderUnavailable


@cache
def fixture_data():
    path = Path(__file__).with_name("fixtures") / "corridor.json.gz"
    with gzip.open(path, "rt", encoding="utf-8") as fixture:
        return json.load(fixture)


def require_fixtures(*kinds):
    for kind in kinds:
        explicit = getattr(settings, f"HAULCAST_{kind}_PROVIDER")
        if explicit == "fixture" or (not explicit and settings.HAULCAST_USE_FIXTURES):
            continue
        raise ProviderUnavailable()


def search_locations(query):
    require_fixtures("GEOCODING")
    return [
        location
        for location in fixture_data()["locations"]
        if query.casefold() in location["label"].casefold()
    ]


def instant(value):
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


def plan_fixture(request, trip_id):
    require_fixtures("ROUTING", "WEATHER")
    data = fixture_data()
    departure = request["departure_time"]
    result = {
        "trip_id": trip_id,
        "routes": [],
        "recommended_route_id": None,
        "explanation": "No routes available. The demo corridor connects Chicago and Dallas.",
        "warnings": ["Development fixture. Weather and risk reflect a fixed 35,000 lb scenario."],
        "forecast_updated_at": instant(departure - timedelta(hours=1)),
    }
    forecast = {
        "trip_id": trip_id,
        "grid_id": f"{trip_id}-corridor",
        "cells": [],
        "frames": [
            {"hour": hour, "forecast_time": instant(departure + timedelta(hours=hour)), "risks": []}
            for hour in range(49)
        ],
    }
    chicago, dallas = data["locations"][:2]
    # Recorded city centroids only. Never match a whole metro area by proximity.
    centers = {"chicago": (41.8755616, -87.6244212), "dallas": (32.7762719, -96.7968559)}
    for origin, destination in [(chicago, dallas), (dallas, chicago)]:
        if not all(
            (request[key]["lat"], request[key]["lng"])
            in ((point["lat"], point["lng"]), centers[point["id"]])
            for key, point in [("origin", origin), ("destination", destination)]
        ):
            continue
        sample = deepcopy(data["trips"][f"{origin['id']}-{request['interval_miles']}"])
        shift = departure - datetime.fromisoformat(data["departure"])
        for route in sample["routes"]:
            route["arrival_utc"] = instant(datetime.fromisoformat(route["arrival_utc"]) + shift)
            for point in route["checkpoints"]:
                point["eta_utc"] = instant(datetime.fromisoformat(point["eta_utc"]) + shift)
                if point["weather"]:
                    weather = point["weather"]
                    weather["forecast_time"] = instant(
                        datetime.fromisoformat(weather["forecast_time"]) + shift
                    )
        result.update(sample)
        grid = data["grids"][origin["id"]]
        forecast["cells"] = grid["cells"]
        for frame, template in zip(forecast["frames"], grid["frames"], strict=True):
            frame["risks"] = template["risks"]
        break
    return result, forecast
