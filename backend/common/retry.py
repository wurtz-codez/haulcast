from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from math import ceil


def retry_seconds(retry_after):
    try:
        seconds = int(retry_after)
    except (TypeError, ValueError):
        try:
            seconds = ceil(
                (parsedate_to_datetime(retry_after or "") - datetime.now(UTC)).total_seconds()
            )
        except (ValueError, TypeError, OverflowError):
            seconds = 60
    return max(1, seconds)
