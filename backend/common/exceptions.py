import logging

from django.http import JsonResponse
from rest_framework import serializers
from rest_framework.exceptions import APIException, ParseError
from rest_framework.response import Response
from rest_framework.views import exception_handler

logger = logging.getLogger(__name__)


class ProviderUnavailable(APIException):
    status_code = 503
    default_detail = "Trip data providers are temporarily unavailable."


def field_messages(value):
    if isinstance(value, dict):
        return [
            f"{key}: {message}" for key, item in value.items() for message in field_messages(item)
        ]
    if isinstance(value, list):
        return [message for item in value for message in field_messages(item)]
    return [str(value)]


def handle_exception(exc, context):
    response = exception_handler(exc, context)
    if response is None:
        logger.error("Unhandled API exception", exc_info=exc)
        return Response({"detail": "Internal server error."}, status=500)
    if isinstance(exc, serializers.ValidationError):
        fields = response.data if isinstance(response.data, dict) else {"request": response.data}
        response.data = {
            "detail": getattr(context["view"], "validation_detail", "Please correct the request."),
            "fields": {field: field_messages(errors) for field, errors in fields.items()},
        }
    elif isinstance(exc, ParseError):
        response.data = {"detail": "Invalid JSON request body."}
    return response


def bad_request(request, exception):
    return JsonResponse({"detail": "Invalid request."}, status=400)


def not_found(request, exception):
    return JsonResponse({"detail": "Not found."}, status=404)


def server_error(request):
    return JsonResponse({"detail": "Internal server error."}, status=500)
