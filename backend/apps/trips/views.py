from drf_spectacular.utils import OpenApiExample, extend_schema
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from common.cache import load_snapshot
from common.serializers import ERROR_RESPONSES
from services import tomtom
from services.planner import plan_trip

from .serializers import TripRequestSerializer, TripResponseSerializer


class TripPlanView(APIView):
    validation_detail = "Please correct the trip details."

    @extend_schema(
        request=TripRequestSerializer,
        responses={200: TripResponseSerializer, **ERROR_RESPONSES},
        examples=[
            OpenApiExample(
                "Chicago to Dallas",
                request_only=True,
                value={
                    "origin": {"lat": 41.8781, "lng": -87.6298},
                    "destination": {"lat": 32.7767, "lng": -96.797},
                    "departure_time": "2026-12-20T08:00:00-06:00",
                    "origin_timezone": "America/Chicago",
                    "load_weight_lbs": 35000,
                    "interval_miles": 25,
                },
            )
        ],
    )
    def post(self, request):
        trip = TripRequestSerializer(data=request.data)
        trip.is_valid(raise_exception=True)
        return Response(plan_trip(trip.validated_data), headers={"Cache-Control": "no-store"})


class RoutingCreditSerializer(serializers.Serializer):
    caption = serializers.CharField()


class RoutingCreditView(APIView):
    @extend_schema(responses={200: RoutingCreditSerializer, **ERROR_RESPONSES})
    def get(self, request, trip_id):
        snapshot = load_snapshot(str(trip_id))
        return Response(
            {"caption": "" if "trip" in snapshot else tomtom.copyright_caption(trip_id)},
            headers={"Cache-Control": "no-store"},
        )
