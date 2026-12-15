from unittest.mock import AsyncMock

import httpx
import pytest
from django.core.cache import cache

from services import geocoding, timezones

URL = "/api/v1/locations/search/"
CITY = dict(
    place_id="one",
    city="Springfield",
    result_type="city",
    state="Illinois",
    country_code="us",
    lat=39.8,
    lon=-89.65,
    timezone={"name": "America/Chicago"},
)


@pytest.fixture(autouse=True)
def provider(settings, monkeypatch):
    cache.clear()
    settings.HAULCAST_GEOCODING_PROVIDER = "geoapify"
    settings.GEOAPIFY_API_KEY = "test-key"
    mock = AsyncMock(return_value=httpx.Response(200, json={"results": [CITY]}))
    monkeypatch.setattr(httpx.AsyncClient, "get", mock)
    yield mock
    cache.clear()


def search(client, q="Spr"):
    return client.get(URL, {"q": q})


def test_partial_and_normalized_cache(client, provider):
    assert search(client, "  São   Pa ").status_code == 200
    assert provider.call_args.kwargs["params"]["text"] == "São Pa"
    assert search(client, "SÃO PA").json() == [
        dict(
            id="one",
            label="Springfield, Illinois, US",
            lat=39.8,
            lng=-89.65,
            region="Illinois",
            country="US",
            zone="America/Chicago",
        )
    ]
    provider.assert_awaited_once()


def test_expiration(client, provider, monkeypatch):
    import time

    now = time.time()
    search(client)
    monkeypatch.setattr(time, "time", lambda: now + 3601)
    search(client)
    assert provider.await_count == 2


def test_distinct_and_duplicate(client, provider):
    second = dict(
        CITY,
        place_id="two",
        lat=42.1,
        lon=-72.59,
        state="Massachusetts",
        timezone={"name": "America/New_York"},
    )
    provider.return_value = httpx.Response(
        200,
        json={
            "results": [
                CITY,
                CITY,
                dict(CITY, place_id="copy"),
                second,
                dict(CITY, place_id="three", lat=39.7),
            ]
        },
    )
    rows = search(client).json()
    assert [r["id"] for r in rows] == ["one", "two", "three"]
    assert len({r["label"] for r in rows}) == 3


@pytest.mark.parametrize(
    "bad", [{"lat": True}, {"lat": 91}, {"lon": -181}, {"lon": None}, {"country_code": None}]
)
def test_invalid_result(client, provider, bad):
    provider.return_value = httpx.Response(200, json={"results": [CITY | bad]})
    assert search(client).status_code == 503


def test_zone_priority_and_fallback(monkeypatch):
    assert timezones.resolve_zone("Europe/London", 41.88, -87.62) == "Europe/London"
    assert timezones.resolve_zone("Bad/Zone", 41.88, -87.62) == "America/Chicago"
    monkeypatch.setattr(
        timezones, "_finder", lambda: type("Missing", (), {"timezone_at": lambda **kwargs: None})
    )
    assert timezones.resolve_zone(None, 0, 0) is None


def test_empty_cache(client, provider, monkeypatch):
    import time

    now = time.time()
    provider.return_value = httpx.Response(200, json={"results": []})
    assert search(client).json() == search(client).json() == []
    provider.assert_awaited_once()
    monkeypatch.setattr(time, "time", lambda: now + 61)
    search(client)
    assert provider.await_count == 2


@pytest.mark.parametrize(
    ("code", "expected", "attempts"),
    [(401, 503, 1), (403, 503, 1), (429, 429, 1), (503, 503, 2), (200, 503, 1)],
)
def test_errors(client, provider, code, expected, attempts):
    provider.return_value = httpx.Response(code, text="test-key")
    result = search(client)
    assert result.status_code == expected
    assert "test-key" not in str(result.json())
    assert provider.await_count == attempts
    provider.return_value = httpx.Response(200, json={"results": []})
    if code == 429:
        assert search(client, "another").status_code == 429
        provider.assert_awaited_once()
    else:
        assert search(client).json() == []


def test_timeout(client, provider):
    provider.side_effect = httpx.ReadTimeout("test-key")
    assert search(client).status_code == 503
    assert provider.await_count == 2


def test_missing_credentials(client, settings, provider):
    settings.GEOAPIFY_API_KEY = ""
    assert search(client).status_code == 503
    provider.assert_not_awaited()


def test_fixture_override(client, settings, provider):
    settings.HAULCAST_USE_FIXTURES = False
    settings.HAULCAST_GEOCODING_PROVIDER = "fixture"
    assert search(client, "Chicago").json()[0]["id"] == "chicago"
    settings.HAULCAST_GEOCODING_PROVIDER = "disabled"
    assert search(client, "Chicago").status_code == 503
    provider.assert_not_awaited()


def test_quota(client, provider):
    cache.set(geocoding.PREFIX + "daily", 2900)
    assert search(client).status_code == 429
    provider.assert_not_awaited()


def test_parallel_requests_share_miss(provider):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    start = Barrier(4)

    def lookup(_):
        start.wait()
        return geocoding.search_locations("Springfield")

    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(lookup, range(4)))
    assert results == [results[0]] * 4
    provider.assert_awaited_once()


def test_provider_retry_after(client, provider):
    provider.return_value = httpx.Response(429, headers={"Retry-After": "120"})
    assert search(client)["Retry-After"] == "120"
    assert search(client, "Dallas").status_code == 429
    provider.assert_awaited_once()


def test_street_and_postcode(client, provider, settings):
    settings.GEOCODING_LIMIT = 1
    street = dict(CITY, formatted="12 Main St, Springfield, IL 62701", result_type="building")
    provider.return_value = httpx.Response(
        200, json={"results": [street, dict(CITY, place_id="other")]}
    )
    assert [r["label"] for r in search(client, "12 Main St").json()] == [street["formatted"]]
    assert provider.call_args.kwargs["params"]["limit"] == 1
