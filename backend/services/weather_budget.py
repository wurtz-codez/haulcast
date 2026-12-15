"""Shared Open-Meteo admission control for short, single-model hourly requests."""

from contextlib import contextmanager
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from functools import cache
from math import ceil
from uuid import uuid4

from django.conf import settings
from redis import Redis
from redis.exceptions import RedisError
from rest_framework.exceptions import Throttled

from common.exceptions import ProviderUnavailable

PREFIX = "haulcast:{open-meteo}:"
USAGE, ACTIVE, PAUSE = (PREFIX + name for name in ("usage", "active", "pause"))

# One member per charged location keeps rolling counts exact across workers.
# 9,600/day also caps any 31-day month at 297,600.
ADMIT = """
local clock = redis.call('TIME')
local now = clock[1]*1000 + math.floor(clock[2]/1000)
local cost = tonumber(ARGV[1])
local token = ARGV[2]
local wait = redis.call('PTTL', KEYS[3])
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now)
if redis.call('ZCARD', KEYS[2]) >= tonumber(ARGV[3]) then
    wait = math.max(wait, 1000)
end
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now-86400000)
for _, window in ipairs({{60000,540}, {3600000,4500}, {86400000,9600}}) do
    local cutoff = '(' .. (now-window[1])
    local excess = redis.call('ZCOUNT',KEYS[1],cutoff,'+inf') + cost - window[2]
    if excess > 0 then
        local hit = redis.call('ZRANGEBYSCORE',KEYS[1],cutoff,'+inf','WITHSCORES','LIMIT',excess-1,1)
        wait = math.max(wait, hit[2]+window[1]-now)
    end
end
if wait > 0 then return math.ceil(wait/1000) end
for i=1,cost do redis.call('ZADD',KEYS[1],now,token..':'..i) end
redis.call('EXPIRE',KEYS[1],86401)
redis.call('ZADD',KEYS[2],now+30000,token)
redis.call('EXPIRE',KEYS[2],31)
return 0
"""


@cache
def _connection(url):
    return Redis.from_url(url, socket_connect_timeout=2, socket_timeout=2)


def _redis():
    url = settings.REDIS_URL
    if not url:
        raise ProviderUnavailable("Live weather requires shared quota storage.")
    return _connection(url)


@contextmanager
def weather_request(coordinates):
    """Reserve after cache lookup. Each retry needs a fresh reservation."""
    if type(coordinates) is not int or not 1 <= coordinates <= settings.WEATHER_BATCH_SIZE:
        raise ValueError("Invalid weather batch size")
    token = uuid4().hex
    try:
        db = _redis()
        wait = db.eval(
            ADMIT, 3, USAGE, ACTIVE, PAUSE, coordinates, token, settings.WEATHER_MAX_CONCURRENCY
        )
        if wait:
            raise Throttled(wait=wait)
        try:
            yield
        finally:
            db.zrem(ACTIVE, token)
    except (RedisError, OSError) as exc:
        raise ProviderUnavailable() from exc


def pause_weather(retry_after):
    """Share a provider 429 across workers without shortening an existing pause."""
    try:
        seconds = int(retry_after)
    except (TypeError, ValueError):
        try:
            seconds = ceil(
                (parsedate_to_datetime(retry_after or "") - datetime.now(UTC)).total_seconds()
            )
        except (ValueError, TypeError, OverflowError):
            seconds = 60
    try:
        _redis().eval(
            """
            if redis.call('PTTL',KEYS[1]) < tonumber(ARGV[1])*1000 then
                redis.call('SET',KEYS[1],1,'EX',ARGV[1])
            end
        """,
            1,
            PAUSE,
            max(1, seconds),
        )
    except (RedisError, OSError) as exc:
        raise ProviderUnavailable() from exc
