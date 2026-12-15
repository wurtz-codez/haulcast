from bisect import bisect_left
from datetime import timedelta
from itertools import accumulate, pairwise
from math import ceil, isclose

from .corridor import GEOD
from .forecast import utc
from .routing import MILE, Route, instant


def profile(route: Route, warnings: list[str]):
    xy = route.coordinates
    last = len(xy) - 1
    if last < 1 or route.meters <= 0 or route.seconds <= 0:
        raise ValueError("Invalid route totals")
    length = list(accumulate((GEOD.inv(*a, *b)[2] for a, b in pairwise(xy)), initial=0.0))
    if abs(length[-1] - route.meters) > max(30, route.meters * 0.25):
        raise ValueError("Road length disagrees with summary")
    distances = {0: 0, last: route.meters}
    times = {0: 0, last: route.seconds}
    for p in route.progress:
        if not 0 <= p.index <= last:
            raise ValueError("Invalid progress index")
        for anchors, value in ((distances, p.meters), (times, p.seconds)):
            if value is not None:
                if p.index in (0, last) and anchors[p.index] != value:
                    raise ValueError("Inconsistent endpoint")
                anchors[p.index] = value
    meters = seconds = 0
    for leg in route.legs[:-1]:
        meters += leg.meters
        seconds += leg.seconds
        distances.setdefault(leg.end, meters)
        times.setdefault(leg.end, seconds)
    if not any(0 < p.index < last and p.seconds is not None for p in route.progress) or any(
        p.seconds is None for p in route.progress
    ):
        warnings.append(f"{route.name} uses approximate ETAs between available timing anchors.")
    axis = [0.0] * len(xy)
    for (i, a), (j, b) in pairwise(sorted(distances.items())):
        span = length[j] - length[i]
        if (
            b < a
            or (not span and b > a)
            or (a == b and span > 2)
            or abs(span - (b - a)) > max(30, (b - a) * 0.25)
        ):
            raise ValueError("Invalid distance progress")
        for k in range(i + 1, j):
            axis[k] = a + (b - a) * ((length[k] - length[i]) / span) if span else a
        axis[j] = b
    timing = [(axis[i], t) for i, t in sorted(times.items())]
    if any(a[1] > b[1] for a, b in pairwise(timing)):
        raise ValueError("Invalid timing progress")
    return axis, timing


def sample_route(route: Route, interval: int, warnings: list[str]) -> dict:
    if interval not in (10, 25, 50):
        raise ValueError("Invalid spacing")
    axis, timing = profile(route, warnings)
    xy = route.coordinates
    points = []
    segments = []
    previous = xy[0]
    cursor = 1
    departure = utc(route.departure)
    count = ceil(route.miles / interval)
    # Division can put an exact multiple one float above its final interval.
    if count > 1 and isclose((count - 1) * interval * MILE, route.meters, rel_tol=1e-15):
        count -= 1
    for n in range(count + 1):
        miles = route.miles if n == count else n * interval
        target = miles * MILE
        if not n:
            point, elapsed = xy[0], 0
        else:
            if n == count:
                j, point, elapsed = len(xy) - 1, xy[-1], route.seconds
            else:
                j = bisect_left(axis, target)
                f = (target - axis[j - 1]) / (axis[j] - axis[j - 1])
                az, _, length = GEOD.inv(*xy[j - 1], *xy[j])
                point = xy[j] if target == axis[j] else GEOD.fwd(*xy[j - 1], az, length * f)[:2]
                k = bisect_left(timing, target, key=lambda pair: pair[0])
                a, t = timing[k - 1]
                b, u = timing[k]
                elapsed = t + (u - t) * ((target - a) / (b - a))
            coords = [previous, *xy[cursor:j], point]
            cursor = j + int(point == xy[j])
            segments.append(
                dict(
                    start_index=n - 1,
                    end_index=n,
                    geometry=dict(type="LineString", coordinates=coords),
                    miles=miles - points[-1]["distance_miles"],
                    risk="unknown",
                )
            )
        previous = point
        points.append(
            dict(
                lng=point[0],
                lat=point[1],
                distance_miles=miles,
                eta_utc=instant(departure + timedelta(seconds=elapsed)),
                weather=None,
                risk="unknown",
                reasons=["Forecast unavailable."],
            )
        )
    return dict(
        id=route.id,
        name=route.name,
        geometry=dict(type="LineString", coordinates=xy),
        distance_miles=route.miles,
        duration_seconds=route.seconds,
        arrival_utc=instant(route.arrival),
        checkpoints=points,
        segments=segments,
    )
