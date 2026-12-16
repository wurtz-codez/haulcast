import asyncio
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock
from zoneinfo import ZoneInfo

import httpx
import pytest
from django.core.cache import cache
from redis.exceptions import ConnectionError

from services import openmeteo, weather_budget
from services.forecast import HOUR, Coordinate, floor_hour
from services.weather import forecasts

START = floor_hour(datetime.now(UTC)) + HOUR
A = Coordinate(41.88, -87.62)
B = Coordinate(32.78, -96.79)


def row(p=A, start=START, n=52):
    return dict(
        latitude=p.lat + 0.01,
        longitude=p.lng,
        utc_offset_seconds=0,
        hourly_units=dict(
            time="unixtime", wind_speed_10m="mp/h", rain="inch", showers="inch", snowfall="inch"
        ),
        hourly=dict(
            time=[int(start.timestamp()) + 3600 * i for i in range(n)],
            wind_speed_10m=list(range(n)),
            rain=[0.1] * n,
            showers=[0.05] * n,
            snowfall=[0.2] * n,
        ),
    )


@pytest.fixture(autouse=True)
def provider(monkeypatch):
    cache.clear()
    db = MagicMock()
    db.eval.return_value = 0
    monkeypatch.setattr(weather_budget, "_redis", lambda: db)
    mock = AsyncMock(return_value=httpx.Response(200, json=row()))
    monkeypatch.setattr(httpx.AsyncClient, "get", mock)
    yield mock, db
    cache.clear()


def run(*points, **kwargs):
    return forecasts([(p, START) for p in points], START, **kwargs)


def test_intervals():
    data = row()
    data["hourly"]["rain"][0] = 0
    data["hourly"]["showers"][0] = 0
    series = openmeteo.parse(data, [A])[A]
    assert series.grid != series.requested
    exact = series.lookup(START)
    assert exact.wind == exact.rain == 0
    obs = series.lookup(START + HOUR / 2)
    assert obs.wind == 0.5 and obs.rain == pytest.approx(0.15) and obs.snow == 0.2
    assert obs.source == START + HOUR and obs.target != obs.source
    assert series.lookup(START - HOUR / 2) is None
    assert series.lookup(START + 51 * HOUR) and series.lookup(START + 51.5 * HOUR) is None


def test_metric():
    data = row()
    data["hourly_units"].update(wind_speed_10m="km/h", rain="mm", showers="mm", snowfall="cm")
    obs = openmeteo.parse(data, [A])[A].lookup(START + HOUR)
    assert (
        obs.wind == 1 / 1.609344
        and obs.rain == pytest.approx(0.15 / 25.4)
        and obs.snow == 0.2 / 2.54
    )


@pytest.mark.parametrize("invalid", [None, -1, False, float("inf"), float("nan")])
def test_missing(invalid):
    data = row()
    data["hourly"]["showers"][0] = invalid
    assert openmeteo.parse(data, [A])[A].lookup(START) is None


def test_gaps_and_bounds():
    data = row()
    data["hourly"]["time"] = [x + (3600 if i else 0) for i, x in enumerate(data["hourly"]["time"])]
    series = openmeteo.parse(data, [A])[A]
    assert series.lookup(START + HOUR / 2) is None
    with pytest.raises(ValueError):
        series.lookup(datetime.now())
    with pytest.raises(ValueError):
        Coordinate(91, 0)
    with pytest.raises(ValueError):
        Coordinate(0, float("nan"))
    assert forecasts([(A, START + 500 * HOUR)], START).observations == [None]


def test_dst_and_midnight():
    start = datetime(2026, 11, 1, 4, tzinfo=UTC)
    series = openmeteo.parse(row(start=start), [A])[A]
    repeated = datetime(2026, 11, 1, 1, 30, tzinfo=ZoneInfo("America/Chicago"))
    assert series.lookup(repeated).wind == 2.5
    assert series.lookup(repeated.replace(fold=1)).wind == 3.5
    assert series.lookup(start + 19.5 * HOUR).source.day == 2


def test_alignment():
    assert not openmeteo.parse([row(B), row(A)], [A, B])
    assert not openmeteo.parse([row()], [A, B])
    assert not openmeteo.parse([row() | {"location_id": 1}, row(B)], [A, B])
    bad = row()
    bad["hourly_units"]["snowfall"] = "kg"
    assert list(openmeteo.parse([bad, row(B)], [A, B])) == [B]
    data = row()
    data["hourly"]["rain"].pop()
    assert not openmeteo.parse(data, [A])
    del data["hourly"]["wind_speed_10m"]
    assert not openmeteo.parse(data, [A])


def test_cache_and_order(provider, monkeypatch):
    mock, db = provider
    mock.return_value = httpx.Response(200, json=[row(B), row()])
    result = forecasts([(B, START), (A, START), (B, START + 2 * HOUR)], START)
    assert [r.wind for r in result.observations] == [0, 0, 2]
    assert result.stats.units == 2
    assert mock.call_args.kwargs["params"]["latitude"] == "32.78,41.88"
    assert run(A, B).stats.hits == 2
    db.eval.assert_called_once()
    now = time.time()
    monkeypatch.setattr(time, "time", lambda: now + 901)
    assert run(A, B).stats.misses == 2


def test_partial(settings, provider):
    settings.WEATHER_BATCH_SIZE = 1
    mock, _ = provider
    mock.side_effect = [httpx.Response(200, json=row()), httpx.Response(400)]
    result = run(A, B)
    assert result.observations[0] and result.observations[1] is None
    assert result.stats.calls == 2


@pytest.mark.parametrize("code", [400, 429, 500, 503, 200])
def test_failure(provider, code):
    mock, _ = provider
    mock.return_value = httpx.Response(
        code, text="bad", headers={"Retry-After": "30"} if code == 429 else {}
    )
    result = run(A)
    assert result.observations == [None]
    assert result.stats.units == (2 if code in (500, 503) else 1)
    mock.return_value = httpx.Response(200, json=row())
    assert run(A).stats.calls == 1


def test_deadline(provider):
    async def slow(*args, **kwargs):
        await asyncio.sleep(10)

    provider[0].side_effect = slow
    result = run(A, deadline=time.monotonic() + 0.1)
    assert "deadline" in result.stats.errors
    assert run(A, deadline=time.monotonic() - 1).stats.calls == 0


def test_quota(provider):
    mock, db = provider
    db.eval.return_value = 10
    assert "rate_limited" in run(A).stats.errors
    assert db.eval.call_args.args[-6:-3] == (540, 4500, 9000)
    run(A, heatmap=True)
    assert db.eval.call_args.args[-6:-3] == (216, 1800, 3600)
    db.eval.side_effect = ConnectionError()
    assert "quota_storage" in run(A).stats.errors
    mock.assert_not_called()


def test_retry(provider):
    mock, db = provider
    mock.side_effect = [httpx.ConnectTimeout("timeout"), httpx.Response(200, json=row())]
    assert run(A).stats.units == 2
    assert db.eval.call_count == 2


def test_stampede(provider):
    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(run, [A] * 4))
    assert all(r.observations[0] for r in results)
    provider[0].assert_awaited_once()


@pytest.mark.parametrize("size", [110, 302, 200, 502])
def test_workload(size, provider):
    active = peak = 0

    async def respond(url, params):
        nonlocal active, peak
        active += 1
        peak = max(active, peak)
        await asyncio.sleep(0.01)
        data = [row(Coordinate(float(lat), 1)) for lat in params["latitude"].split(",")]
        active -= 1
        return httpx.Response(200, json=data)

    provider[0].side_effect = respond
    points = [Coordinate(i / 100, 1) for i in range(size)]
    before = time.monotonic()
    result = run(*points)
    elapsed = time.monotonic() - before
    print(size, peak, result.stats.calls, round(elapsed * 1000, 1))
    assert all(result.observations) and peak == 3
    assert result.stats.calls == (size + 49) // 50 and result.stats.units == size
    assert run(*points).stats.hits == size


def test_reuse_later_departure(provider):
    run(A)
    assert forecasts([(A, START + 2 * HOUR)], START + 2 * HOUR).stats.hits == 1
    provider[0].assert_awaited_once()


def test_oversize_split(provider):
    mock, _ = provider
    mock.side_effect = [
        httpx.Response(414),
        httpx.Response(200, json=row()),
        httpx.Response(200, json=row(B)),
    ]
    result = run(A, B)
    assert result.stats.units == 4 and all(result.observations)


def test_expired_provider_window(provider):
    assert forecasts([(A, START - 48 * HOUR)], START - 48 * HOUR).observations == [None]
    provider[0].assert_not_called()


def test_live_plan_risk(provider, client, settings, monkeypatch):
    from services import tomtom
    from services.routing import Route

    settings.HAULCAST_ROUTING_PROVIDER = "tomtom"
    settings.HAULCAST_WEATHER_PROVIDER = "openmeteo"
    B = Coordinate(41.90, -87.60)
    routes = [
        Route(k, k, ((A.lng, A.lat), (B.lng, B.lat)), 3000, seconds, START, (), (), (), ())
        for k, seconds in [("A", 3600), ("B", 5400)]
    ]
    monkeypatch.setattr(tomtom, "calculate", lambda request: (routes, []))
    provider[0].return_value = httpx.Response(200, json=[row(), row(B)])
    payload = dict(
        origin=dict(lat=A.lat, lng=A.lng),
        destination=dict(lat=B.lat, lng=B.lng),
        departure_time=START.isoformat(),
        origin_timezone="UTC",
        load_weight_lbs=0,
        interval_miles=25,
    )

    def plan():
        response = client.post("/api/v1/trips/plan/", payload, content_type="application/json")
        assert response.status_code == 200
        return response.json()

    result = plan()
    assert result["recommended_route_id"] == "A" and result["forecast_updated_at"]
    assert [r["checkpoints"][-1]["weather"]["wind_mph"] for r in result["routes"]] == [1, 1.5]
    assert all(
        r["summary"]["average_risk"] == 2
        and r["summary"]["eligible"]
        and r["segments"][0]["risk"] == "moderate"
        for r in result["routes"]
    )
    payload["load_weight_lbs"] = 30000
    assert plan()["forecast_updated_at"] == result["forecast_updated_at"]
    provider[0].assert_awaited_once()
    cache.clear()
    provider[0].return_value = httpx.Response(400)
    failed = plan()
    assert failed["routes"] and failed["forecast_updated_at"] is None


def test_failed_batch_releases_cache_lock(provider):
    mock, _ = provider
    mock.side_effect = [httpx.Response(400), httpx.Response(200, json=row())]
    assert run(A).observations == [None]
    assert run(A).observations[0] is not None
    assert mock.await_count == 2


def test_known_precipitation_survives_missing_showers():
    from services.risk import classify

    data = row()
    data["hourly"]["rain"][0] = 1.001
    data["hourly"]["showers"][0] = None
    observation = openmeteo.parse(data, [A])[A].lookup(START, partial=True)
    assert observation.payload() is None
    assert classify(observation, 0).level == "no-travel"


def test_quota_preserves_all_checkpoints(provider, monkeypatch, settings):
    from services import planner
    from services.routing import Route

    settings.HAULCAST_ROUTING_PROVIDER = "tomtom"
    settings.HAULCAST_WEATHER_PROVIDER = "openmeteo"
    settings.WEATHER_BATCH_SIZE = 1
    settings.WEATHER_MAX_CONCURRENCY = 1
    provider[1].eval.side_effect = [0, 60, 60]
    route = Route(
        "A", "A", ((A.lng, A.lat), (A.lng, A.lat + 0.25)), 28000, 1800, START, (), (), (), ()
    )
    monkeypatch.setattr(planner.tomtom, "calculate", lambda request: ([route], []))
    result = planner.plan_trip(dict(departure_time=START, interval_miles=10, load_weight_lbs=0))
    points = result["routes"][0]["checkpoints"]
    assert [p["risk"] for p in points] == ["moderate", "unknown", "unknown"]
    assert points[1]["distance_miles"] == 10
    assert "Weather quota reached." in result["warnings"] and result["recommended_route_id"] is None


def test_grid_reuses_series_across_loads(provider, settings, monkeypatch):
    from services import corridor_weather

    settings.HEATMAP_MAX_CELLS = 16
    monkeypatch.setattr(corridor_weather, "heatmap_headroom", lambda: 200)

    async def respond(url, params):
        rows = []
        for lat, lng in zip(
            params["latitude"].split(","), params["longitude"].split(","), strict=True
        ):
            item = row(Coordinate(float(lat), float(lng)))
            item["hourly"]["wind_speed_10m"] = [45] * 52
            rows.append(item)
        return httpx.Response(200, json=rows)

    provider[0].side_effect = respond
    roads = [[(-88, 40), (-87, 41)]]
    for weight, level in [
        (0, "severe"),
        (30000, "severe"),
        (30001, "no-travel"),
        (40000, "no-travel"),
        (40001, "no-travel"),
    ]:
        dataset = corridor_weather.corridor_forecast(roads, START)
        result = corridor_weather.categorical(dataset, weight, str(weight))
        assert len(result["frames"]) == 49 and result["cells"]
        assert all(set(frame["risks"]) == {level} for frame in result["frames"])
    provider[0].assert_awaited_once()


def test_absent_column_preserves_known_hazard():
    from services.risk import classify

    data = row()
    del data["hourly"]["snowfall"], data["hourly_units"]["snowfall"]
    data["hourly"]["wind_speed_10m"][:2] = [55, 12]
    series = openmeteo.parse(data, [A])[A]
    assert series.lookup(START) is None
    assert classify(series.lookup(START, partial=True), 0).level == "no-travel"
    assert classify(list(series.samples.values())[1], 0).level == "unknown"
