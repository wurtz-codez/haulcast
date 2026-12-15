import time
from dataclasses import dataclass
from datetime import datetime

from redis.exceptions import RedisError

from services.corridor import CorridorUnavailable, Grid, corridor_grids
from services.forecast import HOUR, Observation, ceil_hour, floor_hour, utc
from services.weather import Stats, cached_series, forecasts
from services.weather_budget import heatmap_headroom

from .risk import classify
from .routing import instant


@dataclass(frozen=True, slots=True)
class Frame:
    timestamp: datetime
    observations: tuple[Observation | None, ...]


@dataclass(frozen=True, slots=True)
class CorridorForecast:
    grid: Grid
    frames: tuple[Frame, ...]
    stats: Stats
    assembly_ms: float


def corridor_forecast(roads, departure, *, budget=None, deadline=None):
    """Call separately from trip planning. Freeze all 49 frames together."""
    departure = utc(departure)
    deadline = deadline if deadline is not None else time.monotonic() + 8
    end = departure + 48 * HOUR
    headroom = heatmap_headroom()
    grid = None
    cached = {}
    cache_read_ms = 0.0
    for candidate in corridor_grids(roads, budget=budget):
        if time.monotonic() >= deadline:
            break
        grid = candidate
        before = time.monotonic()
        try:
            cached = cached_series(grid.cells, floor_hour(departure), ceil_hour(end))
        except (RedisError, OSError):
            cached = {}
        cache_read_ms += (time.monotonic() - before) * 1000
        if len(grid.cells) - len(cached) <= headroom:
            break
        if not headroom:
            # Keep useful cached coverage when cold requests cannot be admitted.
            break
    if grid is None:
        raise CorridorUnavailable("Corridor deadline exceeded")
    missing = [p for p in grid.cells if p not in cached]
    result = (
        forecasts([(p, end) for p in missing], departure, deadline=deadline, heatmap=True)
        if missing and len(missing) <= headroom
        else None
    )
    stats = result.stats if result else Stats(misses=len(missing))
    stats.hits += len(cached)
    stats.read_ms += cache_read_ms
    if missing and result is None:
        stats.errors.add("rate_limited")
    series = cached | (result.series if result else {})
    before = time.monotonic()
    frames = []
    for hour in range(49):
        timestamp = departure + hour * HOUR
        frames.append(
            Frame(
                timestamp,
                tuple(
                    series[p].lookup(timestamp, partial=True) if p in series else None
                    for p in grid.cells
                ),
            )
        )
    if any(
        obs is None or None in (obs.wind, obs.rain, obs.snow)
        for frame in frames
        for obs in frame.observations
    ):
        stats.errors.add("missing")
    return CorridorForecast(grid, tuple(frames), stats, (time.monotonic() - before) * 1000)


def categorical(dataset: CorridorForecast, load: float, trip_id: str) -> dict:
    grid = dataset.grid
    return dict(
        trip_id=trip_id,
        grid_id=grid.id,
        latitude_spacing=grid.latitude_spacing,
        longitude_spacing=grid.longitude_spacing,
        cells=[dict(id=str(i), lat=p.lat, lng=p.lng) for i, p in enumerate(grid.cells)],
        frames=[
            dict(
                hour=i,
                forecast_time=instant(frame.timestamp),
                risks=[classify(obs, load).level for obs in frame.observations],
            )
            for i, frame in enumerate(dataset.frames)
        ],
    )
