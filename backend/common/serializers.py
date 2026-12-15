from rest_framework import serializers

from .validators import FiniteFloatField

KNOWN_RISKS = ("low", "moderate", "high", "severe", "no-travel")
RISKS = (*KNOWN_RISKS, "unknown")


class CoordinatesSerializer(serializers.Serializer):
    lat = FiniteFloatField(
        min_value=-90, max_value=90, help_text="WGS84 latitude in decimal degrees."
    )
    lng = FiniteFloatField(
        min_value=-180, max_value=180, help_text="WGS84 longitude in decimal degrees."
    )


class ErrorSerializer(serializers.Serializer):
    detail = serializers.CharField()
    fields = serializers.DictField(
        child=serializers.ListField(child=serializers.CharField()), required=False
    )


ERROR_RESPONSES = dict.fromkeys((400, 405, 429, 500, 503), ErrorSerializer)
