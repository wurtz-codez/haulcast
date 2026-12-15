from datetime import UTC, datetime, timedelta
from unittest.mock import Mock

import pytest
from shapely import union_all
from shapely.geometry import box

from services import corridor_weather
from services.corridor import CorridorUnavailable, buffered_corridor, corridor_grids
from services.forecast import HOUR, Sample, Series
from services.weather import Forecast, Stats

ROADS = [
    [(-87.63, 41.88), (-89.65, 39.78), (-90.20, 38.63), (-92.29, 34.75), (-96.80, 32.78)],
    [(-74.01, 40.71), (-75.17, 39.95), (-76.61, 39.29), (-77.04, 38.91)],
    [(-118.24, 34.05), (-119.02, 35.37), (-120.48, 37.30), (-122.42, 37.77)],
    [(1, 50), (1.003, 50.004)],
    [(-122, 48), (-107, 41), (-84, 34), (-80, 26)],
]


@pytest.mark.parametrize("road", ROADS)
@pytest.mark.parametrize("budget", [50, 100, 150, 200])
def test_coverage(road, budget):
    alternative = [road[0], (road[1][0] + 0.03, road[1][1] + 0.03), *road[2:]]
    roads = [road, alternative]
    grid = next(corridor_grids(roads, budget=budget))
    assert len(grid.cells) == len(set(grid.cells)) <= budget
    assert grid == next(corridor_grids([alternative, road, road[::-1]], budget=budget))
    footprint = union_all(
        [
            box(
                p.lng - grid.longitude_spacing / 2,
                p.lat - grid.latitude_spacing / 2,
                p.lng + grid.longitude_spacing / 2,
                p.lat + grid.latitude_spacing / 2,
            )
            for p in grid.cells
        ]
    )
    corridor = buffered_corridor(roads, 20)
    assert corridor.difference(footprint.buffer(1e-10)).area < 1e-8


def test_dateline_and_narrow_corridor():
    grid = next(corridor_grids([[(179, 52), (-179, 52)]], radius=1, budget=50))
    assert all(abs(p.lng) > 177 for p in grid.cells)
    assert any(p.lng < 0 for p in grid.cells) and any(p.lng > 0 for p in grid.cells)


def test_invalid_and_single():
    with pytest.raises(CorridorUnavailable):
        next(corridor_grids([[(0, 91), (0, 90)], [(1, 1)]]))
    assert next(corridor_grids([ROADS[3], [(0, 91)]])) == next(corridor_grids([ROADS[3]]))


def test_frames_and_quota(monkeypatch):
    departure = datetime(2026, 11, 1, 5, 30, tzinfo=UTC)
    monkeypatch.setattr(corridor_weather, "heatmap_headroom", lambda: 12)
    monkeypatch.setattr(corridor_weather, "cached_series", lambda *args: {})

    def get(requests, departure, **options):
        assert options["heatmap"] and len(requests) <= 12
        assert all(t == departure + 48 * HOUR for _, t in requests)
        p = requests[0][0]
        return Forecast(
            [],
            {
                p: Series(
                    p,
                    p,
                    departure,
                    {(departure + i * HOUR).replace(minute=0): Sample(i, 0, 0) for i in range(50)},
                )
            },
            Stats(calls=1, units=len(requests)),
        )

    fetch = Mock(side_effect=get)
    monkeypatch.setattr(corridor_weather, "forecasts", fetch)
    snapshot = corridor_weather.corridor_forecast([ROADS[0]], departure, budget=50)
    assert len(snapshot.frames) == 49
    assert snapshot.frames[-1].timestamp == departure + timedelta(hours=48)
    assert len(snapshot.frames[0].observations) == len(snapshot.grid.cells)
    assert snapshot.frames[0].observations[0].wind == 0.5
    assert snapshot.stats.errors == {"missing"}
    assert len([f for start in range(0, 49, 7) for f in snapshot.frames[start : start + 7]]) == 49
    fetch.assert_called_once()


def test_quota_exhausted_uses_cache(monkeypatch):
    departure = datetime(2026, 11, 1, tzinfo=UTC)
    monkeypatch.setattr(corridor_weather, "heatmap_headroom", lambda: 0)

    def cached(points, *args):
        p = points[0]
        return {p: Series(p, p, departure, {departure: Sample(10, 0, 0)})}

    monkeypatch.setattr(corridor_weather, "cached_series", cached)
    fetch = Mock()
    monkeypatch.setattr(corridor_weather, "forecasts", fetch)
    result = corridor_weather.corridor_forecast([ROADS[0]], departure, budget=50)
    assert result.frames[0].observations[0].wind == 10
    assert result.frames[-1].observations[0] is None
    assert "rate_limited" in result.stats.errors
    fetch.assert_not_called()


def test_independent_live_heatmap_keeps_public_fallback(client, settings, monkeypatch):
    from services import planner
    from services.routing import Route

    settings.HAULCAST_ROUTING_PROVIDER = "tomtom"
    settings.HAULCAST_WEATHER_PROVIDER = "disabled"
    departure = datetime(2027, 1, 1, tzinfo=UTC)
    route = Route("a", "Route A", tuple(ROADS[0]), 1500000, 3600, departure, (), (), (), ())
    monkeypatch.setattr(planner.tomtom, "calculate", lambda request: ([route], []))
    payload = dict(
        origin=dict(lat=41.88, lng=-87.63),
        destination=dict(lat=32.78, lng=-96.8),
        departure_time=departure.isoformat(),
        origin_timezone="UTC",
        load_weight_lbs=0,
        interval_miles=10,
    )
    response = client.post("/api/v1/trips/plan/", payload, content_type="application/json")
    trip = response.json()
    assert response.status_code == 200 and trip["recommended_route_id"] is None
    assert len(trip["routes"][0]["checkpoints"]) == 95
    base = f"/api/v1/trips/{trip['trip_id']}/heatmap/"
    from concurrent.futures import ThreadPoolExecutor

    from django.test import Client

    def batch(start):
        response = Client().get(base, {"start": start, "end": start + 6})
        assert response.status_code == 200
        return response.json()

    with ThreadPoolExecutor(7) as pool:
        results = list(pool.map(batch, range(0, 49, 7)))
    assert all(result == results[0] for result in results)
    assert results[0]["frames"] == results[0]["cells"] == []
    from django.core.cache import cache

    cache.delete(f"trip:{trip['trip_id']}")
    assert client.get(base).status_code == 404


def test_buffer_radius_in_statute_miles():
    from pyproj import Geod
    from shapely.geometry import Point

    road = [(-87.6, 42), (-87.5, 42)]
    corridor = buffered_corridor([road], 20)
    geod = Geod(ellps="WGS84")
    for bearing in (0, 180, 270):
        inside = geod.fwd(*road[0], bearing, 19 * 1609.344)[:2]
        outside = geod.fwd(*road[0], bearing, 21 * 1609.344)[:2]
        assert corridor.covers(Point(inside))
        assert not corridor.covers(Point(outside))


def test_three_distinct_alternatives_share_grid():
    road = ROADS[0]
    alternatives = [
        road,
        [road[0], (-91.5, 39), road[-1]],
        [road[0], (-88.3, 36), road[-1]],
    ]
    grid = next(corridor_grids(alternatives, budget=100))
    assert grid == next(corridor_grids(alternatives[::-1], budget=100))
    radius_x, radius_y = grid.longitude_spacing / 2, grid.latitude_spacing / 2
    footprint = union_all(
        [
            box(p.lng - radius_x, p.lat - radius_y, p.lng + radius_x, p.lat + radius_y)
            for p in grid.cells
        ]
    )
    expected = buffered_corridor(alternatives, 20)
    assert expected.difference(footprint.buffer(1e-10)).area < 1e-8
