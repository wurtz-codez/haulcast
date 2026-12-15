from rest_framework import serializers

from common.serializers import CoordinatesSerializer


class LocationSearchSerializer(serializers.Serializer):
    def validate_q(self, value):
        return " ".join(value.split())

    q = serializers.CharField(min_length=2, max_length=100, trim_whitespace=True)


class LocationSerializer(CoordinatesSerializer):
    id = serializers.CharField()
    label = serializers.CharField()
    region = serializers.CharField()
    country = serializers.CharField(min_length=2, max_length=2)
    zone = serializers.CharField(help_text="IANA time zone.")
