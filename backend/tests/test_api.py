import importlib
from copy import deepcopy
from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from django.core.cache import cache
from django.core.exceptions import ImproperlyConfigured
from rest_framework.exceptions import Throttled

from apps.locations.views import LocationSearchView
from apps.trips.views import TripPlanView
from common.cache import load_snapshot, save_snapshot
from services.fixture_provider import fixture_data

PLAN = "/api/v1/trips/plan/"
SEARCH = "/api/v1/locations/search/"
PAYLOAD = {
    "origin": {"lat": 41.8781, "lng": -87.6298},
    "destination": {"lat": 32.7767, "lng": -96.797},
    "departure_time": "2026-12-20T08:00:00-06:00",
    "origin_timezone": "America/Chicago",
    "load_weight_lbs": 0,
    "interval_miles": 25,
}


@pytest.fixture(autouse=True)
def isolated_cache():
    cache.clear()
    yield
    cache.clear()


def post(client, **changes):
    return client.post(PLAN, {**PAYLOAD, **changes}, content_type="application/json")


def forecast(client, trip_id, query=""):
    return client.get(f"/api/v1/trips/{trip_id}/heatmap/{query}")


def test_health_docs_and_search(client):
    assert client.get("/api/v1/health/").json() == {"status": "ok"}
    assert client.get("/api/docs/").status_code == 200
    assert client.get("/api/schema/").status_code == 200
    assert client.get(SEARCH, {"q": "  CHICAGO "}).json() == fixture_data()["locations"][:1]
    empty = client.get(SEARCH, {"q": "unlisted city"})
    assert empty.json() == []
    assert empty["Cache-Control"] == "no-store"


@pytest.mark.parametrize("query", ["", "a", "x" * 101])
def test_search_validation(client, query):
    response = client.get(SEARCH, {"q": query})
    assert response.status_code == 400
    assert response.json()["fields"]["q"]


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("origin", {"lat": 91, "lng": 0}),
        ("origin", {"lat": 0, "lng": -181}),
        ("origin", {"lat": "NaN", "lng": 0}),
        ("origin", {"lat": True, "lng": 0}),
        ("destination", PAYLOAD["origin"]),
        ("origin_timezone", "Invalid/Zone"),
        ("departure_time", "2026-12-20T08:00:00"),
        ("departure_time", "2026-12-20T08:00:00Z"),
        ("departure_time", "2026-03-08T02:30:00-06:00"),
        ("load_weight_lbs", -1),
        ("load_weight_lbs", "Infinity"),
        ("interval_miles", 15),
    ],
)
def test_trip_validation(client, field, value):
    response = post(client, **{field: value})
    assert response.status_code == 400
    assert response.json()["detail"] == "Please correct the trip details."
    assert response.json()["fields"][field]


@pytest.mark.parametrize("departure", ["2026-11-01T01:30:00-05:00", "2026-11-01T01:30:00-06:00"])
def test_accepts_both_dst_occurrences_and_zero_load(client, departure):
    assert post(client, departure_time=departure).status_code == 200


def test_coordinate_boundaries_and_empty_routes(client):
    trip = post(
        client, origin={"lat": -90, "lng": -180}, destination={"lat": 90, "lng": 180}
    ).json()
    assert trip["routes"] == []
    assert trip["recommended_route_id"] is None
    assert forecast(client, trip["trip_id"]).json()["cells"] == []


@pytest.mark.parametrize("interval", [10, 25, 50])
def test_reverse_routes_checkpoint_spacing_and_summary(client, interval):
    trip = post(
        client,
        origin=PAYLOAD["destination"],
        destination=PAYLOAD["origin"],
        interval_miles=interval,
    ).json()
    assert trip["heatmap_available"]
    assert len(trip["routes"]) == 3
    for route in trip["routes"]:
        assert route["geometry"]["coordinates"][0][0] == pytest.approx(-96.797, abs=0.01)
        assert route["checkpoints"][1]["distance_miles"] == interval
        assert route["checkpoints"][-1]["eta_utc"] == route["arrival_utc"]
        assert sum(route["summary"]["miles_by_level"].values()) == pytest.approx(
            route["distance_miles"]
        )


def test_snapshot_is_unique_immutable_and_stable_across_batches(client):
    trip = post(client).json()
    other = post(client, departure_time="2026-12-21T08:00:00-06:00").json()
    trip_id = trip["trip_id"]
    assert other["trip_id"] != trip_id
    full = forecast(client, trip_id).json()
    batch = forecast(client, trip_id, "?start=42&end=48").json()
    assert full["grid_id"] == batch["grid_id"]
    assert full["cells"] == batch["cells"]
    assert batch["frames"] == full["frames"][42:]
    reference = datetime.fromisoformat(PAYLOAD["departure_time"])
    for index, frame in enumerate(full["frames"]):
        assert frame["hour"] == index
        assert len(frame["risks"]) == len(full["cells"])
        assert datetime.fromisoformat(frame["forecast_time"]) == reference + timedelta(hours=index)
    assert len(full["frames"]) == 49
    assert forecast(client, trip_id, "?start=0&end=0").json()["frames"] == full["frames"][:1]
    mutated = load_snapshot(trip_id)
    mutated["forecast"]["cells"].clear()
    mutated["trip"]["routes"].clear()
    assert load_snapshot(trip_id)["trip"] == trip
    assert forecast(client, trip_id).json() == full


@pytest.mark.parametrize(
    "query", ["?start=-1", "?end=49", "?start=48&end=47", "?start=3.0", "?end="]
)
def test_invalid_forecast_range(client, query):
    response = forecast(client, uuid4(), query)
    assert response.status_code == 400
    assert response.json()["fields"]


def test_missing_and_expired_trip(client, settings, monkeypatch):
    trip_id = uuid4()
    assert forecast(client, trip_id).status_code == 404
    settings.TRIP_SNAPSHOT_TTL_SECONDS = 1
    import django.core.cache.backends.locmem as locmem

    now = locmem.time.time()
    save_snapshot(trip_id, {"frames": []})
    monkeypatch.setattr(locmem.time, "time", lambda: now + 2)
    result = forecast(client, trip_id)
    assert result.status_code == 404
    assert result.json()["detail"] == "Trip unavailable or expired. Plan it again."


def test_errors(client, monkeypatch):
    result = client.get(PLAN)
    assert result.status_code == 405
    assert result.json()["detail"]
    assert "POST" in result["Allow"]
    result = client.post(PLAN, "{", content_type="application/json")
    assert result.status_code == 400
    assert result.json() == {"detail": "Invalid JSON request body."}

    def throttle(*args):
        raise Throttled(wait=10)

    monkeypatch.setattr(LocationSearchView, "get", throttle)
    result = client.get(SEARCH)
    assert result.status_code == 429
    assert result["Retry-After"] == "10"

    def fail(*args):
        raise RuntimeError("sensitive internal detail")

    monkeypatch.setattr(TripPlanView, "post", fail)
    result = post(client)
    assert result.status_code == 500
    assert result.json() == {"detail": "Internal server error."}


def test_cors(client):
    allowed = "http://localhost:5173"
    assert (
        client.options(PLAN, headers={"origin": allowed, "access-control-request-method": "POST"})[
            "access-control-allow-origin"
        ]
        == allowed
    )
    assert "access-control-allow-origin" not in client.get(
        SEARCH, headers={"origin": "https://other.invalid"}
    )


def test_disabled_fixtures_reject_calls_even_for_cached_data(client, settings):
    trip = post(client).json()
    settings.HAULCAST_USE_FIXTURES = False
    for result in (
        client.get(SEARCH, {"q": "Chicago"}),
        post(client),
        forecast(client, trip["trip_id"]),
    ):
        assert result.status_code == 503
        assert result.json()["detail"]


def test_production_refuses_fixture_mode(monkeypatch):
    monkeypatch.setenv("DJANGO_SECRET_KEY", "only-for-testing")
    monkeypatch.setenv("DJANGO_ALLOWED_HOSTS", "haulcast.example")
    monkeypatch.setenv("HAULCAST_USE_FIXTURES", "true")
    with pytest.raises(ImproperlyConfigured, match="Fixture mode"):
        importlib.import_module("config.settings.production")
    monkeypatch.setenv("HAULCAST_USE_FIXTURES", "false")
    for kind in ("GEOCODING", "ROUTING", "WEATHER"):
        monkeypatch.delenv(f"HAULCAST_{kind}_PROVIDER", raising=False)
    for kind in ("GEOCODING", "ROUTING", "WEATHER"):
        name = f"HAULCAST_{kind}_PROVIDER"
        monkeypatch.setenv(name, "fixture")
        with pytest.raises(ImproperlyConfigured, match="Fixture mode"):
            importlib.import_module("config.settings.production")
        monkeypatch.delenv(name)
    monkeypatch.setenv("HAULCAST_ROUTING_PROVIDER", "tomtom")
    monkeypatch.setenv("REDIS_URL", "")
    with pytest.raises(ImproperlyConfigured, match="shared Redis"):
        importlib.import_module("config.settings.production")
    monkeypatch.delenv("HAULCAST_ROUTING_PROVIDER")
    prod = importlib.import_module("config.settings.production")
    assert prod.SECURE_SSL_REDIRECT and prod.SECURE_HSTS_SECONDS > 0
    assert prod.CSRF_COOKIE_SECURE and prod.SESSION_COOKIE_SECURE
    assert prod.DEBUG is False
    assert prod.HAULCAST_USE_FIXTURES is False
    assert prod.CORS_ALLOW_ALL_ORIGINS is False


def test_fixture_source_is_immutable(client):
    before = deepcopy(fixture_data())
    post(client, departure_time="2027-01-20T08:00:00-06:00")
    assert before == fixture_data()


@pytest.mark.parametrize("operation", ["get", "set"])
def test_cache_connection_error_is_503(client, monkeypatch, operation):
    from redis.exceptions import ConnectionError

    def unavailable(*args, **kwargs):
        raise ConnectionError("internal cache hostname")

    monkeypatch.setattr(cache, operation, unavailable)
    result = forecast(client, uuid4()) if operation == "get" else post(client)
    assert result.status_code == 503
    assert result.json() == {"detail": "Trip storage is temporarily unavailable."}


def test_log_redacts_search_and_provider_queries():
    import logging

    from common.logging import JsonFormatter

    record = logging.LogRecord(
        "django.server",
        logging.INFO,
        "",
        0,
        "GET %s HTTP/1.1 200",
        ("/locations/search/?q=address&key=secret",),
        None,
    )
    message = JsonFormatter().format(record)
    assert "address" not in message and "secret" not in message and "200" in message
