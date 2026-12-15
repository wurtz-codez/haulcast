import httpx
import pytest

from benchmark import FIELDS, fetch, normalize, weather


@pytest.mark.parametrize("status", [400, 401, 403, 429, 500, 503, 200, None])
def test_failure_is_sanitized_and_never_retried(status, capsys):
    calls = []

    def respond(request):
        calls.append(request)
        if not status:
            raise httpx.ReadTimeout("sensitive", request=request)
        return httpx.Response(status, text="sensitive", headers={"Retry-After": "30"})

    with httpx.Client(transport=httpx.MockTransport(respond)) as client:
        assert fetch(client, "https://example.invalid", key="sensitive") is None
    assert len(calls) == 1
    assert "sensitive" not in capsys.readouterr().out


def test_precipitation_units_and_gaps():
    row = {
        "utc_offset_seconds": 0,
        "hourly_units": dict(FIELDS),
        "hourly": {
            "time": ["2026-01-01T00:00", "2026-01-01T01:00"],
            "wind_speed_10m": [0, None],
            "rain": [20, 0],
            "showers": [5.4, None],
            "snowfall": [2.54, 0],
        },
    }
    assert list(normalize(row).values()) == [(0, 1, 1), (None, None, 0)]
    row["hourly_units"]["snowfall"] = "mm"
    with pytest.raises(ValueError):
        normalize(row)


def test_weather_stops_on_limit(monkeypatch):
    from unittest.mock import MagicMock

    db = MagicMock()
    db.eval.return_value = 0
    monkeypatch.setattr("services.weather_budget._redis", lambda: db)
    calls = []

    def limit(request):
        calls.append(request)
        return httpx.Response(429)

    with httpx.Client(transport=httpx.MockTransport(limit)) as client:
        weather(client)
    assert len(calls) == 1
    assert db.eval.call_count == 2
    assert db.eval.call_args.args[-1] == 60
    db.zrem.assert_called_once()
