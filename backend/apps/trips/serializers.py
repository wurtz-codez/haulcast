from datetime import UTC, timedelta
from zoneinfo import ZoneInfo

from rest_framework import serializers

from common.serializers import KNOWN_RISKS, RISKS, CoordinatesSerializer
from common.validators import FiniteFloatField, iana_timezone


class OffsetDateTimeField(serializers.DateTimeField):
    def enforce_timezone(self, value):
        if value.utcoffset() is None:
            raise serializers.ValidationError("Include a UTC offset in the departure timestamp.")
        return value


class TripRequestSerializer(serializers.Serializer):
    origin = CoordinatesSerializer()
    destination = CoordinatesSerializer()
    departure_time = OffsetDateTimeField(help_text="ISO 8601 date and time with UTC offset.")
    origin_timezone = serializers.CharField(max_length=128, validators=[iana_timezone])
    load_weight_lbs = FiniteFloatField(
        min_value=0,
        help_text="Cargo weight in pounds.",
        error_messages={"min_value": "Cargo weight must be nonnegative."},
    )
    interval_miles = serializers.ChoiceField(
        choices=(10, 25, 50), help_text="Checkpoint spacing in miles."
    )

    def validate(self, attrs):
        errors = {}
        if attrs["origin"] == attrs["destination"]:
            errors["destination"] = "Choose a different destination."
        departure = attrs["departure_time"]
        try:
            local = departure.astimezone(ZoneInfo(attrs["origin_timezone"]))
            utc = departure.astimezone(UTC)
            utc + timedelta(hours=48)
            utc - timedelta(hours=1)
        except (OverflowError, ValueError):
            errors["departure_time"] = "Departure is outside the supported timestamp range."
        else:
            if local.utcoffset() != departure.utcoffset():
                errors["departure_time"] = "Departure offset must match the origin timezone."
        if errors:
            raise serializers.ValidationError(errors)
        return attrs


class LineStringSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=("LineString",))
    coordinates = serializers.ListField(
        min_length=2,
        child=serializers.ListField(child=serializers.FloatField(), min_length=2, max_length=3),
        help_text="GeoJSON positions ordered longitude, latitude.",
    )


class WeatherSerializer(serializers.Serializer):
    forecast_time = serializers.DateTimeField()
    wind_mph = serializers.FloatField(help_text="Wind speed in miles per hour.")
    rain_in_hr = serializers.FloatField(help_text="Rainfall in inches per hour.")
    snow_in_hr = serializers.FloatField(help_text="Snowfall in inches per hour.")


class CheckpointSerializer(CoordinatesSerializer):
    distance_miles = serializers.FloatField()
    eta_utc = serializers.DateTimeField()
    weather = WeatherSerializer(allow_null=True)
    risk = serializers.ChoiceField(choices=RISKS)
    reasons = serializers.ListField(child=serializers.CharField())


class SegmentSerializer(serializers.Serializer):
    start_index = serializers.IntegerField(min_value=0, help_text="Zero-based checkpoint index.")
    end_index = serializers.IntegerField(min_value=0, help_text="Zero-based checkpoint index.")
    geometry = LineStringSerializer()
    miles = serializers.FloatField()
    risk = serializers.ChoiceField(choices=RISKS)


class RiskMileageSerializer(serializers.Serializer):
    def get_fields(self):
        return {risk: serializers.FloatField(min_value=0) for risk in KNOWN_RISKS}


class RiskSummarySerializer(serializers.Serializer):
    miles_by_level = RiskMileageSerializer()
    unknown_miles = serializers.FloatField()
    average_risk = serializers.FloatField(allow_null=True, min_value=1, max_value=5)
    eligible = serializers.BooleanField()
    exclusion_reasons = serializers.ListField(child=serializers.CharField())


class RouteSerializer(serializers.Serializer):
    id = serializers.CharField()
    name = serializers.CharField()
    geometry = LineStringSerializer()
    distance_miles = serializers.FloatField()
    duration_seconds = serializers.IntegerField()
    arrival_utc = serializers.DateTimeField()
    checkpoints = CheckpointSerializer(many=True)
    segments = SegmentSerializer(many=True)
    summary = RiskSummarySerializer()


class TripResponseSerializer(serializers.Serializer):
    trip_id = serializers.UUIDField()
    routing_provider = serializers.ChoiceField(choices=["tomtom"], required=False)
    routes = RouteSerializer(many=True)
    runner_up_route_id = serializers.CharField(required=False)
    recommended_route_id = serializers.CharField(allow_null=True)
    explanation = serializers.CharField()
    warnings = serializers.ListField(child=serializers.CharField())
    heatmap_available = serializers.BooleanField()
    forecast_updated_at = serializers.DateTimeField(allow_null=True)
