import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from hashlib import sha256

import httpx
from django.conf import settings
from django.core.cache import cache
from redis.exceptions import RedisError
from rest_framework.exceptions import Throttled, ValidationError

from common.exceptions import ProviderUnavailable
from common.retry import retry_seconds
from services.routing import Leg, Progress, Route, instant

logger = logging.getLogger("common.routing")
client = httpx.Client(
    timeout=httpx.Timeout(6, connect=2, pool=0.3), limits=httpx.Limits(max_connections=3)
)
pool = ThreadPoolExecutor(max_workers=3, thread_name_prefix="routing")
PREFIX = "routing:tomtom:"


def integer(value, minimum=0):
    if type(value) is not int or value < minimum:
        raise ValueError
    return value


def point(row):
    x, y = row["longitude"], row["latitude"]
    if (
        type(x) not in (float, int)
        or type(y) not in (float, int)
        or not (-180 <= x <= 180 and -90 <= y <= 90)
    ):
        raise ValueError
    return x, y


def leg_coordinates(leg: dict):
    if "points" in leg:
        points = leg["points"]
        if not isinstance(points, list):
            raise ValueError("Invalid leg points")
        return [point(row) for row in points]

    encoded = leg["encodedPolyline"]
    precision = leg["encodedPolylinePrecision"]
    if not isinstance(encoded, str) or type(precision) is not int or precision not in (5, 7):
        raise ValueError("Invalid encoded leg")
    scale = 10**precision
    # TomTom encodes signed latitude/longitude deltas in five-bit groups.
    coords = []
    total = [0, 0]
    axis = value = shift = 0
    for char in encoded:
        digit = ord(char) - 63
        if not 0 <= digit <= 63 or shift > 30:
            raise ValueError("Invalid polyline digit")
        value |= (digit & 31) << shift
        if digit & 32:
            shift += 5
            continue
        total[axis] += ~(value >> 1) if value & 1 else value >> 1
        shift = value = 0
        if axis:
            lat, lng = total
            if abs(lat) > 90 * scale or abs(lng) > 180 * scale:
                raise ValueError("Invalid route coordinate")
            coords.append((lng / scale, lat / scale))
        axis ^= 1
    if shift or axis:
        raise ValueError("Truncated encoded leg")
    return coords


def progress_records(rows, indices, meters, seconds):
    records = []
    last_index = -1
    previous = [0, 0]
    for row in rows:
        index = integer(row["pointIndex"])
        if not last_index < index < len(indices):
            raise ValueError
        last_index = index
        values = []
        for i, (key, total) in enumerate(
            [("distanceInMeters", meters), ("travelTimeInSeconds", seconds)]
        ):
            value = row.get(key)
            if value is not None:
                if (
                    not previous[i] <= integer(value) <= total
                    or (index == 0 and value)
                    or (index == len(indices) - 1 and value != total)
                ):
                    raise ValueError
                previous[i] = value
            values.append(value)
        records.append(Progress(indices[index], *values))
    return tuple(records)


def normalize_route(raw, departure, letter):
    summary = raw["summary"]
    meters = integer(summary["lengthInMeters"], 1)
    seconds = integer(summary["travelTimeInSeconds"])
    coordinates = []
    indices = []
    legs = []
    for leg in raw["legs"]:
        points = leg_coordinates(leg)
        if len(points) < 2:
            raise ValueError
        if coordinates and points[0] != coordinates[-1]:
            raise ValueError
        start = max(len(coordinates) - 1, 0)
        for i, xy in enumerate(points):
            if coordinates and i == 0:
                continue
            if not coordinates or xy != coordinates[-1]:
                coordinates.append(xy)
            indices.append(len(coordinates) - 1)
        if len(coordinates) - 1 <= start:
            raise ValueError
        info = leg["summary"]
        legs.append(
            Leg(
                start,
                len(coordinates) - 1,
                integer(info["lengthInMeters"]),
                integer(info["travelTimeInSeconds"]),
            )
        )
    if (
        not legs
        or abs(sum(part.meters for part in legs) - meters) > len(legs) - 1
        or abs(sum(part.seconds for part in legs) - seconds) > len(legs) - 1
    ):
        raise ValueError
    warnings = []
    try:
        progress = progress_records(raw.get("progress", []), indices, meters, seconds)
    except (ValueError, TypeError, KeyError, AttributeError):
        progress = ()
    if not any(p.seconds is not None for p in progress):
        warnings.append("Detailed timing unavailable. Only trip and leg totals are verified.")
    roads = []
    for section in raw.get("sections", []):
        if section.get("sectionType") == "TRAVEL_MODE" and section.get("travelMode") == "other":
            warnings.append(f"Route {letter} includes a section outside truck mode.")
    for instruction in (raw.get("guidance") or {}).get("instructions", []):
        for road in instruction.get("roadNumbers", []):
            if isinstance(road, str) and road.strip() and road not in roads:
                roads.append(road)
    name = f"Route {letter}"
    if roads:
        name += " · " + ", ".join(roads[:2])
    route = Route(
        letter,
        name,
        tuple(coordinates),
        meters,
        seconds,
        departure,
        tuple(legs),
        progress,
        tuple(roads),
        tuple(warnings),
    )
    # Reject summaries that overflow the supported UTC timestamp range.
    if seconds > (datetime.max.replace(tzinfo=UTC) - departure).total_seconds():
        raise ValueError
    return route


def normalize(data, departure):
    if not isinstance(data, dict) or not isinstance(data.get("routes"), list):
        raise ProviderUnavailable()
    routes = []
    warnings = []
    for item in data["routes"]:
        try:
            route = normalize_route(item, departure, "ABC"[len(routes)])
        except (KeyError, TypeError, ValueError, AttributeError, OverflowError):
            warnings.append("An incomplete route was omitted.")
            continue
        if any(r.coordinates == route.coordinates for r in routes):
            continue
        routes.append(route)
        warnings.extend(route.warnings)
        if len(routes) == 3:
            break
    if data["routes"] and not routes:
        raise ProviderUnavailable()
    if len(routes) < 3:
        warnings.append("Fewer than three distinct truck routes are available.")
    return routes, list(dict.fromkeys(warnings))


def reserve():
    pause = cache.get(PREFIX + "pause")
    if pause:
        raise Throttled(wait=max(1, round(pause - time.time())))
    if not any(cache.add(PREFIX + f"rate:{i}", 1, 1) for i in range(4)):
        raise Throttled(wait=1)
    month = PREFIX + datetime.now(UTC).strftime("%Y-%m")
    cache.add(month, 0, 32 * 86400)
    if cache.incr(month) > 19500:
        raise Throttled(wait=3600)


def fetch(path, departure, deadline):
    params = {
        "key": settings.TOMTOM_API_KEY,
        "travelMode": "truck",
        "routeType": "fastest",
        "maxAlternatives": 2,
        "routeRepresentation": "encodedPolyline",
        "extendedRouteRepresentation": ["distance", "travelTime"],
        "traffic": "true",
        "departAt": instant(departure),
    }
    for attempt in range(2):
        if time.monotonic() >= deadline:
            raise ProviderUnavailable()
        reserve()
        start = time.monotonic()
        try:
            response = client.get(
                f"https://api.tomtom.com/routing/1/calculateRoute/{path}/json", params=params
            )
        except httpx.HTTPError:
            status = 0
        else:
            status = response.status_code
        logger.info(
            "tomtom status=%d latency_ms=%.1f bytes=%d",
            status,
            (time.monotonic() - start) * 1000,
            len(response.content) if status else 0,
        )
        if status in (200, 400, 404):
            try:
                data = response.json()
            except ValueError:
                raise ProviderUnavailable() from None
            if status == 200:
                return data
            error = data.get("detailedError") if isinstance(data, dict) else None
            if status == 400 and isinstance(error, dict) and error.get("code") == "BAD_INPUT":
                raise ValidationError({"request": ["Check departure time and route endpoints."]})
            if isinstance(error, dict) and error.get("code") in (
                "NO_ROUTE_FOUND",
                "MAP_MATCHING_FAILURE",
            ):
                return {"routes": []}
        if status == 429 or (status in (500, 502, 503, 504) and "retry-after" in response.headers):
            wait = retry_seconds(response.headers.get("retry-after"))
            cache.set(PREFIX + "pause", time.time() + wait, wait)
            raise Throttled(wait=wait)
        if attempt or status not in (0, 500, 502, 503, 504) or deadline - time.monotonic() < 2:
            raise ProviderUnavailable("Truck routing is temporarily unavailable.")
        time.sleep(0.2)


def calculate(request):
    if not settings.TOMTOM_API_KEY:
        raise ProviderUnavailable("Truck routing is not configured.")
    path = ":".join(f"{request[k]['lat']},{request[k]['lng']}" for k in ("origin", "destination"))
    departure = request["departure_time"].astimezone(UTC)
    key = PREFIX + sha256((path + instant(departure)).encode()).hexdigest()
    deadline = time.monotonic() + 8
    try:
        if not cache.add(key, 1, 10):
            raise Throttled(wait=1)
        release = True
        try:
            slot = next(
                (s for i in range(3) if cache.add(s := PREFIX + f"active:{i}", 1, 10)), None
            )
            if not slot:
                raise Throttled(wait=1)
            try:
                task = pool.submit(fetch, path, departure, deadline)
                try:
                    data = task.result(timeout=max(0, deadline - time.monotonic()))
                except TimeoutError:
                    # A running HTTP call outlives the caller. Keep its bounded leases.
                    release = task.cancel() or task.done()
                    raise
            finally:
                if release:
                    cache.delete(slot)
        finally:
            if release:
                cache.delete(key)
    except TimeoutError:
        raise ProviderUnavailable("Truck routing timed out. Please retry your trip.") from None
    except (RedisError, OSError):
        raise ProviderUnavailable() from None
    start = time.monotonic()
    routes, warnings = normalize(data, departure)
    logger.info(
        "tomtom normalize_ms=%.1f routes=%d vertices=%s progress=%s",
        (time.monotonic() - start) * 1000,
        len(routes),
        [len(r.coordinates) for r in routes],
        [len(r.progress) for r in routes],
    )
    return routes, warnings


def copyright_caption(trip_id):
    """Request a caption without forwarding a client-supplied URL or storing Results."""
    if settings.HAULCAST_ROUTING_PROVIDER != "tomtom" or not settings.TOMTOM_API_KEY:
        raise ProviderUnavailable()
    try:
        if not cache.add(f"{PREFIX}credit:{trip_id}", 1, 10):
            raise Throttled(wait=10)
        response = client.get(
            "https://api.tomtom.com/map/2/copyrights/caption.json",
            params={"key": settings.TOMTOM_API_KEY},
            timeout=3,
        )
        if response.status_code == 429:
            raise Throttled(wait=retry_seconds(response.headers.get("retry-after")))
        response.raise_for_status()
        data = response.json()
        caption = data.get("copyrightsCaption") if isinstance(data, dict) else None
        if (
            isinstance(caption, str)
            and "tomtom" in caption.lower()
            and len(caption) <= 200
            and settings.TOMTOM_API_KEY not in caption
        ):
            return caption
    except (httpx.HTTPError, ValueError, RedisError, OSError):
        pass
    raise ProviderUnavailable("Routing attribution unavailable.")
