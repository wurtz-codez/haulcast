import asyncio
import math
import time
from datetime import UTC, datetime

import httpx
from django.conf import settings
from rest_framework.exceptions import Throttled

from common.exceptions import ProviderUnavailable
from services.forecast import Coordinate, Sample, Series
from services.weather_budget import pause_weather, weather_request

FIELDS = ("wind_speed_10m", "rain", "showers", "snowfall")
UNITS = (
    {"mp/h": 1, "mph": 1, "km/h": 1.609344},
    {"inch": 1, "mm": 25.4},
    {"inch": 1, "mm": 25.4},
    {"inch": 1, "cm": 2.54},
)


def measure(value, divisor):
    if type(value) in (int, float) and math.isfinite(value) and value >= 0:
        return value / divisor
    return None


def parse_row(row, point, retrieved):
    grid = Coordinate(row["latitude"], row["longitude"])
    units = row["hourly_units"]
    hourly = row["hourly"]
    times = hourly["time"]
    if (
        row["utc_offset_seconds"] != 0
        or units["time"] != "unixtime"
        or not isinstance(times, list)
        or not times
    ):
        raise ValueError
    if not isinstance(hourly, dict) or not any(k in hourly for k in FIELDS):
        raise ValueError
    # An omitted variable must not erase a known hazard in another column.
    factors = [
        table[units[key]] if key in hourly else 1 for key, table in zip(FIELDS, UNITS, strict=True)
    ]
    columns = [hourly[k] if k in hourly else [None] * len(times) for k in FIELDS]
    if not all(isinstance(col, list) and len(col) == len(times) for col in columns):
        raise ValueError
    samples = {}
    previous = None
    for i, stamp in enumerate(times):
        if type(stamp) is not int or stamp % 3600 or (previous is not None and stamp <= previous):
            raise ValueError
        previous = stamp
        wind, rain, showers, snow = [
            measure(c[i], f) for c, f in zip(columns, factors, strict=True)
        ]
        liquid = None if rain is None or showers is None else measure(rain + showers, 1)
        samples[datetime.fromtimestamp(stamp, UTC)] = Sample(
            wind, liquid, snow, (rain if rain is not None else showers) if liquid is None else None
        )
    return Series(point, grid, retrieved, samples)


def parse(data, points):
    rows = data if isinstance(data, list) else [data]
    if len(rows) != len(points):
        return {}
    retrieved = datetime.now(UTC)
    results = {}
    for i, (row, point) in enumerate(zip(rows, points, strict=True)):
        try:
            if not isinstance(row, dict) or row.get("location_id", i) != i:
                return {}
            series = parse_row(row, point, retrieved)
            # Grid cells may be offset. Reject distant permutations even without IDs.
            delta = abs(series.grid.lng - point.lng)
            if abs(series.grid.lat - point.lat) > 1 or min(delta, 360 - delta) > 1:
                continue
            results[point] = series
        except (ValueError, TypeError, KeyError, OverflowError, OSError):
            continue
    return results


async def fetch(client, points, start, end, deadline, heatmap, stats):
    params = {
        "latitude": ",".join(str(p.lat) for p in points),
        "longitude": ",".join(str(p.lng) for p in points),
        "hourly": ",".join(FIELDS),
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "timezone": "UTC",
        "timeformat": "unixtime",
        "start_hour": start.strftime("%Y-%m-%dT%H:%M"),
        "end_hour": end.strftime("%Y-%m-%dT%H:%M"),
    }
    weight = max(1, math.ceil(((end - start).total_seconds() / 3600 + 1) / 336))
    for attempt in range(2):
        if time.monotonic() >= deadline:
            stats.errors.add("deadline")
            return {}
        try:
            with weather_request(len(points), heatmap=heatmap, weight=weight):
                stats.calls += 1
                stats.units += len(points) * weight
                response = await client.get(
                    settings.OPENMETEO_BASE_URL + "/forecast", params=params
                )
                status = response.status_code
                stats.wire_bytes += response.num_bytes_downloaded
                if status == 429 or (status >= 500 and "retry-after" in response.headers):
                    pause_weather(response.headers.get("retry-after"))
                    stats.errors.add("rate_limited")
                    return {}
        except Throttled:
            stats.errors.add("rate_limited")
            return {}
        except ProviderUnavailable:
            stats.errors.add("quota_storage")
            return {}
        except httpx.HTTPError:
            status = 0
        if status == 200:
            before = time.monotonic()
            try:
                result = parse(response.json(), points)
            except ValueError:
                result = {}
            stats.normalize_ms += (time.monotonic() - before) * 1000
            if len(result) != len(points):
                stats.errors.add("invalid_response")
            return result
        if status == 414 and len(points) > 1:
            mid = len(points) // 2
            result = {}
            for part in (points[:mid], points[mid:]):
                result.update(await fetch(client, part, start, end, deadline, heatmap, stats))
            return result
        if status not in (0, 500, 502, 503, 504) or attempt or deadline - time.monotonic() < 0.6:
            stats.errors.add(f"http_{status}" if status else "network")
            return {}
        await asyncio.sleep(0.12)
