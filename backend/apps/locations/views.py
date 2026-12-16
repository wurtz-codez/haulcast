from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from common.serializers import ERROR_RESPONSES
from services.geocoding import search_locations

from .serializers import LocationSearchSerializer, LocationSerializer


class LocationSearchView(APIView):
    @extend_schema(
        parameters=[LocationSearchSerializer],
        responses={200: LocationSerializer(many=True), **ERROR_RESPONSES},
    )
    def get(self, request):
        query = LocationSearchSerializer(data=request.query_params.dict())
        query.is_valid(raise_exception=True)
        return Response(
            search_locations(query.validated_data["q"]), headers={"Cache-Control": "no-store"}
        )
