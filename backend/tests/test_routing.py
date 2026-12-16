from datetime import UTC, datetime
from unittest.mock import Mock

import httpx
import pytest
from django.core.cache import cache

from common.cache import load_snapshot
from services import tomtom

PLAN = "/api/v1/trips/plan/"
BODY = dict(
    origin={"lat": 40, "lng": -88},
    destination={"lat": 41, "lng": -87},
    departure_time="2027-03-14T01:30:00-06:00",
    origin_timezone="America/Chicago",
    load_weight_lbs=35000,
    interval_miles=25,
)
START = datetime(2027, 3, 14, 7, 30, tzinfo=UTC)


def route(mid=40.5):
    summary = dict(lengthInMeters=160934, travelTimeInSeconds=7200)
    points = [dict(latitude=y, longitude=x) for x, y in [(-88, 40), (-87.5, mid), (-87, 41)]]
    return dict(
        summary=summary,
        legs=[dict(points=points, summary=summary)],
        progress=[
            dict(pointIndex=0, distanceInMeters=0, travelTimeInSeconds=0),
            dict(pointIndex=2, distanceInMeters=160934, travelTimeInSeconds=7200),
        ],
    )


@pytest.fixture(autouse=True)
def api(settings, monkeypatch):
    cache.clear()
    settings.HAULCAST_ROUTING_PROVIDER = "tomtom"
    settings.TOMTOM_API_KEY = "test-secret"
    mock = Mock(return_value=httpx.Response(200, json={"routes": [route()]}))
    monkeypatch.setattr(tomtom.client, "get", mock)
    yield mock
    cache.clear()


def plan(client, **kwargs):
    return client.post(PLAN, BODY | kwargs, content_type="application/json")


@pytest.mark.parametrize("n", [0, 1, 2, 3])
def test_plan(client, api, n):
    routes = [route(40.5 + i / 10) for i in range(n)]
    api.return_value = httpx.Response(200, json={"routes": routes + routes})
    result = plan(client)
    assert result.status_code == 200
    data = result.json()
    assert len(data["routes"]) == n
    assert len({r["id"] for r in data["routes"]}) == n
    assert data["forecast_updated_at"] is data["recommended_route_id"] is None
    assert "trip" not in load_snapshot(data["trip_id"])
    heat = client.get(f"/api/v1/trips/{data['trip_id']}/heatmap/").json()
    assert heat["frames"] == heat["cells"] == []
    api.assert_called_once()
    assert "40.0,-88.0:41.0,-87.0" in api.call_args.args[0]
    params = api.call_args.kwargs["params"]
    assert params["departAt"] == "2027-03-14T07:30:00Z"
    assert not data["heatmap_available"]
    assert params["routeRepresentation"] == "encodedPolyline"
    assert params["travelMode"] == "truck" and params["maxAlternatives"] == 2
    assert params["extendedRouteRepresentation"] == ["distance", "travelTime"]
    assert "vehicleWeight" not in params
    for r in data["routes"]:
        assert r["geometry"]["coordinates"][0] == [-88, 40]
        assert r["distance_miles"] == pytest.approx(160934 / 1609.344)
        assert r["duration_seconds"] == 7200
        assert r["arrival_utc"] == "2027-03-14T09:30:00Z"
        assert len(r["segments"]) == 4
        assert all(
            xy in [v for seg in r["segments"] for v in seg["geometry"]["coordinates"]]
            for xy in r["geometry"]["coordinates"]
        )
        assert all(p["weather"] is None and p["risk"] == "unknown" for p in r["checkpoints"])
        assert r["summary"]["unknown_miles"] == r["distance_miles"]
        assert not any(r["summary"]["miles_by_level"].values())
        assert r["summary"]["average_risk"] is None and not r["summary"]["eligible"]


def test_midnight(client):
    data = plan(client, departure_time="2027-12-31T17:30:00-06:00").json()
    assert data["routes"][0]["arrival_utc"] == "2028-01-01T01:30:00Z"


def test_legs_and_sparse_progress():
    raw = route()
    a, b, c = raw["legs"][0]["points"]
    half = dict(lengthInMeters=80467, travelTimeInSeconds=3600)
    raw["legs"] = [dict(points=[a, a, b], summary=half), dict(points=[b, c], summary=half)]
    raw["progress"][-1]["pointIndex"] = 3
    r = tomtom.normalize_route(raw, START, "A")
    assert r.legs[0].end == r.legs[1].start == 1
    assert len(r.coordinates) == 3 and r.needs_interpolation
    assert (
        r.progress[-1].index == 2
        and r.progress[-1].seconds == 7200
        and r.progress[-1].meters == 160934
    )


@pytest.mark.parametrize("progress", [None, [], [dict(pointIndex=2, travelTimeInSeconds=7300)]])
def test_missing_progress(progress):
    r = tomtom.normalize_route(route() | {"progress": progress}, START, "A")
    assert r.needs_interpolation and r.warnings


@pytest.mark.parametrize("code", ["NO_ROUTE_FOUND", "MAP_MATCHING_FAILURE"])
def test_unreachable(client, api, code):
    api.return_value = httpx.Response(400, json={"detailedError": {"code": code}})
    assert plan(client).json()["routes"] == []


@pytest.mark.parametrize("status", [401, 403, 429, 503, 200, 400])
def test_failures(client, api, status):
    api.return_value = httpx.Response(status, text="test-secret")
    response = plan(client)
    assert response.status_code == (429 if status == 429 else 503)
    assert "test-secret" not in str(response.json())
    assert api.call_count == (2 if status == 503 else 1)


def test_missing_key(client, api, settings):
    settings.TOMTOM_API_KEY = ""
    assert plan(client).status_code == 503
    api.assert_not_called()


def test_timeout(client, api):
    api.side_effect = httpx.ReadTimeout("test-secret")
    assert plan(client).status_code == 503
    assert api.call_count == 2


def test_partial(client, api):
    bad = route()
    bad["legs"][0]["points"][1]["longitude"] = 181
    api.return_value = httpx.Response(200, json={"routes": [bad]})
    assert plan(client).status_code == 503
    api.return_value = httpx.Response(200, json={"routes": [bad, route()]})
    assert len(plan(client).json()["routes"]) == 1


def test_retry_after_is_shared(client, api):
    api.return_value = httpx.Response(429, headers={"Retry-After": "90"})
    assert plan(client)["Retry-After"] == "90"
    assert plan(client).status_code == 429
    api.assert_called_once()


def test_bad_input(client, api):
    api.return_value = httpx.Response(400, json={"detailedError": {"code": "BAD_INPUT"}})
    assert plan(client).status_code == 400


def test_retry_then_success(client, api):
    api.side_effect = [httpx.Response(503), httpx.Response(200, json={"routes": [route()]})]
    response = plan(client)
    assert response.status_code == 200 and response["Cache-Control"] == "no-store"
    assert api.call_count == 2


def test_concurrent_duplicate(client, api):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event

    from django.test import Client

    entered, release = Event(), Event()

    def respond(*args, **kwargs):
        entered.set()
        release.wait(3)
        return httpx.Response(200, json={"routes": [route()]})

    api.side_effect = respond
    with ThreadPoolExecutor(1) as executor:
        first = executor.submit(plan, Client())
        try:
            assert entered.wait(2)
            assert plan(client).status_code == 429
        finally:
            release.set()
        assert first.result().status_code == 200
    api.assert_called_once()


@pytest.mark.parametrize("precision", [5, 7])
def test_encoded_road(precision):
    raw = route()
    leg = raw["legs"][0]
    leg.pop("points")
    leg.update(encodedPolyline="_p~iF~ps|U_ulLnnqC_mqNvxq`@", encodedPolylinePrecision=precision)
    r = tomtom.normalize_route(raw, START, "A")
    assert r.coordinates == tuple(
        (x / 10**precision, y / 10**precision)
        for x, y in [(-12020000, 3850000), (-12095000, 4070000), (-12645300, 4325200)]
    )
    assert r.progress[-1].index == 2


@pytest.mark.parametrize("encoded", ["?", "??_", "??!", "________", "~~~~~~B?"])
def test_bad_encoding(encoded):
    with pytest.raises(ValueError):
        tomtom.leg_coordinates(dict(encodedPolyline=encoded, encodedPolylinePrecision=5))


def test_routing_deadline_returns_actionable_error(client, monkeypatch):
    task = Mock()
    task.result.side_effect = TimeoutError
    task.cancel.return_value = task.done.return_value = False
    monkeypatch.setattr(tomtom.pool, "submit", Mock(return_value=task))
    response = plan(client)
    assert response.status_code == 503
    assert "routing timed out" in response.json()["detail"]
    assert plan(client).status_code == 429
    tomtom.pool.submit.assert_called_once()


def test_copyright_api(client, api):
    trip = plan(client).json()
    assert trip["routing_provider"] == "tomtom"
    path = f"/api/v1/trips/{trip['trip_id']}/attribution/"
    api.return_value = httpx.Response(
        200,
        json={"copyrightsCaption": "©TomTom", "secret": "test-secret"},
        request=httpx.Request("GET", "https://example.org"),
    )
    response = client.get(path)
    assert response.json() == {"caption": "©TomTom"}
    assert response["Cache-Control"] == "no-store"
    assert api.call_args.args[0].endswith("/map/2/copyrights/caption.json")
    assert client.get(path).status_code == 429
    cache.delete(f"trip:{trip['trip_id']}")
    assert client.get(path).status_code == 404


def test_credit_unavailable(client, api):
    trip = plan(client).json()
    api.side_effect = httpx.ReadTimeout("test-secret")
    response = client.get(f"/api/v1/trips/{trip['trip_id']}/attribution/")
    assert response.status_code == 503 and b"test-secret" not in response.content


def test_invalid_distance_is_not_a_successful_empty_trip(client, api):
    raw = route()
    raw["legs"][0]["points"][1]["latitude"] = 20
    api.return_value = httpx.Response(200, json={"routes": [raw]})
    assert plan(client).status_code == 503
