from functools import cache
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


@cache
def _finder():
    from timezonefinder import TimezoneFinder

    return TimezoneFinder()


def valid_zone(name):
    if not isinstance(name, str) or not name:
        return False
    try:
        ZoneInfo(name)
        return True
    except (ValueError, ZoneInfoNotFoundError):
        return False


def resolve_zone(name, lat, lng):
    if valid_zone(name):
        return name
    zone = _finder().timezone_at(lat=lat, lng=lng)
    return zone if valid_zone(zone) else None
