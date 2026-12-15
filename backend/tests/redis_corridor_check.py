"""Opt-in integration check. Run with an isolated temporary Redis instance."""

import asyncio
import multiprocessing
import os
import time
from datetime import UTC, datetime
from unittest.mock import patch
from uuid import uuid4

import django
import httpx


def worker(shared, output, trip, hour):
    from services.forecast import HOUR, Coordinate, floor_hour
    from services.weather import forecasts
    from services.weather_budget import _redis

    django.setup()
    start = floor_hour(datetime.now(UTC)) + HOUR

    async def respond(url, params):
        await asyncio.sleep(0.15)
        _redis().incr("test:phase11ef:provider_calls")
        return httpx.Response(
            200,
            json={
                "latitude": 34.125,
                "longitude": -87.875,
                "utc_offset_seconds": 0,
                "hourly_units": {
                    "time": "unixtime",
                    "wind_speed_10m": "mp/h",
                    "rain": "inch",
                    "showers": "inch",
                    "snowfall": "inch",
                },
                "hourly": {
                    "time": [int(start.timestamp()) + 3600 * i for i in range(52)],
                    "wind_speed_10m": [10] * 52,
                    "rain": [0] * 52,
                    "showers": [0] * 52,
                    "snowfall": [0] * 52,
                },
            },
        )

    shared.wait(timeout=10)
    with patch.object(httpx.AsyncClient, "get", side_effect=respond):
        forecast = forecasts([(Coordinate(34.125, -87.875), start)], start)
    from django.conf import settings
    from django.test import Client

    from services import corridor_weather

    original = corridor_weather.corridor_forecast

    def assemble(*args, **kwargs):
        _redis().incr("test:grid_builds")
        return original(*args, **kwargs)

    settings.LIVE_HEATMAP_ENABLED = True
    settings.HAULCAST_ROUTING_PROVIDER = "tomtom"
    settings.HAULCAST_WEATHER_PROVIDER = "openmeteo"
    settings.HEATMAP_MAX_CELLS = 16
    shared.wait(timeout=10)
    with (
        patch.object(corridor_weather, "corridor_forecast", side_effect=assemble),
        patch.object(corridor_weather, "heatmap_headroom", return_value=0),
    ):
        response = Client(HTTP_HOST="localhost").get(
            f"/api/v1/trips/{trip}/heatmap/", {"start": hour, "end": hour + 6}
        )
        assert response.status_code == 200
        grid = response.json()
        assert [f["hour"] for f in grid["frames"]] == list(range(hour, hour + 7))
    output.put(
        (forecast.stats.calls, forecast.observations[0].payload(), grid["grid_id"], grid["cells"])
    )


def check():
    from services.weather_budget import _redis

    db = _redis()
    assert db.dbsize() == 0, "Use an empty isolated Redis database"
    ctx = multiprocessing.get_context("spawn")
    shared, output = ctx.Barrier(7), ctx.Queue()
    from common.cache import save_snapshot

    trip = str(uuid4())
    save_snapshot(
        trip,
        dict(
            roads=[[(1, 50), (1.5, 50.5)]],
            load=0,
            expires=time.time() + 1800,
            departure=datetime.now(UTC),
            forecast={},
        ),
    )
    workers = [ctx.Process(target=worker, args=(shared, output, trip, i * 7)) for i in range(7)]
    for process in workers:
        process.start()
    try:
        results = [output.get(timeout=15) for _ in workers]
        assert sum(row[0] for row in results) == 1
        assert all(row[1:] == results[0][1:] for row in results)
        assert db.get("test:grid_builds") == b"1" and results[0][3]
        print("Seven public batches shared one synthetic grid initialization.")
        assert db.get("test:phase11ef:provider_calls") == b"1"
        print("Seven Django processes received identical forecasts with one provider request.")
    finally:
        for process in workers:
            process.join(2)
            if process.is_alive():
                process.terminate()
                process.join()
    assert all(process.exitcode == 0 for process in workers)


if __name__ == "__main__":
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.development")
    django.setup()
    check()
