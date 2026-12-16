import pytest

from services.recommendation import recommend, segment_level, summarize


def route(name, levels="low moderate high low", last=13):
    r = dict(
        id=name,
        name=name,
        duration_seconds=100,
        distance_miles=50 + last,
        checkpoints=[dict(risk=k, weather={} if k != "unknown" else None) for k in levels.split()],
        segments=[
            dict(start_index=i, end_index=i + 1, miles=m) for i, m in enumerate([25, 25, last])
        ],
    )
    r["summary"] = summarize(r)
    return r


def test_weights():
    s = route("A")["summary"]
    assert s["average_risk"] == 164 / 63 and s["miles_by_level"]["high"] == 38
    assert segment_level("unknown", "no-travel") == "no-travel"
    assert segment_level("severe", "unknown") == "unknown"
    assert route("B", last=0.25)["summary"]["miles_by_level"]["high"] == 25.25
    assert route("C", "low severe low low")["summary"]["eligible"]


@pytest.mark.parametrize(
    "levels,reason",
    [
        ("low severe high low", "Severe"),
        ("low high high low", "High-risk"),
        ("moderate moderate high moderate", "tie"),
    ],
)
def test_priority(levels, reason):
    a = route("A")
    b = route("B", levels)
    c = route("C", "severe severe severe severe")
    if reason != "tie":
        b["duration_seconds"] = 1
    result = recommend([a, c, b])
    assert result["recommended_route_id"] == "A" and result["runner_up_route_id"] == "B"
    assert reason in result["explanation"]


def test_average_time():
    a = route("A", "low low high low")
    b = route("B")
    b["duration_seconds"] = 1
    assert "average risk" in recommend([b, a])["explanation"]
    assert "99 seconds" in recommend([route("C"), b])["explanation"]


def test_exclusions():
    a = route("A", "no-travel low low low")
    b = route("B", "unknown low low low")
    assert b["summary"]["average_risk"] is None
    for group in ([], [a], [b], [a, b]):
        assert recommend(group)["recommended_route_id"] is None
    assert recommend([a, b, route("C")])["recommended_route_id"] == "C"


@pytest.mark.parametrize("level,score", [("no-travel", 5), ("high", 3)])
def test_uniform_fractional_mileage(level, score):
    for last in (1.22, 3.85, 19.1):
        assert route("A", " ".join([level] * 4), last)["summary"]["average_risk"] == score


def test_unrounded_order_and_runner_up():
    a = route("A", last=12.9999)
    b = route("B", last=13)
    a["duration_seconds"] = 600
    result = recommend([b, a, route("C", "low severe low low")])
    assert (result["recommended_route_id"], result["runner_up_route_id"]) == ("A", "B")
    assert "High-risk miles" in result["explanation"]
