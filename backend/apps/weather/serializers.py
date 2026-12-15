import re

from rest_framework import serializers

from common.serializers import RISKS, CoordinatesSerializer


class ForecastHourField(serializers.IntegerField):
    def to_internal_value(self, data):
        if not re.fullmatch(r"[0-9]+", str(data)):
            self.fail("invalid")
        return super().to_internal_value(data)


class HeatmapRangeSerializer(serializers.Serializer):
    start = ForecastHourField(
        min_value=0, max_value=48, default=0, help_text="First inclusive hour."
    )
    end = ForecastHourField(min_value=0, max_value=48, default=48, help_text="Last inclusive hour.")

    def validate(self, attrs):
        if attrs["start"] > attrs["end"]:
            raise serializers.ValidationError(
                {"end": "End must be greater than or equal to start."}
            )
        return attrs


class GridCellSerializer(CoordinatesSerializer):
    id = serializers.CharField()


class ForecastFrameSerializer(serializers.Serializer):
    hour = serializers.IntegerField(min_value=0, max_value=48)
    forecast_time = serializers.DateTimeField()
    risks = serializers.ListField(
        child=serializers.ChoiceField(choices=RISKS), help_text="Aligned by index with cells."
    )


class HeatmapSerializer(serializers.Serializer):
    trip_id = serializers.UUIDField()
    grid_id = serializers.CharField()
    latitude_spacing = serializers.FloatField(required=False)
    longitude_spacing = serializers.FloatField(required=False)
    cells = GridCellSerializer(many=True)
    frames = ForecastFrameSerializer(many=True)
