"""Build a regular WGS84 grid from the union of metric road buffers."""

import hashlib
import math
from dataclasses import dataclass
from itertools import pairwise

from django.conf import settings
from pyproj import CRS, Geod, Transformer
from pyproj.exceptions import ProjError
from shapely import transform, union_all
from shapely.errors import GEOSException
from shapely.geometry import LineString, box

from services.forecast import Coordinate
from services.routing import MILE

GEOD = Geod(ellps="WGS84")


class CorridorUnavailable(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class Grid:
    id: str
    cells: tuple[Coordinate, ...]
    latitude_spacing: float
    longitude_spacing: float
    radius_miles: float


def near(lng, reference):
    return reference + (lng - reference + 180) % 360 - 180


def road_chunks(road, reference):
    points = [road[0]]
    for a, b in pairwise(road):
        distance = GEOD.inv(*a, *b)[2]
        count = int(distance // 25000)
        if count:
            points.extend(GEOD.npts(*a, *b, count))
        points.append(b)
    unwrapped = []
    for x, y in points:
        reference = near(x, reference)
        unwrapped.append((reference, y))
    # Shared end vertices and round caps maintain continuity across projections.
    return (unwrapped[i : i + 13] for i in range(0, len(unwrapped) - 1, 12))


def buffered_corridor(roads, radius):
    unique = set()
    for road in roads:
        try:
            coordinates = tuple((Coordinate(y, x).lng, y) for x, y in road)
        except (TypeError, ValueError):
            continue
        if len(set(coordinates)) > 1:
            unique.add(min(coordinates, coordinates[::-1]))
    if not unique:
        raise CorridorUnavailable("No valid road geometry")
    reference = min(unique)[0][0]
    pieces = []
    for road in sorted(unique):
        for chunk in road_chunks(road, reference):
            x, y = chunk[len(chunk) // 2]
            local = CRS.from_proj4(
                f"+proj=aeqd +lat_0={y} +lon_0={((x + 180) % 360) - 180} +datum=WGS84 +units=m"
            )
            forward = Transformer.from_crs("EPSG:4326", local, always_xy=True)
            inverse = Transformer.from_crs(local, "EPSG:4326", always_xy=True)
            shape = transform(LineString(chunk), forward.transform, interleaved=False).buffer(
                radius * MILE
            )

            def unwrap(xs, ys):
                lng, lat = inverse.transform(xs, ys)
                return x + (lng - x + 180) % 360 - 180, lat

            pieces.append(transform(shape, unwrap, interleaved=False))
    corridor = union_all(pieces)
    if corridor.is_empty or not corridor.is_valid or corridor.bounds[2] - corridor.bounds[0] >= 360:
        raise CorridorUnavailable("Could not construct a valid bounded corridor")
    return corridor


def grid_candidates(corridor, radius, budget):
    _, south, _, north = corridor.bounds
    cosine = max(0.05, math.cos(math.radians((south + north) / 2)))
    # Start around ten statute miles and coarsen both axes together.
    degrees = 10 * MILE / 111320
    degrees = max(degrees, math.sqrt(corridor.area * cosine / budget) * 0.85)
    yielded = False
    for _ in range(24):
        rows = max(1, math.floor(180 / degrees))
        cols = max(1, math.floor(360 * cosine / degrees))
        dy, dx = 180 / rows, 360 / cols
        found = set()
        for part in getattr(corridor, "geoms", (corridor,)):
            x0, y0, x1, y1 = part.bounds
            for row in range(
                max(0, math.floor((y0 + 90) / dy)), min(rows, math.floor((y1 + 90) / dy) + 1)
            ):
                y = row * dy - 90
                for col in range(math.floor((x0 + 180) / dx), math.floor((x1 + 180) / dx) + 1):
                    x = col * dx - 180
                    if part.intersects(box(x, y, x + dx, y + dy)):
                        found.add((row, col % cols))
                    if len(found) > budget:
                        break
                if len(found) > budget:
                    break
            if len(found) > budget:
                break
        if 0 < len(found) <= budget:
            yielded = True
            ordered = sorted(found)
            identity = hashlib.sha256(repr((rows, cols, radius, ordered)).encode()).hexdigest()[:24]
            yield Grid(
                identity,
                tuple(Coordinate((r + 0.5) * dy - 90, (c + 0.5) * dx - 180) for r, c in ordered),
                dy,
                dx,
                radius,
            )
            if len(found) == 1:
                return
        degrees *= 1.35
    if not yielded:
        raise CorridorUnavailable("The corridor cannot fit the grid budget")


def corridor_grids(roads, *, radius=None, budget=None):
    radius = settings.HEATMAP_CORRIDOR_RADIUS_MILES if radius is None else radius
    budget = settings.HEATMAP_MAX_CELLS if budget is None else budget
    if not 1 <= radius <= 100 or not 1 <= budget <= settings.HEATMAP_MAX_CELLS:
        raise CorridorUnavailable("Invalid corridor radius or cell budget")
    try:
        corridor = buffered_corridor(roads, radius)
    except (ProjError, GEOSException) as exc:
        raise CorridorUnavailable("Projection or buffering failed") from exc
    return grid_candidates(corridor, radius, budget)
