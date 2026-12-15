from django.conf import settings
from django.core.cache import cache
from redis.exceptions import RedisError
from rest_framework.exceptions import NotFound

from .exceptions import ProviderUnavailable


def save_snapshot(trip_id, snapshot):
    try:
        cache.set(f"trip:{trip_id}", snapshot, timeout=settings.TRIP_SNAPSHOT_TTL_SECONDS)
    except (RedisError, OSError) as exc:
        raise ProviderUnavailable("Trip storage is temporarily unavailable.") from exc


def load_snapshot(trip_id):
    try:
        snapshot = cache.get(f"trip:{trip_id}")
    except (RedisError, OSError) as exc:
        raise ProviderUnavailable("Trip storage is temporarily unavailable.") from exc
    if snapshot is None:
        raise NotFound("Trip unavailable or expired. Plan it again.")
    return snapshot
