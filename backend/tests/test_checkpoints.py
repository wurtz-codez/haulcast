from datetime import datetime
from itertools import pairwise
from zoneinfo import ZoneInfo

import pytest

from services.checkpoints import sample_route
from services.routing import MILE, Leg, Progress, Route


def road(miles, legs=(), progress=()):
    x = miles * MILE / 222000
    return Route(
        "A",
        "A",
        ((0, 0), (0, 0), (x, 0), (x, x)),
        miles * MILE,
        3600,
        datetime(2027, 3, 14, 1, 30, tzinfo=ZoneInfo("America/Chicago")),
        legs,
        progress,
        (),
        (),
    )


@pytest.mark.parametrize("miles,step", [(100, 10), (100, 25), (100, 50), (63, 25), (8, 25)])
def test_spacing(miles, step):
    warnings = []
    r = sample_route(road(miles), step, warnings)
    points = r["checkpoints"]
    assert warnings and [p["distance_miles"] for p in points] == [*range(0, miles, step), miles]
    assert points[0]["eta_utc"] == "2027-03-14T07:30:00Z"
    assert points[-1]["eta_utc"] == r["arrival_utc"] == "2027-03-14T08:30:00Z"
    assert sum(s["miles"] for s in r["segments"]) == miles
    for s, (a, b) in zip(r["segments"], pairwise(points), strict=True):
        coords = s["geometry"]["coordinates"]
        assert coords[0] == (a["lng"], a["lat"]) and coords[-1] == (b["lng"], b["lat"])
        assert datetime.fromisoformat(a["eta_utc"]) <= datetime.fromisoformat(b["eta_utc"])


@pytest.mark.parametrize("progress", [(), (Progress(2, 50 * MILE, 600),)])
def test_turn(progress):
    r = road(100, (Leg(0, 2, 50 * MILE, 1200), Leg(2, 3, 50 * MILE, 2400)), progress)
    p = sample_route(r, 25, [])["checkpoints"]
    assert p[2]["lng"] == r.coordinates[2][0] and p[2]["lat"] == 0
    assert p[1]["eta_utc"] == ("2027-03-14T07:35:00Z" if progress else "2027-03-14T07:40:00Z")


def test_inconsistent_metadata():
    with pytest.raises(ValueError):
        sample_route(road(100, progress=(Progress(2, 5 * MILE, 100),)), 25, [])
    with pytest.raises(ValueError):
        sample_route(road(100), 20, [])


def test_zero_distance_wait():
    route = road(100, progress=(Progress(1, 0, 60), Progress(2, 50 * MILE, 600)))
    assert sample_route(route, 25, [])["checkpoints"][1]["eta_utc"] == "2027-03-14T07:35:30Z"


def test_long_exact_multiple():
    sampled = sample_route(road(850), 10, [])
    assert len(sampled["checkpoints"]) == 86
    assert sampled["segments"][-1]["miles"] == pytest.approx(10)
