from unittest.mock import MagicMock

import pytest
from redis.exceptions import ConnectionError
from rest_framework.exceptions import Throttled

from common.exceptions import ProviderUnavailable
from services import weather_budget as budget


@pytest.mark.parametrize("size", [0, 51, True, 1.5])
def test_invalid_batch(size):
    with pytest.raises(ValueError), budget.weather_request(size):
        pytest.fail("Invalid batch admitted")


def test_no_local_fallback(settings):
    settings.REDIS_URL = ""
    with pytest.raises(ProviderUnavailable), budget.weather_request(1):
        pytest.fail("Missing Redis")


def test_shared_limit(monkeypatch):
    db = MagicMock()
    monkeypatch.setattr(budget, "_redis", lambda: db)
    db.eval.side_effect = [12, ConnectionError(), 0]
    with pytest.raises(Throttled) as exc, budget.weather_request(50):
        pytest.fail("Quota exceeded")
    assert exc.value.wait == 12
    with pytest.raises(ProviderUnavailable), budget.weather_request(1):
        pytest.fail("Redis offline")
    db.zrem.assert_not_called()
    with pytest.raises(RuntimeError), budget.weather_request(25):
        raise RuntimeError
    count, token, concurrency = db.eval.call_args.args[-3:]
    assert (count, concurrency) == (25, 3)
    db.zrem.assert_called_once_with(budget.ACTIVE, token)
