import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from unittest.mock import Mock
from uuid import uuid4

import pytest
from django.core.cache import cache
from django.test import Client

from common.cache import load_snapshot
from services import corridor_weather, planner
from services.forecast import HOUR, Observation, Sample, Series
from services.risk import classify
from services.routing import Route, instant
from services.weather import Forecast, Stats


def test_public_grid(settings, monkeypatch):
    settings.LIVE_HEATMAP_ENABLED = True
    settings.HAULCAST_ROUTING_PROVIDER = "tomtom"
    settings.HAULCAST_WEATHER_PROVIDER = "openmeteo"
    departure = datetime(2027, 3, 14, 7, 0, tzinfo=UTC)
    sample = Sample(48, 0, 0)

    def fetch(requests, *args, **kwargs):
        time.sleep(0.1)
        samples = {departure + i * HOUR: sample for i in range(50)}
        samples[departure + 2 * HOUR] = Sample(None, 0, 4)
        samples[departure + 3 * HOUR] = Sample(None, 0, 0)
        return Forecast([], {p: Series(p, p, departure, samples) for p, _ in requests}, Stats())

    provider = Mock(side_effect=fetch)
    monkeypatch.setattr(corridor_weather, "forecasts", provider)
    monkeypatch.setattr(corridor_weather, "heatmap_headroom", lambda: 200)
    route = Route("A", "A", ((1, 50), (1.5, 50.5)), 66000, 3600, departure, (), (), (), ())
    monkeypatch.setattr(planner.tomtom, "calculate", lambda request: ([route], []))

    def checkpoints(requests, *args, **kwargs):
        return Forecast([Observation(t, t, t, 48, 0, 0) for _, t in requests], {}, Stats())

    monkeypatch.setattr(planner, "forecasts", checkpoints)
    for load in (30000, 30001):
        result = planner.plan_trip(
            dict(departure_time=departure, interval_miles=25, load_weight_lbs=load)
        )
        assert result["heatmap_available"]
        trip = result["trip_id"]
        assert provider.call_count == load - 30000
        assert result["recommended_route_id"] == ("A" if load == 30000 else None)
        path = f"/api/v1/trips/{trip}/heatmap/"

        def batch(start):
            return Client().get(path, {"start": start, "end": start + 6}).json()

        with ThreadPoolExecutor(7) as pool:
            results = list(pool.map(batch, range(0, 49, 7)))
        assert "roads" not in load_snapshot(trip)
        with monkeypatch.context() as m:
            m.setattr(time, "time", lambda now=time.time(): now + 901)
            full = Client().get(path).json()
        assert full["frames"][0]["risks"][0] == result["routes"][0]["checkpoints"][0]["risk"]
        assert full["latitude_spacing"] > 0 and full["longitude_spacing"] > 0
        assert full["frames"] == [f for part in results for f in part["frames"]]
        assert full["cells"] and all(
            part["grid_id"] == full["grid_id"] and part["cells"] == full["cells"]
            for part in results
        )
        for i, f in enumerate(full["frames"]):
            assert f["hour"] == i and f["forecast_time"] == instant(departure + i * HOUR)
            expected = {2: "no-travel", 3: "unknown"}.get(i, classify(sample, load).level)
            assert f["risks"] == [expected] * len(full["cells"])
        cache.delete(f"trip:{trip}")
        assert Client().get(path).status_code == 404
    assert provider.call_count == 2


def test_failed_initialization_releases_lease(monkeypatch):
    from services.corridor import CorridorUnavailable

    trip = str(uuid4())
    snapshot = dict(roads=[], departure=datetime.now(UTC), load=0, expires=time.time() + 60)
    monkeypatch.setattr(
        corridor_weather, "corridor_forecast", Mock(side_effect=CorridorUnavailable())
    )
    with pytest.raises(CorridorUnavailable):
        planner.initialize_grid(trip, snapshot)
    assert cache.get(f"grid:{trip}:lock") is None
    assert cache.get(f"grid:{trip}") is None


def test_expired_writer_cannot_publish_or_release_new_lease(monkeypatch):
    from common.exceptions import ProviderUnavailable

    trip = str(uuid4())
    snapshot = dict(roads=[], departure=datetime.now(UTC), load=0, expires=time.time() + 60)
    key = f"grid:{trip}"

    def replaced(*args, **kwargs):
        cache.set(key + ":lock", "new owner", 12)
        return {}

    monkeypatch.setattr(corridor_weather, "corridor_forecast", replaced)
    monkeypatch.setattr(corridor_weather, "categorical", lambda *args: {"frames": []})
    with pytest.raises(ProviderUnavailable):
        planner.initialize_grid(trip, snapshot)
    assert cache.get(key) is None
    assert cache.get(key + ":lock") == "new owner"
