"""Opt-in cold/warm forecast checks. Use an isolated Redis database."""

import argparse
import os
import pickle
import time
from datetime import UTC, datetime

import django


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true", required=True)
    parser.parse_args()
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.development")
    django.setup()
    from services.fixture_provider import fixture_data
    from services.forecast import Coordinate
    from services.weather import forecasts

    points = fixture_data()["grids"]["chicago"]["cells"][::17]
    start = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    offset = 0
    for n in (1, 5, 10, 25, 50):
        requests = [(Coordinate(p["lat"], p["lng"]), start) for p in points[offset : offset + n]]
        offset += n
        for label in ("cold", "warm"):
            before = time.monotonic()
            result = forecasts(requests, start)
            print(
                n,
                label,
                round((time.monotonic() - before) * 1000, 2),
                result.stats,
                "pickle",
                len(pickle.dumps(result.series)),
                "hours",
                sum(len(s.samples) for s in result.series.values()),
                "gaps",
                sum(
                    None in (v.wind, v.rain, v.snow)
                    for s in result.series.values()
                    for v in s.samples.values()
                ),
                flush=True,
            )
            if not result.series or "rate_limited" in result.stats.errors:
                return


if __name__ == "__main__":
    main()
