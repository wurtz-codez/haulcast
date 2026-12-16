"""Opt-in Andorra smoke test. Requires the optional pyvalhalla wheel."""

from datetime import datetime
from statistics import median
from time import perf_counter
from zoneinfo import ZoneInfo

import httpx
from valhalla.midgard.utils import decode_polyline

from services.checkpoints import sample_route
from services.routing import Leg, Progress, Route, instant

START = {"lat": 42.465, "lon": 1.49}
END = {"lat": 42.542, "lon": 1.733}
VIA = {"lat": 42.507, "lon": 1.523}


def inspect_trip(trip, departure, locations):
    coords, legs, anchors, roads = [], [], [], set()
    elapsed = 0
    assert trip["units"] == "kilometers"
    assert len(trip["legs"]) == len(locations) - 1
    for leg in trip["legs"]:
        points = decode_polyline(leg["shape"], 6, "lnglat")
        assert len(points) > 2 and (not coords or coords[-1] == points[0])
        start = max(0, len(coords) - 1)
        coords.extend(points[1:] if coords else points)
        for maneuver in leg["maneuvers"]:
            assert maneuver["travel_type"] == "truck"
            roads.update(maneuver.get("street_names", []))
            elapsed += maneuver["time"]
            index = start + maneuver["end_shape_index"]
            if 0 < index < len(coords) - 1:
                anchors.append(Progress(index, None, round(elapsed)))
        summary = leg["summary"]
        legs.append(
            Leg(start, len(coords) - 1, round(summary["length"] * 1000), round(summary["time"]))
        )
    for (x, y), loc in zip([coords[0], coords[-1]], [locations[0], locations[-1]], strict=True):
        assert abs(x - loc["lon"]) < 0.01 and abs(y - loc["lat"]) < 0.01
    total = trip["summary"]
    assert abs(elapsed - total["time"]) < 1 and roads and anchors
    route = Route(
        "A",
        "Probe",
        tuple(coords),
        round(total["length"] * 1000),
        round(total["time"]),
        departure,
        tuple(legs),
        tuple(anchors),
        tuple(sorted(roads)),
        (),
    )
    checks = sample_route(route, 10, [])["checkpoints"]
    etas = [datetime.fromisoformat(p["eta_utc"]) for p in checks]
    assert etas == sorted(etas) and checks[-1]["eta_utc"] == instant(route.arrival)
    print(route.meters, route.seconds, len(coords), len(anchors), len(checks), route.roads[:3])
    return route.coordinates


def main():
    departure = datetime(2027, 1, 12, 8, tzinfo=ZoneInfo("Europe/Andorra"))
    timed = {"date_time": {"type": 1, "value": departure.strftime("%Y-%m-%dT%H:%M")}}
    with httpx.Client(base_url="http://127.0.0.1:8002", trust_env=False, timeout=5) as client:
        print(client.get("/status").raise_for_status().json()["version"])
        for name, locations, options in [
            ("static", [START, END], {"alternates": 2}),
            ("timed", [START, END], timed),
            ("combined", [START, END], dict(timed, alternates=2)),
            ("via", [START, VIA, END], {}),
            ("urban", [VIA, {"lat": 42.537, "lon": 1.583}], {"alternates": 2}),
            ("urban timed", [VIA, {"lat": 42.537, "lon": 1.583}], dict(timed, alternates=2)),
        ]:
            payload = dict(costing="truck", units="kilometers", locations=locations, **options)
            times = []
            for _ in range(11):
                start = perf_counter()
                response = client.post("/route", json=payload)
                times.append((perf_counter() - start) * 1000)
                response.raise_for_status()
            data = response.json()
            if "date_time" in options:
                assert data["trip"]["locations"][0]["date_time"] == timed["date_time"]["value"]
            trips = [data["trip"], *[a["trip"] for a in data.get("alternates", [])]]
            print(
                name,
                round(times[0], 2),
                round(median(times[1:]), 2),
                len(response.content),
                len(trips),
                trips[0]["locations"][0].get("date_time"),
            )
            paths = {inspect_trip(t, departure, locations) for t in trips}
            assert len(paths) == len(trips)
        outside = client.post(
            "/route", json=dict(costing="truck", locations=[START, {"lat": 41.39, "lon": 2.17}])
        )
        assert outside.status_code == 400
        print("Barcelona", outside.status_code, outside.json()["error_code"])
        assert outside.json()["error_code"] in (170, 171, 442)


if __name__ == "__main__":
    main()
