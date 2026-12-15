"""Shared Open-Meteo admission control for short, single-model hourly requests."""

from contextlib import contextmanager
from functools import cache
from uuid import uuid4

from django.conf import settings
from redis import Redis
from redis.exceptions import RedisError
from rest_framework.exceptions import Throttled

from common.exceptions import ProviderUnavailable
from common.retry import retry_seconds

PREFIX = "haulcast:{open-meteo}:"
USAGE, ACTIVE, PAUSE = (PREFIX + name for name in ("usage", "active", "pause"))

# One member per charged location keeps rolling counts exact across workers.
# 9,600/day also caps any 31-day month at 297,600.
ADMIT = """
local clock = redis.call('TIME')
local now = clock[1]*1000 + math.floor(clock[2]/1000)
local cost = tonumber(ARGV[4])
local token = ARGV[5]
local wait = redis.call('PTTL', KEYS[3])
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now)
if redis.call('ZCARD', KEYS[2]) >= tonumber(ARGV[6]) then
    wait = math.max(wait, 1000)
end
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now-86400000)
for _, window in ipairs({{60000,tonumber(ARGV[1])}, {3600000,tonumber(ARGV[2])}, {86400000,tonumber(ARGV[3])}}) do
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
    return Redis.from_url(url, socket_connect_timeout=0.25, socket_timeout=0.25)


def _redis():
    url = settings.REDIS_URL
    if not url:
        raise ProviderUnavailable("Live weather requires shared quota storage.")
    return _connection(url)


@contextmanager
def weather_request(coordinates, *, heatmap=False, weight=1):
    """Reserve after cache lookup. Each retry needs a fresh reservation."""
    if type(coordinates) is not int or not 1 <= coordinates <= settings.WEATHER_BATCH_SIZE:
        raise ValueError("Invalid weather batch size")
    if type(weight) is not int or weight < 1:
        raise ValueError("Invalid quota weight")
    limits = quota_limits(heatmap)
    cost = coordinates * weight
    if cost > min(limits):
        raise Throttled(wait=60)
    token = uuid4().hex
    try:
        db = _redis()
        wait = db.eval(
            ADMIT, 3, USAGE, ACTIVE, PAUSE, *limits, cost, token, settings.WEATHER_MAX_CONCURRENCY
        )
        if wait:
            raise Throttled(wait=wait)
        try:
            yield
        finally:
            db.zrem(ACTIVE, token)
    except (RedisError, OSError) as exc:
        raise ProviderUnavailable() from exc


def quota_limits(heatmap):
    limits = [
        settings.WEATHER_QUOTA_PER_MINUTE,
        settings.WEATHER_QUOTA_PER_HOUR,
        settings.WEATHER_QUOTA_PER_DAY,
    ]
    return [n * 2 // 5 for n in limits] if heatmap else limits


def heatmap_headroom():
    """Advisory only. Outbound batches still reserve atomically."""
    try:
        db = _redis()
        seconds, microseconds = db.time()
        now = seconds * 1000 + microseconds // 1000
        with db.pipeline(transaction=False) as pipe:
            for ms in (60000, 3600000, 86400000):
                pipe.zcount(USAGE, f"({now - ms}", "+inf")
            counts = pipe.exists(PAUSE).execute()
        if not counts[-1]:
            return max(
                0,
                min(
                    limit - used for limit, used in zip(quota_limits(True), counts[:3], strict=True)
                ),
            )
    except (RedisError, OSError, ProviderUnavailable):
        pass
    return 0


def pause_weather(retry_after):
    """Share a provider 429 across workers without shortening an existing pause."""
    seconds = retry_seconds(retry_after)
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
