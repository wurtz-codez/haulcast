import asyncio
import logging
import time
from hashlib import sha256
from unicodedata import normalize

import httpx
from django.conf import settings
from django.core.cache import cache
from redis.exceptions import RedisError
from rest_framework.exceptions import Throttled

from common.exceptions import ProviderUnavailable
from common.retry import retry_seconds
from services import fixture_provider
from services.timezones import resolve_zone

logger = logging.getLogger("common.geocoding")
PREFIX = "geocode:geoapify:"
URL = "https://api.geoapify.com/v1/geocode/autocomplete"


def unavailable(category):
    logger.warning("geoapify error=%s", category)
    return ProviderUnavailable("Location search is temporarily unavailable. Please try again.")


def text(row, key):
    value = row.get(key)
    return value.strip() if isinstance(value, str) else ""


def locations(data):
    if not isinstance(data, dict) or not isinstance(data.get("results"), list):
        raise unavailable("invalid_response")
    results = []
    ids = set()
    seen = set()
    labels = set()
    for row in data["results"]:
        if not isinstance(row, dict):
            continue
        lat, lng = row.get("lat"), row.get("lon")
        country = text(row, "country_code").upper()
        ident = text(row, "place_id")
        if (
            not ident
            or ident in ids
            or type(lat) not in (float, int)
            or type(lng) not in (float, int)
            or not -90 <= lat <= 90
            or not -180 <= lng <= 180
            or len(country) != 2
            or not country.isascii()
            or not country.isalpha()
        ):
            continue
        region = text(row, "state") or text(row, "county")
        kind = text(row, "result_type")
        city = text(row, "city")
        label = text(row, "formatted") or text(row, "name") or city
        if city and kind == "city":
            label = ", ".join(dict.fromkeys(filter(None, (city, region, country))))
        if not label or (label.casefold(), lat, lng) in seen:
            continue
        tz = row.get("timezone")
        zone = resolve_zone(text(tz, "name") if isinstance(tz, dict) else None, lat, lng)
        if not zone:
            continue
        seen.add((label.casefold(), lat, lng))
        ids.add(ident)
        if label in labels:
            label = f"{label} ({lat}, {lng})"
        labels.add(label)
        results.append(
            dict(id=ident, label=label, lat=lat, lng=lng, country=country, region=region, zone=zone)
        )
        if len(results) == settings.GEOCODING_LIMIT:
            break
    if data["results"] and not results:
        raise unavailable("unusable_results")
    return results


def acquire_slot():
    for i in range(settings.GEOCODING_REQUESTS_PER_SECOND):
        slot = PREFIX + f"active:{i}"
        if cache.add(slot, 1, 10):
            return slot
    raise Throttled(wait=1)


def reserve():
    pause = cache.get(PREFIX + "pause")
    if pause:
        raise Throttled(wait=max(1, round(pause - time.time())))
    if not any(
        cache.add(PREFIX + f"slot:{i}", 1, 1) for i in range(settings.GEOCODING_REQUESTS_PER_SECOND)
    ):
        raise Throttled(wait=1)
    cache.add(PREFIX + "daily", 0, 86400)
    if cache.incr(PREFIX + "daily") > settings.GEOCODING_DAILY_LIMIT:
        raise Throttled(wait=3600)


async def request(params, remaining):
    async with asyncio.timeout(remaining):
        async with httpx.AsyncClient(timeout=httpx.Timeout(5, connect=2)) as client:
            return await client.get(URL, params=params)


def autocomplete(q, deadline):
    params = {
        "text": q,
        "format": "json",
        "lang": "en",
        "limit": settings.GEOCODING_LIMIT,
        "apiKey": settings.GEOAPIFY_API_KEY,
    }
    for attempt in range(2):
        slot = acquire_slot()
        try:
            reserve()
            start = time.monotonic()
            response = asyncio.run(request(params, deadline - start))
        except (httpx.HTTPError, TimeoutError):
            status = 0
        else:
            status = response.status_code
        finally:
            cache.delete(slot)
        logger.info("geoapify status=%d latency_ms=%.1f", status, (time.monotonic() - start) * 1000)
        if status == 200:
            try:
                data = response.json()
            except ValueError:
                raise unavailable("invalid_json") from None
            return locations(data)
        if status == 429 or (status == 503 and "retry-after" in response.headers):
            wait = retry_seconds(response.headers.get("retry-after"))
            cache.set(PREFIX + "pause", time.time() + wait, wait)
            raise Throttled(wait=wait)
        if attempt or status not in (0, 500, 502, 503, 504) or deadline - time.monotonic() < 1:
            raise unavailable("transport" if not status else f"http_{status}")
        time.sleep(0.15)


def search_locations(query):
    if settings.HAULCAST_GEOCODING_PROVIDER != "geoapify":
        return fixture_provider.search_locations(query)
    if not settings.GEOAPIFY_API_KEY:
        raise unavailable("missing_key")
    q = normalize("NFC", " ".join(query.split()))
    key = (
        PREFIX
        + f"en:global:{settings.GEOCODING_LIMIT}:"
        + sha256(q.casefold().encode()).hexdigest()
    )
    deadline = time.monotonic() + 8
    try:
        while True:
            result = cache.get(key)
            if result is not None:
                logger.info("geoapify cache=hit")
                return result
            if cache.add(key + ":lock", 1, 10):
                break
            if time.monotonic() >= deadline:
                raise unavailable("busy")
            time.sleep(0.08)
        try:
            logger.info("geoapify cache=miss")
            result = cache.get(key)
            if result is None:
                result = autocomplete(q, deadline)
                ttl = settings.GEOCODING_CACHE_TTL_SECONDS
                cache.set(key, result, ttl if result else min(60, ttl))
            return result
        finally:
            cache.delete(key + ":lock")
    except Throttled:
        logger.warning("geoapify error=throttled")
        raise
    except (RedisError, OSError):
        raise unavailable("cache") from None
