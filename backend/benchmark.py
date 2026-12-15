"""Explicit Phase 11A probes. Never log URLs, raw responses or exception text."""

import argparse
import logging
import os
import time
from datetime import UTC, datetime, timedelta
from statistics import median
from uuid import uuid4
from zoneinfo import ZoneInfo

import django
import httpx

CITIES = [(41.8781, -87.6298), (32.7767, -96.797), (40.7128, -74.006), (34.0522, -118.2437)]
FIELDS = {"wind_speed_10m": "mp/h", "rain": "mm", "showers": "mm", "snowfall": "cm"}


def fetch(client, url, **params):
    start = time.perf_counter()
    try:
        response = client.get(url, params=params)
        elapsed = time.perf_counter() - start
        print(
            response.status_code,
            round(elapsed * 1000, 2),
            "ms",
            len(response.content),
            "bytes",
            response.num_bytes_downloaded,
            "wire",
            response.headers.get("content-encoding", "identity"),
        )
        if response.status_code != 200:
            print("Retry-After present", "retry-after" in response.headers)
            return None
        start = time.perf_counter()
        data = response.json()
        print("parse ms", round((time.perf_counter() - start) * 1000, 3))
        return data
    except (httpx.HTTPError, ValueError) as exc:
        print(type(exc).__name__)
        return None


def normalize(row):
    if row["utc_offset_seconds"] != 0 or any(
        row["hourly_units"].get(k) != v for k, v in FIELDS.items()
    ):
        raise ValueError("Unexpected units or offset")
    hourly = row["hourly"]
    result = {}
    for stamp, wind, rain, showers, snow in zip(
        hourly["time"], *(hourly[k] for k in FIELDS), strict=True
    ):
        result[stamp + "Z"] = (
            wind,
            None if rain is None or showers is None else (rain + showers) / 25.4,
            None if snow is None else snow / 2.54,
        )
    return result


def weather(client):
    from services.weather_budget import pause_weather, weather_request

    def handle_limit(response):
        if response.status_code == 429:
            pause_weather(response.headers.get("Retry-After"))

    client.event_hooks["response"].append(handle_limit)
    try:
        _weather_batches(client, weather_request)
    finally:
        client.event_hooks["response"].remove(handle_limit)


def _weather_batches(client, weather_request):
    from services.fixture_provider import fixture_data

    cells = fixture_data()["grids"]["chicago"]["cells"]
    points = cells[:: len(cells) // 50]
    start = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    for n in (1, 5, 10, 25, 50):
        print("locations", n)
        with weather_request(n):
            data = fetch(
                client,
                "https://api.open-meteo.com/v1/forecast",
                latitude=",".join(str(p["lat"]) for p in points[:n]),
                longitude=",".join(str(p["lng"]) for p in points[:n]),
                hourly=",".join(FIELDS),
                wind_speed_unit="mph",
                precipitation_unit="mm",
                timezone="GMT",
                forecast_hours=52,
            )
        if not data:
            break
        series = [normalize(r) for r in (data if isinstance(data, list) else [data])]
        coverage = sum(
            all((start + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%MZ") in s for h in range(52))
            for s in series
        )
        print(
            "complete time axes",
            coverage,
            "nulls",
            sum(v is None for s in series for obs in s.values() for v in obs),
        )
        if coverage != n:
            break


def geo(client, key):
    seen = {}
    for q in (
        "Chicago, Illinois",
        "Dallas, Texas",
        "New York, New York",
        "Los Angeles, California",
        "Springfield",
        "Qzxvnnnnqq",
        "Chic",
        "Chicago, Illinois",
    ):
        time.sleep(0.25)
        print(q)
        data = fetch(
            client,
            "https://api.geoapify.com/v1/geocode/autocomplete",
            text=q,
            type="city",
            filter="countrycode:us",
            limit=5,
            format="json",
            apiKey=key,
        )
        if data is None:
            break
        for r in data["results"]:
            zone = r.get("timezone", {}).get("name")
            if zone:
                ZoneInfo(zone)
            ident = r.get("place_id")
            print(
                r.get("city"),
                r.get("state"),
                r.get("country_code"),
                r.get("lat"),
                r.get("lon"),
                zone,
                bool(ident),
                seen.setdefault((r.get("city"), r.get("state")), ident) == ident,
            )


def routes(client, key):
    departure = (datetime.now(UTC) + timedelta(hours=2)).replace(microsecond=0).isoformat()
    for a, b in [
        (CITIES[0], CITIES[1]),
        (CITIES[2], (38.9072, -77.0369)),
        (CITIES[3], (37.7749, -122.4194)),
    ]:
        print(a, b)
        data = fetch(
            client,
            f"https://api.tomtom.com/routing/1/calculateRoute/{a[0]},{a[1]}:{b[0]},{b[1]}/json",
            key=key,
            travelMode="truck",
            maxAlternatives=2,
            departAt=departure,
            traffic="true",
            computeTravelTimeFor="all",
            routeRepresentation="polyline",
            extendedRouteRepresentation="travelTime",
        )
        if data is None:
            break
        paths = set()
        for route in data["routes"]:
            s = route["summary"]
            points = route["legs"][0]["points"]
            paths.add(tuple((p["longitude"], p["latitude"]) for p in points))
            progress = route.get("progress", [])
            print(
                "vertices",
                len(points),
                "timings",
                len(progress),
                progress[-1:] and progress[-1].get("travelTimeInSeconds"),
                [
                    s.get(k)
                    for k in (
                        "lengthInMeters",
                        "travelTimeInSeconds",
                        "noTrafficTravelTimeInSeconds",
                        "historicTrafficTravelTimeInSeconds",
                        "liveTrafficIncidentsTravelTimeInSeconds",
                        "departureTime",
                    )
                ],
            )
        print("distinct", len(paths))


def maps(client):
    for style in ("positron", "liberty"):
        data = fetch(client, "https://tiles.openfreemap.org/styles/" + style)
        if data:
            print(style, len(data["layers"]))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("probe", choices=["weather", "geo", "routes", "maps", "zones", "cache"])
    parser.add_argument("--live", action="store_true")
    args = parser.parse_args()
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.development")
    django.setup()
    logging.disable(logging.CRITICAL)
    if args.probe in ("zones", "cache"):
        return {"zones": zones, "cache": cache_probe}[args.probe]()
    if not args.live:
        parser.error("external requests require --live")
    with httpx.Client(timeout=10, headers={"Accept-Encoding": "gzip"}) as client:
        if args.probe in ("geo", "routes"):
            key = os.getenv({"geo": "GEOAPIFY_API_KEY", "routes": "TOMTOM_API_KEY"}[args.probe])
            if not key:
                parser.error("Missing provider key")
            return {"geo": geo, "routes": routes}[args.probe](client, key)
        {"maps": maps, "weather": weather}[args.probe](client)


def zones():
    from common.validators import iana_timezone

    start = time.perf_counter()
    from timezonefinder import TimezoneFinder

    finder = TimezoneFinder()
    print("startup ms", 1000 * (time.perf_counter() - start))
    times = []
    for lat, lng in [*CITIES, (39.47, -87.6), (39.47, -87.4)]:
        for _ in range(100):
            start = time.perf_counter()
            zone = finder.timezone_at(lat=lat, lng=lng)
            times.append((time.perf_counter() - start) * 1e6)
        iana_timezone(zone)
        print(lat, lng, zone)
    print("median us", median(times))


def cache_probe():
    from django.conf import settings
    from django.core.cache import cache
    from redis import Redis

    config = settings.CACHES["default"]
    if not config["BACKEND"].endswith(".RedisCache"):
        raise ValueError("Redis required")
    db = Redis.from_url(config["LOCATION"])
    payload = {
        (datetime(2026, 1, 1, tzinfo=UTC) + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%MZ"): (
            10 + h / 10,
            h / 250,
            h / 200,
        )
        for h in range(49)
    }

    def measure(fn, *args):
        start = time.perf_counter()
        value = fn(*args)
        return value, round(1000 * (time.perf_counter() - start), 4)

    for n in (1, 50):
        key = f"bench:{uuid4()}"
        data = [{t: (w + i / 100, r, s) for t, (w, r, s) in payload.items()} for i in range(n)]
        try:
            print(
                n,
                "miss",
                measure(cache.get, key)[1],
                "write",
                measure(cache.set, key, data, 60)[1],
                "hit",
                measure(cache.get, key)[1],
            )
            print(
                "median write/read ms",
                median(measure(cache.set, key, data, 60)[1] for _ in range(30)),
                median(measure(cache.get, key)[1] for _ in range(30)),
            )
            print(
                "serialized/memory",
                db.strlen(cache.make_key(key)),
                db.memory_usage(cache.make_key(key)),
            )
        finally:
            cache.delete(key)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        raise SystemExit(type(exc).__name__) from None
