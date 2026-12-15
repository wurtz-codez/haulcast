"""Explicit local Redis integration check, isolated keys and no HTTP."""

from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
from uuid import uuid4

from django.test import override_settings
from rest_framework.exceptions import Throttled

from services import weather_budget as budget


def check():
    prefix = f"test:{{{uuid4()}}}:"
    keys = dict(USAGE=prefix + "usage", ACTIVE=prefix + "active", PAUSE=prefix + "pause")
    db = budget._redis()

    def attempt(n, **options):
        try:
            with budget.weather_request(n, **options):
                return True
        except Throttled:
            return False

    with (
        patch.multiple(budget, **keys),
        override_settings(
            WEATHER_QUOTA_PER_MINUTE=10, WEATHER_QUOTA_PER_HOUR=20, WEATHER_QUOTA_PER_DAY=30
        ),
    ):
        try:
            assert attempt(2, weight=2, heatmap=True)
            assert not attempt(1, heatmap=True)
            with ThreadPoolExecutor(6) as executor:
                assert sum(executor.map(attempt, [6] * 6)) == 1
            assert db.zcard(budget.USAGE) == 10
            assert not attempt(1)
            for age, n in ((61, 20), (3601, 30)):
                db.delete(budget.USAGE)
                stamp = (db.time()[0] - age) * 1000
                db.zadd(budget.USAGE, {str(i): stamp for i in range(n)})
                assert not attempt(1)
            db.delete(budget.USAGE)
            budget.pause_weather("90")
            budget.pause_weather("1")
            assert not attempt(1) and db.ttl(budget.PAUSE) > 80
            print("Shared weather admission, priority, weighting and cooldown passed")
        finally:
            db.delete(*keys.values())
