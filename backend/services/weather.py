"""Bulk weather retrieval. Deadlines are absolute time.monotonic() values."""

import asyncio
import logging
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime

import httpx
from django.conf import settings
from django.core.cache import cache
from redis.exceptions import RedisError

from services import openmeteo
from services.forecast import HOUR, Coordinate, Observation, Series, ceil_hour, floor_hour, utc

logger = logging.getLogger("common.weather")


@dataclass
class Stats:
    calls: int = 0
    units: int = 0
    hits: int = 0
    misses: int = 0
    wire_bytes: int = 0
    normalize_ms: float = 0
    read_ms: float = 0
    write_ms: float = 0
    errors: set[str] = field(default_factory=set)


@dataclass
class Forecast:
    observations: list[Observation | None]
    series: dict[Coordinate, Series]
    stats: Stats


def cache_key(point):
    return f"wx:v2:openmeteo:best_match:mph-inch:utc:{datetime.now(UTC):%Y%m%d}:{float(point.lat)!r}:{float(point.lng)!r}"


async def batches(points, start, end, deadline, heatmap, stats, found):
    size = settings.WEATHER_BATCH_SIZE
    queue = iter(points[i : i + size] for i in range(0, len(points), size))
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(settings.WEATHER_TIMEOUT_SECONDS, connect=1.5),
        headers={"Accept-Encoding": "gzip"},
    ) as client:

        async def worker():
            for batch in queue:
                if time.monotonic() >= deadline:
                    stats.errors.add("deadline")
                    return
                found.update(
                    await openmeteo.fetch(client, batch, start, end, deadline, heatmap, stats)
                )

        try:
            async with asyncio.timeout(deadline - time.monotonic()):
                await asyncio.gather(*(worker() for _ in range(settings.WEATHER_MAX_CONCURRENCY)))
        except TimeoutError:
            stats.errors.add("deadline")


def cached_series(points, start, end):
    keys = {p: cache_key(p) for p in points}
    rows = cache.get_many(list(keys.values()))
    return {p: rows[key] for p, key in keys.items() if key in rows and rows[key].covers(start, end)}


def retrieve(points, start, end, fetch_end, deadline, heatmap, stats, found):
    keys = {p: cache_key(p) for p in points}

    def read(group):
        before = time.monotonic()
        cached = cache.get_many([keys[p] for p in group])
        stats.read_ms += (time.monotonic() - before) * 1000
        for p in group:
            item = cached.get(keys[p])
            if item and item.covers(start, end):
                found[p] = item

    read(points)
    stats.hits = len(found)
    misses = [p for p in points if p not in found]
    stats.misses = len(misses)
    if not misses:
        return
    owners = []
    waiting = []
    try:
        for p in misses:
            if time.monotonic() >= deadline:
                stats.errors.add("deadline")
                break
            (owners if cache.add(keys[p] + ":lock", 1, 12) else waiting).append(p)
        if owners:
            read(owners)
            pending = [p for p in owners if p not in found]
            if pending and time.monotonic() < deadline:
                asyncio.run(batches(pending, start, fetch_end, deadline, heatmap, stats, found))
                values = {
                    keys[p]: found[p]
                    for p in pending
                    if p in found
                    and any(None not in (s.wind, s.rain, s.snow) for s in found[p].samples.values())
                }
                if values:
                    before = time.monotonic()
                    cache.set_many(values, timeout=settings.WEATHER_CACHE_TTL_SECONDS)
                    stats.write_ms += (time.monotonic() - before) * 1000
    finally:
        if owners:
            cache.delete_many([keys[p] + ":lock" for p in owners])
    while waiting and time.monotonic() < deadline:
        read(waiting)
        waiting = [p for p in waiting if p not in found]
        if waiting:
            time.sleep(0.03)
    if waiting:
        stats.errors.add("deadline")


def forecasts(
    requests: list[tuple[Coordinate, datetime]],
    departure: datetime,
    *,
    deadline=None,
    heatmap=False,
) -> Forecast:
    now = time.monotonic()
    limit = now + settings.WEATHER_TIMEOUT_SECONDS
    deadline = min(limit, deadline) if deadline is not None else limit
    departure = utc(departure)
    targets = [(p, utc(t)) for p, t in requests]
    if any(not isinstance(p, Coordinate) for p, _ in targets):
        raise ValueError("Expected a Coordinate")
    stats = Stats()
    found = {}
    today = floor_hour(datetime.now(UTC)).replace(hour=0)
    last = today + 383 * HOUR
    valid = [(p, t) for p, t in targets if today <= t <= last]
    if len(valid) < len(targets):
        stats.errors.add("out_of_range")
    if valid and deadline > now:
        start = max(today, floor_hour(min(departure, min(t for _, t in valid))))
        required = ceil_hour(max(t for _, t in valid))
        if today <= departure <= last:
            required = max(required, ceil_hour(departure) + 48 * HOUR)
        end = min(last, required)
        fetch_end = min(last, max(end, start + 51 * HOUR))
        points = list(dict.fromkeys(p for p, _ in valid))
        try:
            retrieve(points, start, end, fetch_end, deadline, heatmap, stats, found)
        except (RedisError, OSError):
            stats.errors.add("cache")
    elif valid:
        stats.errors.add("deadline")
    observations = [
        found[p].lookup(t) if p in found and today <= t <= last else None for p, t in targets
    ]
    if None in observations:
        stats.errors.add("missing")
    logger.info(
        "weather calls=%d units=%d hits=%d misses=%d elapsed_ms=%.1f errors=%s",
        stats.calls,
        stats.units,
        stats.hits,
        stats.misses,
        (time.monotonic() - now) * 1000,
        sorted(stats.errors),
    )
    return Forecast(observations, found, stats)
