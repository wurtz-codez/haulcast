"""Opt-in integration check. Run with an isolated temporary Redis instance."""

import asyncio
import multiprocessing
import os
from datetime import UTC, datetime
from unittest.mock import patch

import django
import httpx


def worker(shared, output):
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
    output.put((forecast.stats.calls, forecast.observations[0].payload()))


def check():
    from services.weather_budget import _redis

    db = _redis()
    assert db.dbsize() == 0, "Use an empty isolated Redis database"
    ctx = multiprocessing.get_context("spawn")
    shared, output = ctx.Barrier(7), ctx.Queue()
    workers = [ctx.Process(target=worker, args=(shared, output)) for _ in range(7)]
    for process in workers:
        process.start()
    try:
        results = [output.get(timeout=15) for _ in workers]
        assert sum(calls for calls, _ in results) == 1
        assert all(payload == results[0][1] for _, payload in results)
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
