from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from rest_framework import serializers


class FiniteFloatField(serializers.FloatField):
    def to_internal_value(self, data):
        if isinstance(data, bool):
            self.fail("invalid")
        return super().to_internal_value(data)


def iana_timezone(value):
    try:
        ZoneInfo(value)
    except (ValueError, ZoneInfoNotFoundError) as exc:
        raise serializers.ValidationError("Enter a valid IANA timezone.") from exc
