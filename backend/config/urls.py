from django.urls import path
from drf_spectacular.utils import extend_schema, inline_serializer
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.locations.views import LocationSearchView
from apps.trips.views import RoutingCreditView, TripPlanView
from apps.weather.views import CorridorForecastView

handler400 = "common.exceptions.bad_request"
handler404 = "common.exceptions.not_found"
handler500 = "common.exceptions.server_error"


@extend_schema(responses=inline_serializer("Health", fields={"status": serializers.CharField()}))
@api_view(["GET"])
def health(request):
    return Response({"status": "ok"})


urlpatterns = [
    path("api/v1/health/", health, name="health"),
    path("api/v1/locations/search/", LocationSearchView.as_view(), name="location-search"),
    path("api/v1/trips/plan/", TripPlanView.as_view(), name="trip-plan"),
    path("api/v1/trips/<str:trip_id>/heatmap/", CorridorForecastView.as_view(), name="heatmap"),
    path("api/v1/trips/<uuid:trip_id>/attribution/", RoutingCreditView.as_view()),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
]
