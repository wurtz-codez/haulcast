"""Opt-in small provider journey or deterministic geography benchmark."""

import argparse
import os
import pickle
import time
import tracemalloc
from datetime import UTC, datetime, timedelta

import django


def synthetic():
    from services.corridor import corridor_grids
    from tests.test_corridor import ROADS

    for index, road in enumerate(ROADS):
        for budget in (50, 100, 150, 200):
            tracemalloc.start()
            start = time.perf_counter()
            grid = next(corridor_grids([road], budget=budget))
            peak = tracemalloc.get_traced_memory()[1]
            tracemalloc.stop()
            print(
                index,
                budget,
                len(grid.cells),
                round(grid.latitude_spacing, 4),
                round(grid.longitude_spacing, 4),
                round((time.perf_counter() - start) * 1000, 1),
                peak,
            )


def live():
    from django.conf import settings

    from services import geocoding, tomtom
    from services.checkpoints import sample_route
    from services.corridor_weather import categorical, corridor_forecast
    from services.planner import add_weather
    from services.weather import cache_key
    from services.weather_budget import _redis, heatmap_headroom

    if (
        settings.HAULCAST_GEOCODING_PROVIDER != "geoapify"
        or settings.HAULCAST_ROUTING_PROVIDER != "tomtom"
        or settings.HAULCAST_WEATHER_PROVIDER != "openmeteo"
    ):
        raise SystemExit("Select all live providers before running this probe.")
    if heatmap_headroom() < 20:
        raise SystemExit("Insufficient shared weather budget for the probe.")
    started = time.monotonic()
    points = [
        geocoding.search_locations(q)[0] for q in ("Chicago, Illinois", "Milwaukee, Wisconsin")
    ]
    geo_ms = (time.monotonic() - started) * 1000
    departure = (datetime.now(UTC) + timedelta(hours=2)).replace(second=0, microsecond=0)
    request = {
        k: dict(lat=p["lat"], lng=p["lng"])
        for k, p in zip(("origin", "destination"), points, strict=True)
    }
    request["departure_time"] = departure
    started = time.monotonic()
    routes, _ = tomtom.calculate(request)
    routing_ms = (time.monotonic() - started) * 1000
    result = dict(routes=[sample_route(r, 25, []) for r in routes], warnings=[])
    start = time.monotonic()
    add_weather(result, departure, start + 3)
    checkpoint_ms = (time.monotonic() - start) * 1000
    assert routes and all(p["weather"] for r in result["routes"] for p in r["checkpoints"])
    print(
        "Journey ms",
        round(geo_ms, 1),
        round(routing_ms, 1),
        round(checkpoint_ms, 1),
        len(routes),
        flush=True,
    )
    dataset = None
    for label in ("cold", "warm"):
        start = time.monotonic()
        snapshot = corridor_forecast([r.coordinates for r in routes], departure, budget=16)
        elapsed = (time.monotonic() - start) * 1000
        count = sum(x is not None for f in snapshot.frames for x in f.observations)
        keys = [f"haulcast:1:{cache_key(p)}" for p in snapshot.grid.cells]
        db = _redis()
        memory = sum(db.memory_usage(key) or 0 for key in keys)
        print(
            label,
            "ms",
            round(elapsed, 1),
            "grid",
            len(snapshot.grid.cells),
            snapshot.grid.latitude_spacing,
            snapshot.grid.longitude_spacing,
            "frames",
            len(snapshot.frames),
            "observations",
            count,
            "serialized",
            len(pickle.dumps(snapshot.frames)),
            "Redis",
            memory,
            "assembly ms",
            round(snapshot.assembly_ms, 1),
            snapshot.stats,
            flush=True,
        )
        frames = categorical(snapshot, 35000, "probe")["frames"]
        assert all(len(f["risks"]) == len(snapshot.grid.cells) for f in frames)
        print("risk levels", sorted({k for f in frames for k in f["risks"]}))
        assert len(snapshot.frames) == 49 and count
        if dataset:
            assert snapshot.grid == dataset.grid and snapshot.frames == dataset.frames
            assert snapshot.stats.calls == 0
        dataset = snapshot


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true")
    args = parser.parse_args()
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.development")
    django.setup()
    if args.live:
        live()
    else:
        synthetic()
