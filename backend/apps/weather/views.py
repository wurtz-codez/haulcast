from drf_spectacular.utils import OpenApiExample, OpenApiParameter, extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from common.serializers import ERROR_RESPONSES, ErrorSerializer
from services.planner import corridor_forecast

from .serializers import HeatmapRangeSerializer, HeatmapSerializer


class CorridorForecastView(APIView):
    @extend_schema(
        parameters=[
            HeatmapRangeSerializer,
            OpenApiParameter("trip_id", str, OpenApiParameter.PATH),
        ],
        responses={200: HeatmapSerializer, 404: ErrorSerializer, **ERROR_RESPONSES},
        examples=[
            OpenApiExample(
                "Expired trip",
                response_only=True,
                status_codes=["404"],
                value={"detail": "Trip unavailable or expired. Plan it again."},
            )
        ],
    )
    def get(self, request, trip_id):
        hours = HeatmapRangeSerializer(data=request.query_params.dict())
        hours.is_valid(raise_exception=True)
        return Response(
            corridor_forecast(trip_id, **hours.validated_data),
            headers={"Cache-Control": "no-store"},
        )
